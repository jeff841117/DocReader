'use strict';

// 圖片檢視、TIFF、Office 不支援（實際啟動視窗操作）

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { FIXTURES, launch, waitMode, tempDir, shellCalls } = require('./helpers');
const { makePng, makeTiff } = require('../helpers/make-fixtures');

/** 建一個放了幾張圖（含 TIFF）、一個 Word 檔的資料夾。 */
function makeFolder() {
  const dir = tempDir('docreader-media-');
  fs.writeFileSync(path.join(dir, 'a-small.png'), makePng(200, 100));
  fs.writeFileSync(path.join(dir, 'b-large.png'), makePng(2400, 1600));
  fs.writeFileSync(
    path.join(dir, 'c-vector.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200">' +
      '<rect width="300" height="200" fill="#4493f8"/>' +
      '<script>parent.__svgScriptRan = true; top.__svgScriptRan = true;</script></svg>'
  );
  fs.writeFileSync(path.join(dir, 'd-photo.tiff'), makeTiff(600, 400));
  fs.writeFileSync(path.join(dir, '季度報告.docx'), Buffer.from('PK\x03\x04 fake docx for testing'));
  return dir;
}

const stateOf = (page) => page.evaluate(() => window.__docreaderState());

async function waitName(page, name) {
  // 等到這張圖真的載入完成（不只是檔名換了）
  await page.waitForFunction((n) => {
    const s = window.__docreaderState();
    return s.doc && s.doc.name === n && s.image.loaded === s.doc.path;
  }, name, { timeout: 10000 });
}

test('AC-050 AC-051 圖片：預設符合視窗、可縮放、實際大小、拖曳移動', async () => {
  const dir = makeFolder();
  const { app, page, errors } = await launch({ file: path.join(dir, 'b-large.png') });
  try {
    await waitMode(page, 'image', 'image');
    await waitName(page, 'b-large.png');

    let s = await stateOf(page);
    assert.equal(s.image.fit, true);
    assert.ok(s.image.shown < 1, `大圖要縮小到符合視窗，目前 ${s.image.shown}`);
    const box = await page.evaluate(() => {
      const st = document.querySelector('#image-stage');
      const im = document.querySelector('#image-el');
      return { sw: st.clientWidth, sh: st.clientHeight, iw: im.clientWidth, ih: im.clientHeight };
    });
    assert.ok(box.iw <= box.sw && box.ih <= box.sh, JSON.stringify(box));
    assert.equal(await page.textContent('#doc-meta'), '2400 × 1600');
    assert.equal(await page.textContent('#image-pos'), '2 / 4');
    // 圖片模式只顯示圖片工具
    assert.equal(await page.isVisible('#image-tools'), true);
    assert.equal(await page.isVisible('#md-tools'), false);
    assert.equal(await page.isVisible('#btn-toc'), false);

    // 實際大小
    await page.click('#zoom-label');
    s = await stateOf(page);
    assert.equal(s.image.shown, 1);
    assert.equal(s.image.fit, false);
    assert.equal(await page.evaluate(() => document.querySelector('#image-el').clientWidth), 2400);
    assert.equal(await page.getAttribute('#btn-fit', 'aria-pressed'), 'false');

    // 拖曳移動
    const before = await page.evaluate(() => document.querySelector('#image-stage').scrollLeft);
    const st = await page.locator('#image-stage').boundingBox();
    await page.mouse.move(st.x + st.width / 2, st.y + st.height / 2);
    await page.mouse.down();
    await page.mouse.move(st.x + st.width / 2 - 200, st.y + st.height / 2 - 100, { steps: 5 });
    await page.mouse.up();
    const after = await page.evaluate(() => document.querySelector('#image-stage').scrollLeft);
    assert.ok(after - before >= 150, `拖曳後應往右捲，before=${before} after=${after}`);

    // 放大鈕、縮小鈕
    await page.click('#btn-zoom-in');
    assert.equal((await stateOf(page)).image.shown, 1.25);
    await page.click('#btn-zoom-out');
    await page.click('#btn-zoom-out');
    assert.equal((await stateOf(page)).image.shown, 0.75);

    // 選單的「放大」在圖片時是縮放（Ctrl+=）
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('zoom-in').click());
    await page.waitForFunction(() => window.__docreaderState().image.shown === 1);
    // Ctrl＋滾輪
    await page.mouse.move(st.x + 200, st.y + 200);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await page.waitForFunction(() => window.__docreaderState().image.shown === 1.25);
    // 重設 = 符合視窗
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('zoom-reset').click());
    await page.waitForFunction(() => window.__docreaderState().image.fit === true);

    // 雙擊：符合視窗 → 100% → 符合視窗
    await page.dblclick('#image-el');
    assert.equal((await stateOf(page)).image.shown, 1);
    await page.dblclick('#image-el', { position: { x: 5, y: 5 } });
    assert.equal((await stateOf(page)).image.fit, true);

    // Markdown 的字級沒有被圖片縮放動到
    assert.equal(await page.textContent('#font-label'), '100%');
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-052 AC-053 ←／→ 切換同資料夾的圖片並循環，不洗掉最近開啟；SVG 腳本不執行', async () => {
  const dir = makeFolder();
  const { app, page } = await launch({ file: path.join(dir, 'b-large.png') });
  try {
    await waitName(page, 'b-large.png');

    await page.keyboard.press('ArrowRight');
    await waitName(page, 'c-vector.svg');
    assert.equal(await page.textContent('#image-pos'), '3 / 4');
    assert.equal(await page.textContent('#doc-meta'), '300 × 200');
    assert.equal(await page.evaluate(() => window.__svgScriptRan === true), false, 'SVG 裡的腳本不可執行');

    // TIFF 經 Windows 解碼顯示（AC-054）
    await page.keyboard.press('ArrowRight');
    await waitName(page, 'd-photo.tiff');
    assert.equal(await page.textContent('#image-pos'), '4 / 4');
    assert.equal(await page.textContent('#doc-meta'), '600 × 400');
    const tiff = await page.evaluate(() => {
      const im = document.querySelector('#image-el');
      return { src: im.src, w: im.naturalWidth, h: im.naturalHeight };
    });
    assert.match(tiff.src, /^docthumb:\/\/local\/.*d-photo\.tiff\?v=\d+&w=600$/);
    assert.deepEqual([tiff.w, tiff.h], [600, 400]);

    await page.keyboard.press('ArrowRight'); // 尾 → 頭
    await waitName(page, 'a-small.png');
    assert.equal(await page.textContent('#image-pos'), '1 / 4');
    const small = await stateOf(page);
    assert.equal(small.image.fit, true);
    assert.equal(small.image.shown, 1, '比視窗小的圖不放大');

    await page.keyboard.press('ArrowLeft'); // 頭 → 尾
    await waitName(page, 'd-photo.tiff');
    await page.click('#btn-prev');
    await waitName(page, 'c-vector.svg');
    await page.click('#btn-prev');
    await waitName(page, 'b-large.png');

    // 視窗標題跟著換
    await page.waitForFunction(() => document.querySelector('#doc-name').textContent === 'b-large.png');
    const title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
    assert.equal(title, 'b-large.png — DocReader');

    // 最近開啟只記得一開始開的那張
    const { recent } = await page.evaluate(() => window.docreader.getState());
    assert.deepEqual(recent.map((p) => path.basename(p)), ['b-large.png']);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-060 Word 檔直接顯示不支援，畫面不變、不呼叫任何外部程式', async () => {
  const dir = makeFolder();
  const { app, page } = await launch({ file: path.join(FIXTURES, 'sample.md') });
  try {
    await waitMode(page, 'md', 'md');
    const ok = await page.evaluate((p) => window.docreader.openPath(p), path.join(dir, '季度報告.docx'));
    assert.equal(ok, false);
    await page.waitForFunction(() => document.querySelector('#toast').classList.contains('show'));
    assert.match(await page.textContent('#toast'), /^不支援這種檔案：季度報告\.docx/);
    assert.equal(await page.getAttribute('#toast', 'data-kind'), 'error');
    assert.equal((await stateOf(page)).doc.type, 'md', '原本的文件留著');
    assert.deepEqual(await shellCalls(app), []);
    // 舊的「用預設程式開啟」功能已經拿掉
    assert.equal(await page.evaluate(() => typeof window.docreader.openDefault), 'undefined');
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
