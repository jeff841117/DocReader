'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const FIXTURES = path.join(ROOT, 'test', 'fixtures');
const ELECTRON = require('electron'); // 開發用的 electron.exe 路徑

function tempDir(prefix = 'docreader-e2e-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/**
 * 啟動軟體。userData 用獨立資料夾，不碰使用者自己的設定。
 * 會把「用瀏覽器開網址」換成記錄下來，測試時不會真的開瀏覽器。
 */
async function launch({ file = null, userData = tempDir() } = {}) {
  const args = [ROOT];
  if (file) args.push(file);
  const app = await electron.launch({
    executablePath: ELECTRON,
    args,
    cwd: ROOT,
    env: { ...process.env, DOCREADER_USER_DATA: userData },
  });
  // 換成記錄：測試時不會真的開瀏覽器、Office 或檔案總管
  await app.evaluate(({ shell }) => {
    global.__opened = [];
    global.__shellCalls = [];
    shell.openExternal = async (url) => {
      global.__opened.push(url);
    };
    shell.openPath = async (p) => {
      global.__shellCalls.push(['openPath', p]);
      return '';
    };
    shell.showItemInFolder = (p) => {
      global.__shellCalls.push(['showItemInFolder', p]);
    };
  });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForFunction(() => typeof window.__docreaderState === 'function');
  return { app, page, userData, errors };
}

async function waitMode(page, mode, type) {
  await page.waitForFunction(
    ([m, t]) => {
      const s = window.__docreaderState();
      return s.mode === m && (!t || (s.doc && s.doc.type === t));
    },
    [mode, type],
    { timeout: 15000 }
  );
}

async function openedUrls(app) {
  return app.evaluate(() => global.__opened);
}

async function shellCalls(app) {
  return app.evaluate(() => global.__shellCalls);
}

module.exports = { ROOT, FIXTURES, ELECTRON, launch, waitMode, tempDir, openedUrls, shellCalls };
