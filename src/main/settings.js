'use strict';

const fs = require('fs');
const path = require('path');

const THEMES = ['system', 'light', 'dark', 'sepia'];
// 瀑布流的大小：小／中／大／超大（每欄寬度 160／220／320／480）、填滿視窗
const GRID_SIZES = ['s', 'm', 'l', 'xl', 'fill'];
const MAX_RECENT = 10;

const DEFAULTS = Object.freeze({
  theme: 'system',
  fontSize: 16,
  toc: true,
  cjkSpacing: true,
  gridColumns: 4,
  gridSize: 'm',
  recent: [],
  window: null,
});

/** 只接受合法的設定值，其餘丟掉。 */
function sanitize(partial) {
  const out = {};
  if (!partial || typeof partial !== 'object') return out;
  if (THEMES.includes(partial.theme)) out.theme = partial.theme;
  if (Number.isFinite(partial.fontSize)) out.fontSize = Math.min(32, Math.max(10, Math.round(partial.fontSize)));
  if (typeof partial.toc === 'boolean') out.toc = partial.toc;
  if (typeof partial.cjkSpacing === 'boolean') out.cjkSpacing = partial.cjkSpacing;
  if (Number.isFinite(partial.gridColumns)) out.gridColumns = Math.min(8, Math.max(1, Math.round(partial.gridColumns)));
  if (GRID_SIZES.includes(partial.gridSize)) out.gridSize = partial.gridSize;
  return out;
}

function createSettings(dir) {
  const file = path.join(dir, 'settings.json');
  let data = { ...DEFAULTS };
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    data = { ...DEFAULTS, ...sanitize(saved) };
    if (Array.isArray(saved.recent)) data.recent = saved.recent.filter((p) => typeof p === 'string').slice(0, MAX_RECENT);
    if (saved.window && typeof saved.window === 'object') data.window = saved.window;
  } catch {
    /* 第一次執行或檔案壞掉：用預設值 */
  }

  function save() {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, file);
    } catch {
      /* 存不了設定不影響閱讀 */
    }
  }

  return {
    get: () => ({ ...data, recent: [...data.recent] }),
    update(partial) {
      Object.assign(data, sanitize(partial));
      save();
      return this.get();
    },
    addRecent(filePath) {
      const key = filePath.toLowerCase();
      data.recent = [filePath, ...data.recent.filter((p) => p.toLowerCase() !== key)].slice(0, MAX_RECENT);
      save();
    },
    clearRecent() {
      data.recent = [];
      save();
    },
    setWindow(bounds) {
      data.window = bounds;
      save();
    },
  };
}

module.exports = { createSettings, sanitize, THEMES, GRID_SIZES };
