'use strict';

// 實際啟動 DocReader 視窗操作的測試（Playwright 驅動 Electron）

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { FIXTURES, ROOT, ELECTRON, launch, waitMode, tempDir, openedUrls } = require('./helpers');

const SAMPLE_MD = path.join(FIXTURES, 'sample.md');
const SAMPLE_PDF = path.join(FIXTURES, 'sample.pdf');
const SAMPLE_HTML = path.join(FIXTURES, 'html', 'page.html');

function htmlFrame(page) {
  return page.frames().find((f) => f.url().endsWith('/page.html'));
}

test('AC-003 AC-010~AC-014 AC-017 用命令列開啟 Markdown，排版、目錄、圖片、安全都正確', async () => {
  const { app, page, errors } = await launch({ file: SAMPLE_MD });
  try {
    await waitMode(page, 'md', 'md');
    assert.match(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle()), /sample\.md — DocReader/);

    const info = await page.evaluate(() => {
      const body = document.querySelector('#md-body');
      const img = body.querySelector('img[alt="示意圖"]');
      return {
        h1: body.querySelector('h1').textContent,
        table: !!body.querySelector('.table-wrap table th'),
        checkbox: body.querySelectorAll('input.task-list-item-checkbox').length,
        checked: body.querySelectorAll('input.task-list-item-checkbox:checked').length,
        hljs: body.querySelectorAll('.hljs-keyword').length,
        copyButtons: body.querySelectorAll('.code-copy').length,
        langs: [...body.querySelectorAll('.code-lang')].map((e) => e.textContent),
        imgLoaded: img && img.complete && img.naturalWidth === 480,
        footnotes: !!body.querySelector('section.footnotes'),
        frontMatter: body.textContent.includes('author:'),
        tocCount: document.querySelectorAll('#toc-list a').length,
        tocVisible: getComputedStyle(document.querySelector('#toc')).display !== 'none',
        scriptRan: window.__mdScriptRan === true || window.__mdOnerrorRan === true,
        scriptTags: body.querySelectorAll('script').length,
        onerrorAttrs: body.querySelectorAll('[onerror]').length,
        firstP: body.querySelector('p').textContent,
        lineHeight: parseFloat(getComputedStyle(body.querySelector('p')).lineHeight) / parseFloat(getComputedStyle(body.querySelector('p')).fontSize),
        maxWidth: getComputedStyle(body).maxWidth,
      };
    });
    assert.equal(info.h1, 'DocReader 範例文件');
    assert.equal(info.table, true);
    assert.equal(info.checkbox, 2);
    assert.equal(info.checked, 1);
    assert.ok(info.hljs > 0, '程式碼要上色');
    assert.equal(info.copyButtons, 2);
    assert.deepEqual(info.langs, ['JavaScript', 'Python']);
    assert.equal(info.imgLoaded, true, '相對路徑的中文檔名圖片要載入');
    assert.equal(info.footnotes, true);
    assert.equal(info.frontMatter, false, 'front matter 不出現在內文');
    assert.equal(info.tocCount, 13);
    assert.equal(info.tocVisible, true);
    assert.equal(info.scriptRan, false, 'Markdown 裡的腳本不可執行');
    assert.equal(info.scriptTags, 0);
    assert.equal(info.onerrorAttrs, 0);
    assert.match(info.firstP, /測試 DocReader 的 Markdown 文件，裡面混了 English 和中文，還有 100% 的數字。這一行/);
    assert.ok(info.lineHeight > 1.7 && info.lineHeight < 2, `行高 ${info.lineHeight}`);
    assert.equal(info.maxWidth, '736px'); // 46em × 16px

    // 點目錄跳到該段，並標示目前段落
    await page.click('#toc-list a[data-id="結尾"]');
    await page.waitForFunction(() => window.__docreaderState().activeId === '結尾', null, { timeout: 5000 });
    const top = await page.evaluate(() => document.querySelector('#md-scroll').scrollTop);
    assert.ok(top > 500, `應該捲到下方，scrollTop=${top}`);

    // 複製按鈕
    await page.click('.code-copy >> nth=0');
    await page.waitForFunction(() => document.querySelector('.code-copy').textContent === '已複製');
    const clip = await app.evaluate(({ clipboard }) => clipboard.readText());
    assert.match(clip, /function fib\(n\)/);

    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('AC-015 AC-016 中英空格開關、主題、字級可切換，重開後仍保留', async () => {
  const userData = tempDir();
  let { app, page } = await launch({ file: SAMPLE_MD, userData });
  try {
    await waitMode(page, 'md', 'md');
    const para = () => page.evaluate(() => document.querySelector('#md-body p').textContent);
    assert.match(await para(), /測試 DocReader 的/);

    await page.click('#btn-spacing');
    await page.waitForFunction(() => document.querySelector('#md-body p').textContent.includes('測試DocReader的'));
    assert.equal(await page.getAttribute('#btn-spacing', 'aria-pressed'), 'false');

    await page.selectOption('#theme-select', 'dark');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('#viewer')).backgroundColor);
    assert.equal(bg, 'rgb(13, 17, 23)');

    await page.click('#btn-font-inc');
    await page.click('#btn-font-inc');
    await page.waitForFunction(() => document.querySelector('#font-label').textContent === '113%');
    const fs1 = await page.evaluate(() => getComputedStyle(document.querySelector('#md-body')).fontSize);
    assert.equal(fs1, '18px');

    await page.selectOption('#theme-select', 'sepia');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'sepia');

    await page.click('#btn-toc');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#toc')).display === 'none');
  } finally {
    await app.close();
  }

  ({ app, page } = await launch({ file: SAMPLE_MD, userData }));
  try {
    await waitMode(page, 'md', 'md');
    await page.waitForFunction(() => document.querySelector('#font-label').textContent === '113%');
    const s = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      select: document.querySelector('#theme-select').value,
      toc: getComputedStyle(document.querySelector('#toc')).display,
      spacing: document.querySelector('#btn-spacing').getAttribute('aria-pressed'),
      p: document.querySelector('#md-body p').textContent,
    }));
    assert.equal(s.theme, 'sepia');
    assert.equal(s.select, 'sepia');
    assert.equal(s.toc, 'none');
    assert.equal(s.spacing, 'false');
    assert.match(s.p, /測試DocReader的/);
  } finally {
    await app.close();
  }
});

