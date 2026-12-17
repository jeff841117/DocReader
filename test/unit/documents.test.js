'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  detectType,
  needsDecode,
  listImages,
  stepInList,
  readText,
  findFileArg,
  checkOpenable,
  toDocUrl,
  urlToPath,
} = require('../../src/main/documents');
const { sanitize } = require('../../src/main/settings');

const fixtures = path.join(__dirname, '..', 'fixtures');
const BS = String.fromCharCode(92); // 反斜線

test('AC-001 依副檔名判斷文件類型（不分大小寫）', () => {
  assert.equal(detectType('a.md'), 'md');
  assert.equal(detectType('A.MARKDOWN'), 'md');
  assert.equal(detectType('x.PDF'), 'pdf');
  assert.equal(detectType('x.htm'), 'html');
  assert.equal(detectType('x.html'), 'html');
  assert.equal(detectType('x.zip'), null);
  assert.equal(detectType('x.exe'), null);
  assert.equal(detectType(''), null);
  assert.equal(detectType(undefined), null);
});

test('AC-050 AC-054 圖片類型判斷；TIFF、HEIC 要經 Windows 解碼', () => {
  for (const e of ['png', 'JPG', 'jpeg', 'jfif', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif', 'tif', 'TIFF', 'heic', 'heif']) {
    assert.equal(detectType(`a.${e}`), 'image', e);
  }
  for (const e of ['tif', 'TIFF', 'heic', 'heif']) assert.equal(needsDecode(`a.${e}`), true, e);
  for (const e of ['png', 'jpg', 'svg', 'webp']) assert.equal(needsDecode(`a.${e}`), false, e);
  assert.equal(detectType('setup.exe'), null);
  assert.equal(detectType('script.bat'), null);
});

test('AC-060 Word／Excel／PowerPoint 檔直接顯示不支援', () => {
  for (const e of ['doc', 'docx', 'docm', 'xls', 'xlsx', 'xlsm', 'xlsb', 'ppt', 'pptx', 'pptm', 'ppsx']) {
    assert.equal(detectType(`報告.${e}`), null, e);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'docreader-office-'));
  try {
    const docx = path.join(tmp, '季度報告.docx');
    fs.writeFileSync(docx, 'PK');
    const r = checkOpenable(docx);
    assert.equal(r.ok, false);
    assert.match(r.error, /^不支援這種檔案：季度報告\.docx/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('AC-070 資料夾可以開啟（瀑布流），命令列也可以帶資料夾', () => {
  assert.deepEqual(checkOpenable(fixtures), { ok: true, type: 'folder' });
  // 資料夾名稱長得像圖片也還是資料夾
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'docreader-dir-'));
  try {
    fs.mkdirSync(path.join(tmp, 'album.png'));
    assert.deepEqual(checkOpenable(path.join(tmp, 'album.png')), { ok: true, type: 'folder' });
    assert.equal(findFileArg(['DocReader.exe', tmp], { packaged: true }), tmp);
    // 開發模式：程式本身的資料夾不算（不論出現在第幾個參數）
    const md = path.join(fixtures, 'sample.md');
    const appDir = path.join(fixtures, '..', '..');
    assert.equal(
      findFileArg(['electron.exe', '--inspect=0', appDir, md], { packaged: false, appPath: appDir }),
      md
    );
    assert.equal(findFileArg(['electron.exe', '.', '--x'], { packaged: false, cwd: appDir, appPath: appDir }), null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('AC-052 同資料夾的圖片依檔名自然排序，切換時頭尾循環', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'docreader-img-'));
  try {
    for (const n of ['img10.png', 'img2.png', 'IMG1.jpg', 'note.md', 'photo.tiff', 'b.svg', '報告.docx']) {
      fs.writeFileSync(path.join(tmp, n), 'x');
    }
    fs.mkdirSync(path.join(tmp, 'folder.png'));
    const list = listImages(tmp);
    // 只有圖片（含 TIFF）；資料夾、md、docx 不算；2 排在 10 前面
    assert.deepEqual(list, ['b.svg', 'IMG1.jpg', 'img2.png', 'img10.png', 'photo.tiff']);
    assert.equal(stepInList(list, 'img2.png', 1), 'img10.png');
    assert.equal(stepInList(list, 'photo.tiff', 1), 'b.svg'); // 尾 → 頭
    assert.equal(stepInList(list, 'b.svg', -1), 'photo.tiff'); // 頭 → 尾
    assert.equal(stepInList(list, 'img1.JPG', 1), 'img2.png'); // 不分大小寫
    assert.equal(stepInList(list, 'gone.png', 1), null);
    assert.equal(stepInList([], 'a.png', 1), null);
    assert.deepEqual(listImages(path.join(tmp, 'no-such-dir')), []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('AC-003 從命令列參數找出要開啟的檔案', () => {
  const md = path.join(fixtures, 'sample.md');
  // 開發模式：electron . 檔案
  assert.equal(findFileArg(['electron.exe', '.', md], { packaged: false }), md);
  // 打包後：DocReader.exe 檔案；跳過 Chromium 參數
  assert.equal(findFileArg(['DocReader.exe', '--allow-file-access', md], { packaged: true }), md);
  // 相對路徑以 cwd 解析
  assert.equal(findFileArg(['DocReader.exe', 'sample.md'], { packaged: true, cwd: fixtures }), md);
  // 不存在或不支援的不算
  assert.equal(findFileArg(['DocReader.exe', 'nope.md'], { packaged: true, cwd: fixtures }), null);
  assert.equal(findFileArg(['DocReader.exe', path.join(fixtures, 'html', 'style.css')], { packaged: true }), null);
});

test('AC-004 不支援或不存在的檔案回傳看得懂的錯誤', () => {
  const bad = checkOpenable(path.join(fixtures, 'html', 'style.css'));
  assert.equal(bad.ok, false);
  assert.match(bad.error, /不支援這種檔案：style\.css/);
  const missing = checkOpenable(path.join(fixtures, 'missing.md'));
  assert.equal(missing.ok, false);
  assert.match(missing.error, /找不到檔案/);
  const dir = checkOpenable(path.join(fixtures, 'folder.md'));
  assert.equal(dir.ok, false);
  assert.deepEqual(checkOpenable(path.join(fixtures, 'sample.md')), { ok: true, type: 'md' });
});

test('讀文字檔會處理 UTF-8 BOM 與 UTF-16 BOM', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'docreader-'));
  try {
    const a = path.join(tmp, 'bom8.md');
    fs.writeFileSync(a, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('# 你好', 'utf8')]));
    assert.equal(readText(a), '# 你好');
    const b = path.join(tmp, 'bom16.md');
    fs.writeFileSync(b, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('# 你好', 'utf16le')]));
    assert.equal(readText(b), '# 你好');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('AC-021 HTML 文件網址與本機路徑可以互轉（含中文、空白、UNC）', () => {
  const local = ['D:', 'Projects', '文件 A', 'page.html'].join(BS);
  const url = toDocUrl(local);
  assert.equal(url, 'docfile://local/D:/Projects/%E6%96%87%E4%BB%B6%20A/page.html');
  assert.equal(urlToPath(url), local);
  assert.equal(urlToPath(url + '?v=1#top'), local);

  const unc = BS + BS + ['server', 'share', 'x y.html'].join(BS);
  const uncUrl = toDocUrl(unc);
  assert.equal(uncUrl, 'docfile://unc/server/share/x%20y.html');
  assert.equal(urlToPath(uncUrl), unc);

  assert.equal(urlToPath('file:///D:/a/b%20c.md'), ['D:', 'a', 'b c.md'].join(BS));
  assert.equal(urlToPath('https://example.com/a.md'), null);
  assert.equal(urlToPath('docfile://other/x'), null);
  assert.equal(urlToPath('not a url'), null);
});

test('AC-016 設定只接受合法值', () => {
  assert.deepEqual(sanitize({ theme: 'sepia', fontSize: 99, toc: false, cjkSpacing: 'yes', evil: 1 }), {
    theme: 'sepia',
    fontSize: 32,
    toc: false,
  });
  assert.deepEqual(sanitize({ theme: 'pink', fontSize: 'big' }), {});
  assert.deepEqual(sanitize(null), {});
});

test('AC-071 瀑布流的欄數限制在 1～8，大小只接受小／中／大／超大／填滿視窗', () => {
  assert.deepEqual(sanitize({ gridColumns: 0, gridSize: 'fill' }), { gridColumns: 1, gridSize: 'fill' });
  assert.deepEqual(sanitize({ gridColumns: 12.4, gridSize: 'xl' }), { gridColumns: 8, gridSize: 'xl' });
  assert.deepEqual(sanitize({ gridColumns: '3', gridSize: 'huge' }), {});
});
