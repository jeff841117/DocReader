'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readImageSize, listFolder, imageUrl, thumbUrl, clampThumbWidth } = require('../../src/main/images');
const { urlToPath } = require('../../src/main/documents');
const { makePng, makeTiff } = require('../helpers/make-fixtures');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'docreader-images-'));
}

test('AC-073 讀圖片尺寸：PNG、SVG、TIFF（尺寸資訊在檔尾也讀得到）', async () => {
  const dir = tmpDir();
  try {
    fs.writeFileSync(path.join(dir, 'a.png'), makePng(300, 120));
    fs.writeFileSync(path.join(dir, 'b.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"></svg>');
    // 讓 TIFF 大於 64KB，且尺寸資訊放在影像資料之後
    fs.writeFileSync(path.join(dir, 'c.tiff'), makeTiff(200, 150));
    fs.writeFileSync(path.join(dir, 'broken.jpg'), 'not an image');
    assert.deepEqual(await readImageSize(path.join(dir, 'a.png')), { width: 300, height: 120 });
    assert.deepEqual(await readImageSize(path.join(dir, 'b.svg')), { width: 64, height: 32 });
    assert.deepEqual(await readImageSize(path.join(dir, 'c.tiff')), { width: 200, height: 150 });
    assert.equal(await readImageSize(path.join(dir, 'broken.jpg')), null);
    assert.equal(await readImageSize(path.join(dir, 'missing.png')), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-070 列出資料夾的圖片：自然排序、附尺寸；一般格式用原圖，TIFF 用 Windows 解碼', async () => {
  const dir = tmpDir();
  try {
    fs.writeFileSync(path.join(dir, 'img10.png'), makePng(100, 50));
    fs.writeFileSync(path.join(dir, 'img2.png'), makePng(40, 80));
    fs.writeFileSync(path.join(dir, 'scan.tif'), makeTiff(30, 20));
    fs.writeFileSync(path.join(dir, 'notes.md'), '# x');
    fs.writeFileSync(path.join(dir, '報告.xlsx'), 'PK');
    fs.mkdirSync(path.join(dir, 'sub.png'));
    const items = await listFolder(dir);
    assert.deepEqual(
      items.map((i) => [i.name, i.width, i.height]),
      [
        ['img2.png', 40, 80],
        ['img10.png', 100, 50],
        ['scan.tif', 30, 20],
      ]
    );
    assert.match(items[0].url, /^file:\/\/\/.*img2\.png\?v=\d+$/);
    assert.equal(items[0].thumb, undefined);
    assert.equal(items[2].url, undefined);
    assert.match(items[2].thumb, /^docthumb:\/\/local\/.*scan\.tif\?v=\d+$/);
    // 縮圖網址可以換回原本的路徑
    assert.equal(urlToPath(`${items[2].thumb}&w=440`), path.join(dir, 'scan.tif'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-054 單張圖片的網址：TIFF 依原尺寸解碼（最多 8192），一般格式用原檔', () => {
  const stat = { mtimeMs: 1234 };
  const BS = String.fromCharCode(92);
  const dir = ['D:', 'pics'].join(BS);
  assert.equal(imageUrl([dir, 'a.png'].join(BS), stat, null), 'file:///D:/pics/a.png?v=1234');
  assert.equal(
    imageUrl([dir, 'b.tif'].join(BS), stat, { width: 1800, height: 1200 }),
    'docthumb://local/D:/pics/b.tif?v=1234&w=1800'
  );
  assert.equal(
    imageUrl([dir, 'huge.tiff'].join(BS), stat, { width: 20000, height: 9000 }),
    'docthumb://local/D:/pics/huge.tiff?v=1234&w=8192'
  );
  assert.equal(thumbUrl([dir, 'c.heic'].join(BS), 5.6), 'docthumb://local/D:/pics/c.heic?v=6');
});

test('AC-073 縮圖寬度：限制在 16～8192，且不超過原圖', () => {
  assert.equal(clampThumbWidth('440', { width: 2000 }), 440);
  assert.equal(clampThumbWidth('960', { width: 300 }), 300);
  assert.equal(clampThumbWidth('99999', null), 8192);
  assert.equal(clampThumbWidth('3', null), 16);
  assert.equal(clampThumbWidth('abc', null), 440);
});