test('AC-018 AC-020 Markdown 裡的連結：錨點捲動、網址交給瀏覽器、PDF 在軟體內開啟', async () => {
  const { app, page } = await launch({ file: SAMPLE_MD });
  try {
    await waitMode(page, 'md', 'md');

    await page.evaluate(() => (document.querySelector('#md-scroll').scrollTop = 99999));
    await page.click('#md-body a:text("回到文字樣式")');
    await page.waitForFunction(() => window.__docreaderState().activeId === '文字樣式', null, { timeout: 5000 });

    await page.click('#md-body a:text("Electron 官網")');
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(await openedUrls(app), ['https://www.electronjs.org/']);
    assert.equal((await page.evaluate(() => window.__docreaderState())).mode, 'md', '外殼不能被導走');

    await page.click('#md-body a:text("另一份 PDF")');
    await waitMode(page, 'frame', 'pdf');
    const frame = await page.evaluate(() => {
      const f = document.querySelector('#frame-host iframe');
      return { src: f.src, sandbox: f.getAttribute('sandbox'), w: f.clientWidth, h: f.clientHeight };
    });
    assert.match(frame.src, /^file:\/\/\/.*sample\.pdf$/);
    assert.equal(frame.sandbox, null, 'PDF 檢視器不能放在沙盒裡');
    assert.ok(frame.w > 400 && frame.h > 300);
    // Chromium 內建 PDF 檢視器有載入
    let viewer = false;
    for (let i = 0; i < 40 && !viewer; i++) {
      viewer = page.frames().some((f) => f.url().startsWith('chrome-extension://'));
      if (!viewer) await new Promise((r) => setTimeout(r, 250));
    }
    assert.ok(viewer, 'PDF 檢視器沒有出現');
    // PDF 時隱藏 Markdown 專用工具
    assert.equal(await page.isVisible('#btn-export'), false);
    assert.equal(await page.isVisible('#md-tools'), false);
  } finally {
    await app.close();
  }
});

