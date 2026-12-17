'use strict';

const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  shell,
  clipboard,
  screen,
  session,
  nativeTheme,
  protocol,
  net,
  nativeImage,
} = require('electron');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

/**
 * 免安裝版（單一 exe）每次啟動會把程式解壓到 %TEMP%。有些電腦的 %TEMP% 從 AppData\Local 繼承了某個
 * AppContainer 的權限（例如其他沙盒工具加上的），這時 Electron 的沙盒程序讀不到程式資料夾，程式會直接結束。
 * 只替「這次自己解壓出來的程式資料夾」補上 ALL APPLICATION PACKAGES 的讀取權限
 * （Program Files 預設就有這個權限），不動其他任何資料夾。必須在建立任何視窗之前做。
 */
function letSandboxReadPortableAppDir() {
  if (process.platform !== 'win32' || !app.isPackaged || !process.env.PORTABLE_EXECUTABLE_DIR) return;
  const appDir = path.dirname(process.execPath);
  if (!appDir.toLowerCase().startsWith(require('os').tmpdir().toLowerCase())) return; // 只處理解壓在暫存資料夾的情況
  try {
    execFileSync('icacls', [appDir, '/grant', '*S-1-15-2-1:(OI)(CI)(RX)', '/Q'], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 20000,
    });
  } catch {
    /* 補不上就照原本的方式啟動 */
  }
}
letSandboxReadPortableAppDir();

const {
  detectType,
  listImages,
  stepInList,
  readText,
  findFileArg,
  checkOpenable,
  toDocUrl,
  urlToPath,
  DIALOG_FILTERS,
} = require('./documents');
const { cachedSize, listFolder, imageUrl, clampThumbWidth } = require('./images');
const { renderMarkdown } = require('./markdown');
const { buildStandaloneHtml } = require('./exporter');
const { createSettings, THEMES } = require('./settings');

// 設定資料放哪裡：
// - 測試：用獨立的資料夾，不碰使用者自己的設定
// - 免安裝版（單一 exe）：放在 exe 旁邊的 DocReader-data，不在電腦上留下其他東西
if (process.env.DOCREADER_USER_DATA) {
  app.setPath('userData', process.env.DOCREADER_USER_DATA);
} else if (process.env.PORTABLE_EXECUTABLE_DIR) {
  app.setPath('userData', path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'DocReader-data'));
}

// docfile：HTML 文件用的協定（見 documents.js 的 toDocUrl）。不開放 fetch，文件腳本無法用它讀檔。
// docthumb：用 Windows 解碼產生的圖片（TIFF、HEIC）。
protocol.registerSchemesAsPrivileged([
  { scheme: 'docfile', privileges: { standard: true, secure: true, stream: true } },
  { scheme: 'docthumb', privileges: { standard: true, secure: true } },
]);

const APP_NAME = 'DocReader';
const RENDERER = path.join(__dirname, '..', 'renderer', 'index.html');
const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');

let win = null;
let settings = null;
let current = null; // { path, type }
let pendingFile = null;
let watchedPath = null;
let reloadTimer = null;

// ---------- 開啟文件 ----------

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function showError(message) {
  send('app:toast', { kind: 'error', message });
}

/**
 * 開啟檔案或圖片資料夾。
 * addRecent：要不要加進最近開啟（在同資料夾切換圖片、從瀑布流點開圖片時不加，避免清單被洗掉）。
 * focus：開資料夾時要捲到、標示的圖片檔名（從單張圖片回到瀑布流時用）。
 */
async function openPath(filePath, { hash = null, addRecent = true, focus = null } = {}) {
  if (typeof filePath !== 'string' || !filePath) return false;
  const resolved = path.resolve(filePath);
  const check = checkOpenable(resolved);
  if (!check.ok) {
    showError(check.error);
    return false;
  }
  current = { path: resolved, type: check.type };
  if (addRecent) settings.addRecent(resolved);
  watch(resolved);
  buildMenu();
  if (addRecent) send('app:recent', settings.get().recent);
  return sendDocument({ hash, focus });
}

