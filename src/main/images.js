'use strict';

// 圖片：讀尺寸、列出資料夾裡的圖片、產生 Windows 解碼的縮圖網址

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { imageSize } = require('image-size');
const { detectType, naturalCompare, needsDecode, toDocUrl } = require('./documents');

const HEAD_BYTES = 64 * 1024;
const MORE_BYTES = 1024 * 1024;
const MAX_FULL_READ = 256 * 1024 * 1024; // TIFF 的尺寸資訊可能在檔尾，必要時讀整個檔
const MAX_DECODE_WIDTH = 8192;
const LIST_CONCURRENCY = 16;

function sizeFromBuffer(buf) {
  const r = imageSize(buf);
  let width = r.width;
  let height = r.height;
  // ICO 有多種尺寸：取最大的
  if (Array.isArray(r.images) && r.images.length) {
    for (const im of r.images) {
      if (im.width * im.height > width * height) {
        width = im.width;
        height = im.height;
      }
    }
  }
  // EXIF 方向 5～8 是轉了 90 度：顯示時寬高對調（瀏覽器與 Windows 都會依 EXIF 轉正）
  if (r.orientation && r.orientation >= 5) [width, height] = [height, width];
  return width > 0 && height > 0 ? { width, height } : null;
}

async function readHead(fd, n) {
  const buf = Buffer.alloc(n);
  const { bytesRead } = await fd.read(buf, 0, n, 0);
  return buf.subarray(0, bytesRead);
}

/** 讀圖片尺寸（已套用 EXIF 方向）；讀不到回傳 null。 */
async function readImageSize(filePath) {
  let fd;
  try {
    fd = await fs.promises.open(filePath, 'r');
    const { size } = await fd.stat();
    for (const n of [HEAD_BYTES, MORE_BYTES]) {
      const buf = await readHead(fd, Math.min(n, size));
      try {
        return sizeFromBuffer(buf);
      } catch {
        if (n >= size) return null;
      }
    }
    if (size > MAX_FULL_READ) return null;
    try {
      return sizeFromBuffer(await readHead(fd, size));
    } catch {
      return null;
    }
  } catch {
    return null;
  } finally {
    if (fd) await fd.close().catch(() => {});
  }
}

// 尺寸快取：同一個檔案（路徑＋修改時間＋大小）只讀一次
const sizeCache = new Map();
const SIZE_CACHE_MAX = 50000;

async function cachedSize(filePath, stat) {
  const key = `${filePath}|${stat.mtimeMs}|${stat.size}`;
  if (sizeCache.has(key)) return sizeCache.get(key);
  const dims = await readImageSize(filePath);
  if (sizeCache.size >= SIZE_CACHE_MAX) sizeCache.clear();
  sizeCache.set(key, dims);
  return dims;
}

/**
 * 縮圖網址（Windows 解碼）：docthumb://local/D:/a/b.tif?w=440&v=修改時間
 * width 省略時由畫面端補上 &w=。
 */
function thumbUrl(filePath, mtime, width) {
  const base = `${toDocUrl(filePath).replace(/^docfile:/, 'docthumb:')}?v=${Math.round(mtime || 0)}`;
  return width ? `${base}&w=${Math.round(width)}` : base;
}

/** 單張圖片要用的網址：瀏覽器能直接顯示的用 file://，TIFF／HEIC 用 Windows 解碼成原尺寸。 */
function imageUrl(filePath, stat, dims) {
  if (!needsDecode(filePath)) return `${pathToFileURL(filePath).href}?v=${Math.round(stat.mtimeMs)}`;
  const w = Math.min(dims ? dims.width : 4096, MAX_DECODE_WIDTH);
  return thumbUrl(filePath, stat.mtimeMs, w);
}

/**
 * 列出資料夾裡的圖片（依檔名自然排序），附上尺寸與網址：
 * { name, path, width, height, url?（瀏覽器直接顯示）, thumb?（Windows 解碼，畫面端補 &w=） }
 */
async function listFolder(dir) {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  const names = entries
    .filter((d) => d.isFile() && detectType(d.name) === 'image')
    .map((d) => d.name)
    .sort(naturalCompare);
  const items = new Array(names.length);
  let next = 0;
  async function worker() {
    while (next < names.length) {
      const i = next++;
      const p = path.join(dir, names[i]);
      let stat = null;
      try {
        stat = await fs.promises.stat(p);
      } catch {
        /* 剛被刪掉 */
      }
      const dims = stat ? await cachedSize(p, stat) : null;
      const item = { name: names[i], path: p, width: dims ? dims.width : 0, height: dims ? dims.height : 0 };
      if (needsDecode(p)) item.thumb = thumbUrl(p, stat ? stat.mtimeMs : 0);
      else item.url = `${pathToFileURL(p).href}?v=${stat ? Math.round(stat.mtimeMs) : 0}`;
      items[i] = item;
    }
  }
  await Promise.all(Array.from({ length: LIST_CONCURRENCY }, worker));
  return items;
}

/** 縮圖要求的寬度：限制在 16～8192，且不超過原圖（Windows 會把小圖放大，不需要）。 */
function clampThumbWidth(requested, dims) {
  let w = Math.round(Number(requested) || 0);
  if (!(w > 0)) w = 440;
  w = Math.max(16, Math.min(MAX_DECODE_WIDTH, w));
  if (dims && dims.width) w = Math.min(w, dims.width);
  return w;
}

module.exports = {
  readImageSize,
  cachedSize,
  listFolder,
  imageUrl,
  thumbUrl,
  clampThumbWidth,
  MAX_DECODE_WIDTH,
};
