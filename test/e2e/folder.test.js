'use strict';

// 圖片資料夾：瀑布流（整合自 image_viewer）

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, waitMode, tempDir } = require('./helpers');
const { makePng, makeTiff } = require('../helpers/make-fixtures');

const GAP = 8;

/** 12 張不同比例的圖（含一張 TIFF、一張壞掉的），加一個 md 與 docx（不該出現）。 */
function makeAlbum() {
  const dir = tempDir('docreader-album-');
  const sizes = [
    [400, 200], [200, 400], [300, 300], [600, 300], [300, 450], [500, 250],
    [250, 250], [480, 320], [320, 480], [640, 160],
  ];
  sizes.forEach(([w, h], i) => fs.writeFileSync(path.join(dir, `photo${i + 1}.png`), makePng(w, h)));
  fs.writeFileSync(path.join(dir, 'photo11.tif'), makeTiff(600, 400));
  fs.writeFileSync(path.join(dir, 'photo12.jpg'), 'not an image');
  fs.writeFileSync(path.join(dir, 'notes.md'), '# x');
  fs.writeFileSync(path.join(dir, 'report.docx'), 'PK');
  return dir;
}

const gridState = (page) => page.evaluate(() => window.__docreaderState().grid);

function tiles(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('#grid-canvas .tile')].map((t) => ({
      name: t.title,
      x: t.offsetLeft,
      y: t.offsetTop,
      w: t.offsetWidth,
      h: t.offsetHeight,
      failed: t.classList.contains('failed'),
      src: t.querySelector('img').getAttribute('src') || '',
    }))
  );
}