async function sendDocument({ reload = false, hash = null, focus = null } = {}) {
  if (!current) return false;
  const target = current;
  const { path: filePath, type } = target;
  const name = path.basename(filePath) || filePath; // 磁碟根目錄（D:\）沒有 basename
  const doc = { type, path: filePath, name, reload, hash };
  try {
    if (type === 'md') {
      const { html, toc, title } = renderMarkdown(readText(filePath), { cjkSpacing: settings.get().cjkSpacing });
      Object.assign(doc, { html, toc, title, baseHref: pathToFileURL(path.dirname(filePath) + path.sep).href });
    } else if (type === 'html') {
      doc.url = toDocUrl(filePath);
    } else if (type === 'pdf') {
      doc.url = pathToFileURL(filePath).href;
    } else if (type === 'image') {
      const stat = fs.statSync(filePath);
      const dims = await cachedSize(filePath, stat);
      const list = listImages(path.dirname(filePath));
      // 網址加上修改時間，檔案被改過時不會拿到快取的舊圖
      doc.url = imageUrl(filePath, stat, dims);
      doc.width = dims ? dims.width : 0;
      doc.height = dims ? dims.height : 0;
      doc.index = list.findIndex((n) => n.toLowerCase() === name.toLowerCase());
      doc.total = list.length;
    } else if (type === 'folder') {
      doc.items = await listFolder(filePath);
      doc.focus = focus;
    }
  } catch (err) {
    showError(`無法讀取 ${name}：${err.message}`);
    return false;
  }
  if (current !== target) return false; // 讀資料夾的時候又開了別的檔
  send('doc:show', doc);
  if (win) win.setTitle(`${name} — ${APP_NAME}`);
  return true;
}

/** 同資料夾的上一張／下一張圖片。 */
function stepImage(delta) {
  if (!current || current.type !== 'image') return false;
  const dir = path.dirname(current.path);
  const next = stepInList(listImages(dir), path.basename(current.path), delta === -1 ? -1 : 1);
  if (!next) return false;
  return openPath(path.join(dir, next), { addRecent: false });
}

/** 從單張圖片回到它所在資料夾的瀑布流，並捲到這張圖。 */
function openFolderOfCurrent() {
  if (!current || current.type !== 'image') return false;
  return openPath(path.dirname(current.path), { addRecent: false, focus: path.basename(current.path) });
}

async function showOpenFolderDialog() {
  const res = await dialog.showOpenDialog(win, {
    title: '開啟圖片資料夾',
    properties: ['openDirectory'],
    defaultPath: current ? (current.type === 'folder' ? current.path : path.dirname(current.path)) : undefined,
  });
  if (!res.canceled && res.filePaths[0]) openPath(res.filePaths[0]);
}

// ---------- docthumb://：Windows 解碼的圖片 ----------

const thumbCache = new Map(); // key → { body, type }，依加入順序淘汰
let thumbCacheBytes = 0;
const THUMB_CACHE_MAX_BYTES = 200 * 1024 * 1024;
let thumbQueue = Promise.resolve();

function cacheThumb(key, value) {
  thumbCache.set(key, value);
  thumbCacheBytes += value.body.length;
  for (const [k, v] of thumbCache) {
    if (thumbCacheBytes <= THUMB_CACHE_MAX_BYTES) break;
    thumbCache.delete(k);
    thumbCacheBytes -= v.body.length;
  }
}

/** 有沒有半透明的像素：有的話用 PNG 保留透明，沒有就用 JPEG（小很多）。 */
function hasAlpha(image) {
  const bmp = image.toBitmap(); // BGRA
  for (let i = 3; i < bmp.length; i += 4) if (bmp[i] !== 255) return true;
  return false;
}

async function serveThumb(request) {
  const filePath = urlToPath(request.url);
  if (!filePath || detectType(filePath) !== 'image') return new Response(null, { status: 400 });
  let stat;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) return new Response(null, { status: 404 });
  } catch {
    return new Response(null, { status: 404 });
  }
  const dims = await cachedSize(filePath, stat);
  const width = clampThumbWidth(new URL(request.url).searchParams.get('w'), dims);
  const height = dims ? Math.max(1, Math.ceil((width * dims.height) / dims.width)) : width;
  const key = `${filePath}|${stat.mtimeMs}|${width}`;
  let hit = thumbCache.get(key);
  if (!hit) {
    // Windows 縮圖在主程序執行：排隊一張一張做，中間讓出時間，介面不會卡住
    const job = thumbQueue.then(async () => {
      await new Promise((r) => setImmediate(r));
      const image = await nativeImage.createThumbnailFromPath(filePath, { width, height });
      if (image.isEmpty()) throw new Error('empty');
      return hasAlpha(image)
        ? { body: image.toPNG(), type: 'image/png' }
        : { body: image.toJPEG(90), type: 'image/jpeg' };
    });
    thumbQueue = job.catch(() => {});
    try {
      hit = await job;
      cacheThumb(key, hit);
    } catch {
      return new Response(null, { status: 415 }); // Windows 沒有這種格式的解碼器
    }
  }
  return new Response(hit.body, { headers: { 'content-type': hit.type, 'cache-control': 'max-age=31536000' } });
}