test('AC-021 AC-022 HTML 帶自己的 CSS 與圖片顯示，腳本碰不到軟體，外部連結交給瀏覽器', async () => {
  const { app, page } = await launch({ file: SAMPLE_HTML });
  try {
    await waitMode(page, 'frame', 'html');
    let frame;
    for (let i = 0; i < 40 && !frame; i++) {
      frame = htmlFrame(page);
      if (!frame) await new Promise((r) => setTimeout(r, 250));
    }
    assert.ok(frame, 'HTML 框架沒有出現');
    await frame.waitForFunction(() => document.getElementById('logo').complete && document.body.dataset.probe);
    const r = await frame.evaluate(() => ({
      color: getComputedStyle(document.querySelector('.styled')).color,
      logo: document.getElementById('logo').naturalWidth,
      script: document.getElementById('script-result').textContent,
      probe: JSON.parse(document.body.dataset.probe),
    }));
    assert.equal(r.color, 'rgb(200, 30, 90)', 'HTML 自己的 CSS 要套用');
    assert.equal(r.logo, 120, 'HTML 自己的圖片要載入');
    assert.equal(r.script, '腳本已執行');
    assert.deepEqual(r.probe, { parentAccess: 'blocked', apiVisible: false });

    // 腳本不能把整個軟體導走
    await frame.evaluate(() => {
      try {
        window.top.location.href = 'https://example.com/hijack';
      } catch (e) {
        /* 預期被擋 */
      }
    });
    await new Promise((r2) => setTimeout(r2, 400));
    assert.match(page.url(), /renderer\/index\.html/);

    // 文件裡的腳本看不到 preload 的任何東西
    assert.equal(await frame.evaluate(() => typeof window.docreader), 'undefined');

    // 使用者點外部連結：交給瀏覽器，HTML 頁面留著
    await frame.click('#ext-link');
    await new Promise((r2) => setTimeout(r2, 500));
    assert.deepEqual(await openedUrls(app), ['https://example.com/']);
    assert.ok(htmlFrame(page), '點外部連結後 HTML 頁面仍在');

    // 腳本自己觸發的假點擊不會開瀏覽器（頁面會被 CSP 擋下，只影響它自己）
    await htmlFrame(page).evaluate(() =>
      document.getElementById('ext-link').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    );
    await new Promise((r2) => setTimeout(r2, 500));
    assert.deepEqual(await openedUrls(app), ['https://example.com/']);
    assert.match(page.url(), /renderer\/index\.html/);

    // HTML 裡指向 Markdown 的連結改由軟體開啟
    await page.evaluate((p) => window.docreader.openPath(p), SAMPLE_HTML);
    let again;
    for (let i = 0; i < 40 && !again; i++) {
      again = htmlFrame(page);
      if (!again) await new Promise((r2) => setTimeout(r2, 250));
    }
    await again.waitForSelector('#md-link');
    await again.click('#md-link');
    await waitMode(page, 'md', 'md');
  } finally {
    await app.close();
  }
});

test('AC-004 AC-005 錯誤訊息與最近開啟清單', async () => {
  const userData = tempDir();
  let { app, page } = await launch({ userData });
  try {
    assert.equal(await page.isVisible('#welcome'), true);
    await page.evaluate((p) => window.docreader.openPath(p), path.join(FIXTURES, 'html', 'style.css'));
    await page.waitForFunction(() => document.querySelector('#toast').classList.contains('show'));
    assert.match(await page.textContent('#toast'), /不支援這種檔案：style\.css/);
    assert.equal(await page.getAttribute('#toast', 'data-kind'), 'error');

    await page.evaluate((p) => window.docreader.openPath(p), path.join(FIXTURES, 'nope.md'));
    await page.waitForFunction(() => /找不到檔案/.test(document.querySelector('#toast').textContent));
    assert.equal(await page.isVisible('#welcome'), true, '開不了時維持原畫面');

    await page.evaluate((p) => window.docreader.openPath(p), SAMPLE_PDF);
    await waitMode(page, 'frame', 'pdf');
    await page.evaluate((p) => window.docreader.openPath(p), SAMPLE_MD);
    await waitMode(page, 'md', 'md');
  } finally {
    await app.close();
  }

  ({ app, page } = await launch({ userData }));
  try {
    await page.waitForSelector('#recent-list .recent-item');
    const names = await page.$$eval('#recent-list .recent-name', (els) => els.map((e) => e.textContent));
    assert.deepEqual(names, ['sample.md', 'sample.pdf']);
    await page.click('#recent-list .recent-item >> nth=1');
    await waitMode(page, 'frame', 'pdf');
  } finally {
    await app.close();
  }
});

