'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');

const MD_EXTS = ['md', 'markdown', 'mdown', 'mkd'];
const HTML_EXTS = ['html', 'htm', 'xhtml'];
// 瀏覽器核心直接顯示的圖片
const NATIVE_IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'jfif', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'];
// 瀏覽器核心不支援，改用 Windows 內建的解碼（和檔案總管縮圖同一套）顯示的圖片
const DECODED_IMAGE_EXTS = ['tif', 'tiff', 'heic', 'heif'];
const IMAGE_EXTS = [...NATIVE_IMAGE_EXTS, ...DECODED_IMAGE_EXTS];

const TYPES = {};
for (const e of MD_EXTS) TYPES[`.${e}`] = 'md';
for (const e of HTML_EXTS) TYPES[`.${e}`] = 'html';
for (const e of IMAGE_EXTS) TYPES[`.${e}`] = 'image';
TYPES['.pdf'] = 'pdf';

const DIALOG_FILTERS = [
  { name: '所有支援的檔案', extensions: [...MD_EXTS, 'pdf', ...HTML_EXTS, ...IMAGE_EXTS] },
  { name: 'Markdown', extensions: MD_EXTS },
  { name: 'PDF', extensions: ['pdf'] },
  { name: 'HTML', extensions: HTML_EXTS },
  { name: '圖片', extensions: IMAGE_EXTS },
];

function extOf(filePath) {
  return path.extname(String(filePath || '')).slice(1).toLowerCase();
}

/** 依副檔名判斷文件類型（md、pdf、html、image）；不支援時回傳 null。資料夾另由 checkOpenable 判斷。 */
function detectType(filePath) {
  if (typeof filePath !== 'string' || !filePath) return null;
  return TYPES[path.extname(filePath).toLowerCase()] || null;
}

/** 這張圖要不要經過 Windows 解碼才能顯示（TIFF、HEIC）。 */
function needsDecode(filePath) {
  return DECODED_IMAGE_EXTS.includes(extOf(filePath));
}

/** 依檔名自然排序（和檔案總管一樣，2 排在 10 前面）。 */
function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** 同一個資料夾裡能顯示的圖片檔名，依檔名自然排序。 */
function listImages(dir) {
  let names;
  try {
    names = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return names
    .filter((d) => d.isFile() && detectType(d.name) === 'image')
    .map((d) => d.name)
    .sort(naturalCompare);
}

/**
 * 在清單裡從 current 往前／往後走 delta 張，頭尾循環。
 * current 不在清單裡（例如剛被刪掉）時回傳 null。
 */
function stepInList(list, current, delta) {
  if (!list.length) return null;
  const key = String(current).toLowerCase();
  const i = list.findIndex((n) => n.toLowerCase() === key);
  if (i < 0) return null;
  const n = list.length;
  return list[(((i + delta) % n) + n) % n];
}

/** 讀文字檔：處理 UTF-8 BOM 與 UTF-16 BOM。 */
function readText(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  let text = buf.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text;
}

/**
 * 從命令列參數找出要開啟的檔案。
 * argv 為 process.argv；packaged 為 true 時 argv[0] 是程式本身，否則 argv[0] 是 electron、argv[1] 是 app 路徑。
 */
function findFileArg(argv, { packaged, cwd = process.cwd(), appPath = null } = {}) {
  const args = argv.slice(packaged ? 1 : 2);
  // 開發模式下程式本身的資料夾也會出現在參數裡（位置不一定），不能當成要開的圖片資料夾
  const skip = appPath ? path.resolve(appPath).toLowerCase() : null;
  for (const arg of args) {
    if (!arg || arg.startsWith('-')) continue;
    const resolved = path.resolve(cwd, arg);
    if (skip && resolved.toLowerCase() === skip) continue;
    if (checkOpenable(resolved).ok) return resolved;
  }
  return null;
}

/**
 * 檢查能不能開，回傳 { ok, type, error }。資料夾的 type 是 'folder'（瀑布流瀏覽圖片）。
 * error 是給使用者看的訊息。
 */
function checkOpenable(filePath) {
  const name = path.basename(String(filePath || ''));
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    stat = null;
  }
  if (stat && stat.isDirectory()) return { ok: true, type: 'folder' };
  const type = detectType(filePath);
  if (!type) {
    return { ok: false, error: `不支援這種檔案：${name}（可以開啟 Markdown、PDF、HTML、圖片或圖片資料夾）` };
  }
  if (!stat) return { ok: false, error: `找不到檔案：${filePath}` };
  if (!stat.isFile()) return { ok: false, error: `這不是檔案：${filePath}` };
  return { ok: true, type };
}

/**
 * HTML 文件改用自訂協定 docfile:// 提供：
 * 它和軟體外殼（file://）不同來源，沙盒裡的腳本碰不到外殼，但 HTML 自己的相對路徑資源照樣能載入。
 *   D:\a\b.html        → docfile://local/D:/a/b.html
 *   \\server\share\x   → docfile://unc/server/share/x
 */
function toDocUrl(filePath) {
  const f = pathToFileURL(filePath);
  return f.host ? `docfile://unc/${f.host}${f.pathname}` : `docfile://local${f.pathname}`;
}

/** docfile:// 或 file:// 網址 → 本機路徑；不是這兩種就回傳 null。 */
function urlToPath(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  try {
    if (u.protocol === 'file:') return fileURLToPath(`file://${u.host}${u.pathname}`);
    if (u.protocol !== 'docfile:' && u.protocol !== 'docthumb:') return null;
    if (u.host === 'local') return fileURLToPath(`file://${u.pathname}`);
    if (u.host === 'unc') return fileURLToPath(`file:/${u.pathname}`);
  } catch {
    return null;
  }
  return null;
}

module.exports = {
  detectType,
  needsDecode,
  naturalCompare,
  listImages,
  stepInList,
  readText,
  findFileArg,
  checkOpenable,
  toDocUrl,
  urlToPath,
  DIALOG_FILTERS,
  IMAGE_EXTS,
};