function revealCurrent() {
  if (!current) return false;
  shell.showItemInFolder(current.path);
  return true;
}

function watch(filePath) {
  if (watchedPath === filePath) return;
  if (watchedPath) fs.unwatchFile(watchedPath);
  watchedPath = filePath;
  fs.watchFile(filePath, { interval: 600 }, (curr, prev) => {
    if (!current || current.path !== filePath) return;
    if (curr.mtimeMs === 0 && curr.size === 0) {
      showError(`檔案已被刪除或移動：${path.basename(filePath)}`);
      return;
    }
    if (curr.mtimeMs === prev.mtimeMs && curr.size === prev.size) return;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => sendDocument({ reload: true }), 150);
  });
}

/** 處理從文件裡點出來的網址：網址用瀏覽器開，本機文件在軟體裡開。 */
function handleUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return;
  }
  if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') {
    shell.openExternal(url.href);
    return;
  }
  if (url.protocol !== 'file:' && url.protocol !== 'docfile:') return;
  const filePath = urlToPath(url.href);
  if (!filePath) return;
  const hash = url.hash ? decodeURIComponent(url.hash.slice(1)) : null;
  if (detectType(filePath)) {
    openPath(filePath, { hash });
  } else if (fs.existsSync(filePath)) {
    // 不直接執行未知檔案，只在檔案總管中顯示位置
    shell.showItemInFolder(filePath);
  } else {
    showError(`找不到檔案：${filePath}`);
  }
}

async function showOpenDialog() {
  const res = await dialog.showOpenDialog(win, {
    title: '開啟文件',
    properties: ['openFile'],
    filters: DIALOG_FILTERS,
    defaultPath: current ? path.dirname(current.path) : undefined,
  });
  if (!res.canceled && res.filePaths[0]) openPath(res.filePaths[0]);
}

async function exportHtml({ theme, fontSize } = {}) {
  if (!current || current.type !== 'md') return { ok: false };
  const base = path.basename(current.path).replace(/\.[^.]+$/, '');
  const res = await dialog.showSaveDialog(win, {
    title: '匯出 HTML',
    defaultPath: path.join(path.dirname(current.path), `${base}.html`),
    filters: [{ name: 'HTML', extensions: ['html'] }],
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  try {
    const out = buildDocumentHtml(current.path, { theme, fontSize });
    fs.writeFileSync(res.filePath, out, 'utf8');
    return { ok: true, path: res.filePath };
  } catch (err) {
    return { ok: false, error: `匯出失敗：${err.message}` };
  }
}

function buildDocumentHtml(mdPath, { theme, fontSize }) {
  const { html, title } = renderMarkdown(readText(mdPath), { cjkSpacing: settings.get().cjkSpacing });
  const css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'markdown.css'), 'utf8');
  return buildStandaloneHtml({
    html,
    title: title || path.basename(mdPath),
    theme,
    fontSize,
    css,
    baseDir: path.dirname(mdPath),
  });
}

function printDocument() {
  if (!current || current.type !== 'md' || !win) return Promise.resolve(false);
  return new Promise((resolve) => {
    win.webContents.print({ printBackground: true }, (ok, reason) => {
      if (!ok && reason && !/cancel/i.test(reason)) showError(`列印失敗：${reason}`);
      resolve(ok);
    });
  });
}

// ---------- 設定 ----------

function updateSettings(partial) {
  const before = settings.get();
  const after = settings.update(partial);
  send('app:settings', publicSettings());
  if (before.cjkSpacing !== after.cjkSpacing && current && current.type === 'md') sendDocument({ reload: true });
  buildMenu();
  return publicSettings();
}

function publicSettings() {
  const { theme, fontSize, toc, cjkSpacing, gridColumns, gridSize } = settings.get();
  return { theme, fontSize, toc, cjkSpacing, gridColumns, gridSize };
}

// ---------- 選單 ----------

