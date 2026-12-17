'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

function on(channel, cb) {
  ipcRenderer.on(channel, (_event, payload) => cb(payload));
}

// 要交給軟體開啟的本機檔案（和 src/main/documents.js 的類型對應）
const DOC_EXT =
  /\.(md|markdown|mdown|mkd|pdf|html?|xhtml|png|jpe?g|jfif|gif|webp|svg|bmp|ico|avif|tiff?|heic|heif)$/i;

/**
 * 文件框架（HTML）裡的連結：使用者真的點下去時，網址交給瀏覽器、其他文件交給軟體開啟。
 * 這段跑在隔離環境，HTML 自己的腳本看不到，也無法取得任何軟體功能。
 */
function interceptFrameLinks() {
  const handler = (e) => {
    if (!e.isTrusted || e.defaultPrevented) return;
    if (e.type === 'click' && e.button !== 0) return;
    if (e.type === 'auxclick' && e.button !== 1) return;
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    let u;
    try {
      u = new URL(a.href);
    } catch {
      return;
    }
    const here = new URL(location.href);
    if (u.hash && u.origin === here.origin && u.pathname === here.pathname && u.search === here.search) return;
    const external = u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:';
    let localDoc = false;
    if (u.protocol === 'docfile:' || u.protocol === 'file:') {
      try {
        localDoc = DOC_EXT.test(decodeURIComponent(u.pathname));
      } catch {
        localDoc = false;
      }
    }
    if (!external && !localDoc) return;
    e.preventDefault();
    ipcRenderer.send('frame:link', u.href);
  };
  window.addEventListener('click', handler);
  window.addEventListener('auxclick', handler);
}

if (window.top === window) {
  contextBridge.exposeInMainWorld('docreader', {
    getState: () => ipcRenderer.invoke('app:get-state'),
    setSettings: (partial) => ipcRenderer.invoke('settings:set', partial),
    openDialog: () => ipcRenderer.invoke('doc:open-dialog'),
    openPath: (filePath, opts) =>
      ipcRenderer.invoke('doc:open-path', String(filePath), { recent: !(opts && opts.recent === false) }),
    openUrl: (url) => ipcRenderer.invoke('doc:open-url', String(url)),
    exportHtml: (opts) => ipcRenderer.invoke('doc:export-html', opts),
    print: () => ipcRenderer.invoke('doc:print'),
    stepImage: (delta) => ipcRenderer.invoke('doc:step-image', delta < 0 ? -1 : 1),
    openFolderDialog: () => ipcRenderer.invoke('doc:open-folder-dialog'),
    openFolderOfCurrent: () => ipcRenderer.invoke('doc:open-folder-of-current'),
    copyText: (text) => ipcRenderer.invoke('clipboard:write', String(text)),
    pathForFile: (file) => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        return '';
      }
    },
    onDocument: (cb) => on('doc:show', cb),
    onSettings: (cb) => on('app:settings', cb),
    onRecent: (cb) => on('app:recent', cb),
    onToast: (cb) => on('app:toast', cb),
    onCommand: (cb) => on('app:command', cb),
  });
} else {
  interceptFrameLinks();
}