/** 和真的拖拉條一樣：拖動時一連串 input，放開時一個 change。 */
async function setCols(page, n) {
  await page.evaluate((v) => {
    const el = document.querySelector('#grid-cols');
    el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, n);
}

test('AC-070 AC-071 AC-073 開啟資料夾：瀑布流、自然排序、版面依比例排好、欄數與大小可調', async () => {
  const dir = makeAlbum();
  const { app, page, errors } = await launch({ file: dir });
  try {
    await waitMode(page, 'folder', 'folder');
    assert.equal(await page.textContent('#doc-badge'), '資料夾');
    assert.equal(await page.textContent('#doc-meta'), '12 張圖片');
    assert.equal(await page.textContent('#grid-info'), dir);
    assert.equal(await page.textContent('#grid-cols-label'), '欄數：4');
    assert.equal(await page.inputValue('#grid-size'), 'm');
    // 只有圖片工具列以外的檔案工具都不顯示
    assert.equal(await page.isVisible('#md-tools'), false);
    assert.equal(await page.isVisible('#image-tools'), false);

    let t = await tiles(page);
    assert.deepEqual(
      t.map((x) => x.name),
      ['photo1.png', 'photo2.png', 'photo3.png', 'photo4.png', 'photo5.png', 'photo6.png', 'photo7.png',
        'photo8.png', 'photo9.png', 'photo10.png', 'photo11.tif', 'photo12.jpg']
    );
    // 預設「中」：每欄 220，高度依原始比例（縮圖還沒載入就排好）
    assert.ok(t.every((x) => x.w === 220));
    assert.equal(t[0].h, 110); // 400×200
    assert.equal(t[1].h, 440); // 200×400
    assert.equal(t[10].h, 147); // TIFF 600×400
    // 前四張各放一欄，第五張放進最短的那欄（第一欄 110 最短）
    assert.deepEqual(t.slice(0, 4).map((x) => x.x), [8, 236, 464, 692]);
    assert.deepEqual([t[4].x, t[4].y], [8, GAP + 110 + GAP]);

    // 欄數拖拉條
    await setCols(page, 2);
    assert.equal(await page.textContent('#grid-cols-label'), '欄數：2');
    t = await tiles(page);
    assert.deepEqual([...new Set(t.map((x) => x.x))].sort((a, b) => a - b), [8, 236]);

    // 大小：大（320）
    await page.selectOption('#grid-size', 'l');
    t = await tiles(page);
    assert.ok(t.every((x) => x.w === 320));

    // 超大（480）× 8 欄：比視窗寬，可以橫向捲動
    await page.selectOption('#grid-size', 'xl');
    await setCols(page, 8);
    const wide = await page.evaluate(() => {
      const sc = document.querySelector('#grid-scroll');
      return { sw: sc.scrollWidth, cw: sc.clientWidth };
    });
    assert.equal(wide.sw, GAP + 8 * (480 + GAP));
    assert.ok(wide.sw > wide.cw);

    // 讀不了的圖顯示「無法讀取」，其他照常（縮圖捲到才載入，先捲過去）
    await page.evaluate(() => document.querySelector('.tile[title="photo12.jpg"]').scrollIntoView());
    await page.waitForFunction(() => document.querySelector('.tile[title="photo12.jpg"]').classList.contains('failed'));
    assert.equal(await page.evaluate(() => document.querySelectorAll('.tile.failed').length), 1);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-072 填滿視窗：欄寬剛好填滿、沒有橫向捲軸、視窗變大欄寬跟著變；TIFF 縮圖解析度跟著換', async () => {
  const dir = makeAlbum();
  const { app, page } = await launch({ file: dir });
  try {
    await waitMode(page, 'folder', 'folder');
    // TIFF 用 Windows 解碼的縮圖：欄寬 220 → 至少 440 → 用 480 的縮圖（縮圖捲到才載入，先捲過去）
    await page.evaluate(() => document.querySelector('.tile[title="photo11.tif"]').scrollIntoView());
    await page.waitForFunction(() => {
      const im = document.querySelector('.tile[title="photo11.tif"] img');
      return im.complete && im.naturalWidth > 0;
    });
    const tif = (await tiles(page)).find((x) => x.name === 'photo11.tif');
    assert.match(tif.src, /^docthumb:\/\/local\/.*photo11\.tif\?v=\d+&w=480$/);
    assert.equal(tif.failed, false);

    await page.selectOption('#grid-size', 'fill');
    await setCols(page, 3);
    const check = async () => {
      const r = await page.evaluate(() => {
        const sc = document.querySelector('#grid-scroll');
        return { cw: sc.clientWidth, sw: sc.scrollWidth, ox: getComputedStyle(sc).overflowX, oy: getComputedStyle(sc).overflowY };
      });
      const expected = Math.floor((r.cw - 2 * GAP - GAP * 2) / 3);
      const t = await tiles(page);
      assert.ok(t.every((x) => x.w === expected), `欄寬應為 ${expected}`);
      const right = Math.max(...t.map((x) => x.x + x.w));
      assert.ok(right <= r.cw - GAP, `最右邊 ${right} 超出 ${r.cw}`);
      assert.equal(r.sw, r.cw, '不應有橫向捲軸');
      assert.equal(r.ox, 'hidden');
      assert.equal(r.oy, 'scroll');
      return expected;
    };
    const w1 = await check();
    // 視窗變寬 → 欄寬跟著變
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 900));
    await page.waitForFunction((w) => window.__docreaderState().grid.colWidth > w, w1);
    const w2 = await check();
    assert.ok(w2 > w1);
    // 停止調整約 0.3 秒後，TIFF 換成夠大的縮圖（≥ 欄寬 × 2，但不超過原圖 600）
    await page.waitForFunction(() => /&w=600$/.test(document.querySelector('.tile[title="photo11.tif"] img').getAttribute('src')));
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-074 點縮圖看單張、Esc 回到瀑布流並標示那張；從瀑布流點開的圖不加進最近開啟；設定會保留', async () => {
  const dir = makeAlbum();
  const userData = tempDir();
  let { app, page } = await launch({ file: dir, userData });
  try {
    await waitMode(page, 'folder', 'folder');
    await setCols(page, 3);
    await page.selectOption('#grid-size', 's');
    // 往下捲，再點第 9 張
    await page.click('.tile[title="photo9.png"]');
    await waitMode(page, 'image', 'image');
    await page.waitForFunction(() => window.__docreaderState().doc.name === 'photo9.png');
    assert.equal(await page.textContent('#image-pos'), '9 / 12');
    // ← → 仍可在同資料夾切換
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => window.__docreaderState().doc.name === 'photo10.png');

    await page.keyboard.press('Escape');
    await waitMode(page, 'folder', 'folder');
    const focused = await page.evaluate(() => {
      const t = document.querySelector('.tile.focus');
      const sc = document.querySelector('#grid-scroll').getBoundingClientRect();
      const r = t.getBoundingClientRect();
      return { name: t.title, visible: r.top >= sc.top - 1 && r.bottom <= sc.bottom + 1 };
    });
    assert.deepEqual(focused, { name: 'photo10.png', visible: true });

    // 工具列的「資料夾」鈕也能回去（從直接開啟的圖片）
    await page.evaluate((p) => window.docreader.openPath(p), path.join(dir, 'photo3.png'));
    await waitMode(page, 'image', 'image');
    await page.click('#btn-folder');
    await waitMode(page, 'folder', 'folder');
    assert.equal(await page.evaluate(() => document.querySelector('.tile.focus').title), 'photo3.png');

    const { recent } = await page.evaluate(() => window.docreader.getState());
    assert.deepEqual(recent.map((p) => path.basename(p)), ['photo3.png', path.basename(dir)]);
  } finally {
    await app.close();
  }

  // 重開：欄數與大小保留
  const saved = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
  assert.deepEqual([saved.gridColumns, saved.gridSize], [3, 's'], '設定檔應已存下欄數與大小');
  ({ app, page } = await launch({ file: dir, userData }));
  try {
    await waitMode(page, 'folder', 'folder');
    assert.equal(await page.inputValue('#grid-cols'), '3');
    assert.equal(await page.inputValue('#grid-size'), 's');
    const g = await gridState(page);
    assert.deepEqual([g.columns, g.colWidth], [3, 160]);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-070 資料夾裡新增圖片時瀑布流自動更新', async () => {
  const dir = makeAlbum();
  const { app, page } = await launch({ file: dir });
  try {
    await waitMode(page, 'folder', 'folder');
    fs.writeFileSync(path.join(dir, 'photo13.png'), makePng(100, 100));
    await page.waitForFunction(() => document.querySelector('#doc-meta').textContent === '13 張圖片', null, {
      timeout: 5000,
    });
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