function buildMenu() {
  const s = settings.get();
  const isMd = !!current && current.type === 'md';
  const recentItems = s.recent.length
    ? [
        ...s.recent.map((p) => ({ label: p.replace(/&/g, '&&'), click: () => openPath(p) })),
        { type: 'separator' },
        { label: '清除清單', click: () => { settings.clearRecent(); buildMenu(); send('app:recent', []); } },
      ]
    : [{ label: '（沒有）', enabled: false }];

  const themeLabels = { system: '跟隨系統', light: '淺色', dark: '深色', sepia: '護眼' };

  const template = [
    {
      label: '檔案(&F)',
      submenu: [
        { label: '開啟…', accelerator: 'CmdOrCtrl+O', click: showOpenDialog },
        { label: '開啟圖片資料夾…', accelerator: 'CmdOrCtrl+Shift+O', click: showOpenFolderDialog },
        { label: '最近開啟', submenu: recentItems },
        { type: 'separator' },
        { label: '重新載入', accelerator: 'F5', enabled: !!current, click: () => sendDocument({ reload: true }) },
        { label: '在資料夾中顯示', enabled: !!current, click: revealCurrent },
        { type: 'separator' },
        { label: '匯出 HTML…', accelerator: 'CmdOrCtrl+Shift+E', enabled: isMd, click: () => send('app:command', 'export') },
        { label: '列印…', accelerator: 'CmdOrCtrl+P', enabled: isMd, click: () => send('app:command', 'print') },
        { type: 'separator' },
        { label: '結束', role: 'quit' },
      ],
    },
    {
      label: '編輯(&E)',
      submenu: [
        { label: '複製', role: 'copy' },
        { label: '全選', role: 'selectAll' },
      ],
    },
    {
      label: '檢視(&V)',
      submenu: [
        { label: '顯示目錄', type: 'checkbox', checked: s.toc, accelerator: 'CmdOrCtrl+\\', click: () => updateSettings({ toc: !settings.get().toc }) },
        { label: '中英文自動空格', type: 'checkbox', checked: s.cjkSpacing, click: () => updateSettings({ cjkSpacing: !settings.get().cjkSpacing }) },
        { type: 'separator' },
        // Markdown 時調字級，圖片時縮放：由畫面依目前的文件決定
        { id: 'zoom-in', label: '放大', accelerator: 'CmdOrCtrl+=', click: () => send('app:command', 'zoom-in') },
        { id: 'zoom-out', label: '縮小', accelerator: 'CmdOrCtrl+-', click: () => send('app:command', 'zoom-out') },
        { id: 'zoom-reset', label: '重設大小', accelerator: 'CmdOrCtrl+0', click: () => send('app:command', 'zoom-reset') },
        { type: 'separator' },
        {
          label: '主題',
          submenu: THEMES.map((t) => ({
            label: themeLabels[t],
            type: 'radio',
            checked: s.theme === t,
            click: () => updateSettings({ theme: t }),
          })),
        },
        { type: 'separator' },
        { label: '全螢幕', role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ label: '開發人員工具', role: 'toggleDevTools' }]),
      ],
    },
    {
      label: '說明(&H)',
      submenu: [
        {
          label: `關於 ${APP_NAME}`,
          click: () =>
            dialog.showMessageBox(win, {
              type: 'info',
              title: `關於 ${APP_NAME}`,
              message: `${APP_NAME} ${app.getVersion()}`,
              detail:
                'Markdown／PDF／HTML／圖片閱讀器。\nMarkdown 自動排版、目錄、中英文自動空格、匯出 HTML。\n圖片資料夾以瀑布流瀏覽。\n\nMIT 授權開源。',
            }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- IPC ----------

function fromApp(event) {
  return win && event.senderFrame && event.senderFrame === win.webContents.mainFrame;
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromApp(event)) throw new Error('forbidden');
    return fn(...args);
  });
}

function registerIpc() {
  handle('app:get-state', () => ({ settings: publicSettings(), recent: settings.get().recent }));
  handle('settings:set', (partial) => updateSettings(partial));
  handle('doc:open-dialog', () => showOpenDialog());
  // opts.recent === false：從瀑布流點開的圖片，不加進最近開啟
  handle('doc:open-path', (p, opts) => openPath(p, { addRecent: !(opts && opts.recent === false) }));
  handle('doc:open-folder-dialog', () => showOpenFolderDialog());
  handle('doc:open-folder-of-current', () => openFolderOfCurrent());
  handle('doc:open-url', (url) => handleUrl(String(url)));
  handle('doc:export-html', (opts) => exportHtml(opts || {}));
  handle('doc:print', () => printDocument());
  handle('doc:step-image', (delta) => stepImage(Number(delta)));
  // 文件框架（HTML）裡使用者點擊的連結
  ipcMain.on('frame:link', (event, url) => {
    if (!win || event.sender !== win.webContents) return;
    const frame = event.senderFrame;
    if (!frame || frame === win.webContents.mainFrame) return;
    handleUrl(String(url));
  });
  handle('clipboard:write', (text) => {
    clipboard.writeText(String(text).slice(0, 5 * 1024 * 1024));
    return true;
  });
}

// ---------- 視窗 ----------

function validBounds(b) {
  if (!b || !Number.isFinite(b.width) || !Number.isFinite(b.height)) return null;
  if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) return { width: b.width, height: b.height };
  const visible = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 80;
  });
  return visible ? b : { width: b.width, height: b.height };
}