test('AC-019 檔案在外部被修改後自動更新，並保留捲動位置', async () => {
  const dir = tempDir();
  const file = path.join(dir, 'live.md');
  const lines = ['# 即時更新', '', '第一版內容', ''];
  for (let i = 0; i < 80; i++) lines.push(`段落 ${i}`, '');
  fs.writeFileSync(file, lines.join('\n'));
  const { app, page } = await launch({ file });
  try {
    await waitMode(page, 'md', 'md');
    await page.evaluate(() => (document.querySelector('#md-scroll').scrollTop = 600));
    await new Promise((r) => setTimeout(r, 200));
    const t0 = Date.now();
    fs.writeFileSync(file, lines.join('\n').replace('第一版內容', '第二版內容'));
    await page.waitForFunction(() => document.querySelector('#md-body').textContent.includes('第二版內容'), null, { timeout: 5000 });
    const elapsed = Date.now() - t0;
    assert.ok(elapsed < 2000, `更新花了 ${elapsed}ms`);
    const top = await page.evaluate(() => document.querySelector('#md-scroll').scrollTop);
    assert.equal(top, 600);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-030 匯出單一 HTML 檔：帶主題、圖片內嵌', async () => {
  const dir = tempDir();
  const out = path.join(dir, '匯出 測試.html');
  const { app, page } = await launch({ file: SAMPLE_MD });
  try {
    await waitMode(page, 'md', 'md');
    await app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    }, out);
    await page.selectOption('#theme-select', 'dark');
    await page.click('#btn-export');
    await page.waitForFunction(() => /已匯出/.test(document.querySelector('#toast').textContent));
    const html = fs.readFileSync(out, 'utf8');
    assert.match(html, /data-theme="dark"/);
    assert.match(html, /<title>DocReader 範例文件<\/title>/);
    assert.match(html, /data:image\/png;base64,/);
    assert.match(html, /class="hljs-keyword"/);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-031 列印時不印工具列與目錄', async () => {
  const { app, page } = await launch({ file: SAMPLE_MD });
  try {
    await waitMode(page, 'md', 'md');
    await page.emulateMedia({ media: 'print' });
    const r = await page.evaluate(() => ({
      toolbar: getComputedStyle(document.querySelector('#toolbar')).display,
      toc: getComputedStyle(document.querySelector('#toc')).display,
      scroll: getComputedStyle(document.querySelector('#md-scroll')).overflow,
      copy: getComputedStyle(document.querySelector('.code-copy')).display,
    }));
    assert.deepEqual(r, { toolbar: 'none', toc: 'none', scroll: 'visible', copy: 'none' });
  } finally {
    await app.close();
  }
});

test('AC-002 拖放進視窗造成的導向會改成開啟檔案，外殼不會被換掉', async () => {
  const { app, page } = await launch();
  try {
    // 拖放到沒有處理的地方時，Chromium 會把整頁導向該檔案；軟體應攔下並開啟它
    await page.evaluate((u) => {
      window.location.href = u;
    }, 'file:///' + SAMPLE_PDF.replace(/\\/g, '/'));
    await waitMode(page, 'frame', 'pdf');
    assert.match(page.url(), /renderer\/index\.html/);
  } finally {
    await app.close();
  }
});

test('AC-003 軟體已開著時，再開另一個檔會交給原本的視窗', async () => {
  const userData = tempDir();
  const { app, page } = await launch({ file: SAMPLE_MD, userData });
  try {
    await waitMode(page, 'md', 'md');
    const second = spawn(ELECTRON, [ROOT, SAMPLE_PDF], {
      cwd: ROOT,
      env: { ...process.env, DOCREADER_USER_DATA: userData },
      stdio: 'ignore',
    });
    const code = await new Promise((resolve) => second.on('exit', resolve));
    assert.equal(code, 0, '第二個執行個體應該直接結束');
    await waitMode(page, 'frame', 'pdf');
    const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    assert.equal(windows, 1);
  } finally {
    await app.close();
  }
});