function initialBackground() {
  const t = settings.get().theme;
  const dark = t === 'dark' || (t === 'system' && nativeTheme.shouldUseDarkColors);
  if (dark) return '#0d1117';
  return t === 'sepia' ? '#f6eedb' : '#ffffff';
}

function createWindow() {
  const saved = validBounds(settings.get().window) || {};
  win = new BrowserWindow({
    width: saved.width || 1180,
    height: saved.height || 860,
    x: saved.x,
    y: saved.y,
    minWidth: 560,
    minHeight: 420,
    title: APP_NAME,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: initialBackground(),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      plugins: true, // Chromium 內建 PDF 檢視器
      nodeIntegrationInSubFrames: true, // 讓 preload 在文件框架裡攔截連結（不會暴露任何功能給文件）
      spellcheck: false,
    },
  });
  if (settings.get().window && settings.get().window.maximized) win.maximize();

  const wc = win.webContents;

  // 外殼本身永遠不被導走；拖放檔案到視窗造成的導向改成開啟檔案
  wc.on('will-navigate', (event) => {
    event.preventDefault();
    handleUrl(event.url);
  });

  // 子框架（HTML／PDF 文件）的導向
  wc.on('will-frame-navigate', (event) => {
    if (event.isMainFrame) return;
    const frame = event.frame;
    if (!frame || frame.parent !== wc.mainFrame) return; // 只管文件框架本身，不管文件裡面再嵌的框架
    let url;
    try {
      url = new URL(event.url);
    } catch {
      return;
    }
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') {
      event.preventDefault();
      shell.openExternal(url.href);
      return;
    }
    if ((url.protocol === 'file:' || url.protocol === 'docfile:') && current) {
      const target = urlToPath(url.href);
      if (!target) return;
      if (path.resolve(target).toLowerCase() === current.path.toLowerCase()) return; // 載入目前的文件
      if (detectType(target)) {
        event.preventDefault();
        openPath(target, { hash: url.hash ? decodeURIComponent(url.hash.slice(1)) : null });
      }
    }
  });

  wc.setWindowOpenHandler(({ url }) => {
    handleUrl(url);
    return { action: 'deny' };
  });

  wc.on('did-finish-load', () => {
    if (pendingFile) {
      const f = pendingFile;
      pendingFile = null;
      openPath(f);
    } else if (current) {
      sendDocument();
    }
  });

  win.once('ready-to-show', () => win.show());

  win.on('close', () => {
    const maximized = win.isMaximized();
    const b = maximized ? win.getNormalBounds() : win.getBounds();
    settings.setWindow({ ...b, maximized });
  });
  win.on('closed', () => {
    win = null;
  });

  const s = settings.get();
  win.loadFile(RENDERER, { query: { theme: s.theme, font: String(s.fontSize) } });
}

// ---------- docfile:// ----------

async function serveDocFile(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
  const filePath = urlToPath(request.url);
  if (!filePath) return new Response(null, { status: 400 });
  try {
    if (!fs.statSync(filePath).isFile()) return new Response(null, { status: 404 });
  } catch {
    return new Response(null, { status: 404 });
  }
  return net.fetch(pathToFileURL(filePath).href);
}

// ---------- 啟動 ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv, cwd) => {
    const file = findFileArg(argv, { packaged: app.isPackaged, cwd, appPath: app.getAppPath() });
    if (!win || !settings) {
      if (file) pendingFile = file;
      return;
    }
    {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    if (file) openPath(file);
  });

  app.whenReady().then(() => {
    settings = createSettings(app.getPath('userData'));
    pendingFile = findFileArg(process.argv, { packaged: app.isPackaged, appPath: app.getAppPath() });

    // 文件裡的網頁不能要求相機、定位、通知等權限
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(permission === 'fullscreen');
    });

    protocol.handle('docfile', serveDocFile);
    protocol.handle('docthumb', serveThumb);
    registerIpc();
    buildMenu();
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
