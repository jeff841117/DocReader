'use strict';

(() => {
  const api = window.docreader;
  const $ = (sel) => document.querySelector(sel);

  const els = {
    btnOpen: $('#btn-open'),
    btnToc: $('#btn-toc'),
    docBadge: $('#doc-badge'),
    docName: $('#doc-name'),
    btnSpacing: $('#btn-spacing'),
    btnFontDec: $('#btn-font-dec'),
    btnFontInc: $('#btn-font-inc'),
    fontLabel: $('#font-label'),
    themeSelect: $('#theme-select'),
    btnExport: $('#btn-export'),
    btnPrint: $('#btn-print'),
    toc: $('#toc'),
    tocList: $('#toc-list'),
    tocEmpty: $('#toc-empty'),
    welcome: $('#welcome'),
    welcomeOpen: $('#welcome-open'),
    recentWrap: $('#recent-wrap'),
    recentList: $('#recent-list'),
    mdScroll: $('#md-scroll'),
    mdBody: $('#md-body'),
    frameHost: $('#frame-host'),
    dropOverlay: $('#drop-overlay'),
    toast: $('#toast'),
    docMeta: $('#doc-meta'),
    imageStage: $('#image-stage'),
    imageEl: $('#image-el'),
    imagePos: $('#image-pos'),
    btnPrev: $('#btn-prev'),
    btnNext: $('#btn-next'),
    btnZoomOut: $('#btn-zoom-out'),
    btnZoomIn: $('#btn-zoom-in'),
    zoomLabel: $('#zoom-label'),
    btnFit: $('#btn-fit'),
    btnFolder: $('#btn-folder'),
    welcomeFolder: $('#welcome-folder'),
    gridView: $('#grid-view'),
    gridScroll: $('#grid-scroll'),
    gridCanvas: $('#grid-canvas'),
    gridEmpty: $('#grid-empty'),
    gridInfo: $('#grid-info'),
    gridCols: $('#grid-cols'),
    gridColsLabel: $('#grid-cols-label'),
    gridSize: $('#grid-size'),
  };

  const FONT_STEPS = [12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 26, 28, 32];
  const TYPE_LABEL = { md: 'MD', pdf: 'PDF', html: 'HTML' };
  // 文件類型 → 畫面模式（決定工具列顯示哪些工具）與檢視區
  const MODE_OF = { md: 'md', pdf: 'frame', html: 'frame', image: 'image', folder: 'folder' };
  const VIEW_OF = {
    md: els.mdScroll,
    pdf: els.frameHost,
    html: els.frameHost,
    image: els.imageStage,
    folder: els.gridView,
  };

  const state = {
    settings: { theme: 'system', fontSize: 16, toc: true, cjkSpacing: true, gridColumns: 4, gridSize: 'm' },
    doc: null,
    fromFolder: null, // 從瀑布流點開圖片時記下資料夾，Esc 可以回去
    headings: [],
    tocLinks: new Map(),
    activeId: null,
  };

  // ---------- 主題與設定 ----------

  const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
  const narrowMq = window.matchMedia('(max-width: 900px)');

  function resolvedTheme() {
    const t = state.settings.theme;
    if (t === 'system') return darkMq.matches ? 'dark' : 'light';
    return t;
  }

  function applySettings(s) {
    state.settings = s;
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme();
    root.style.setProperty('--md-font-size', `${s.fontSize}px`);
    els.fontLabel.textContent = `${Math.round((s.fontSize / 16) * 100)}%`;
    els.themeSelect.value = s.theme;
    els.btnSpacing.setAttribute('aria-pressed', String(s.cjkSpacing));
    document.body.classList.toggle('toc-on', s.toc);
    syncTocButton();
    // 瀑布流的欄數與大小
    els.gridCols.value = String(gridColumns());
    els.gridColsLabel.textContent = `欄數：${gridColumns()}`;
    els.gridSize.value = s.gridSize || 'm';
    if (document.body.dataset.mode === 'folder') layoutGrid();
  }

  function syncTocButton() {
    const shown = narrowMq.matches ? document.body.classList.contains('toc-narrow-open') : state.settings.toc;
    els.btnToc.setAttribute('aria-pressed', String(shown));
  }

  darkMq.addEventListener('change', () => applySettings(state.settings));
  narrowMq.addEventListener('change', () => {
    document.body.classList.remove('toc-narrow-open');
    syncTocButton();
  });

  function setFont(size) {
    api.setSettings({ fontSize: size });
  }

  function stepFont(dir) {
    const cur = state.settings.fontSize;
    if (dir === 0) return setFont(16);
    const next =
      dir > 0
        ? FONT_STEPS.find((s) => s > cur) || FONT_STEPS[FONT_STEPS.length - 1]
        : [...FONT_STEPS].reverse().find((s) => s < cur) || FONT_STEPS[0];
    setFont(next);
  }

  // ---------- 清理 Markdown 產生的 HTML ----------

  let currentBase = null;
  const URI_RE = /^(?:(?:https?|mailto|tel|file):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

  function resolveUrl(value, base) {
    const v = String(value).trim();
    if (!v || v.startsWith('#')) return v;
    if (/^[a-zA-Z]:[\\/]/.test(v)) return 'file:///' + encodeURI(v.replace(/\\/g, '/'));
    if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return v;
    if (v.startsWith('//')) return 'https:' + v;
    try {
      return new URL(v, base).href;
    } catch {
      return v;
    }
  }

  DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
    // 標題的錨點要保留（DOMPurify 預設會拿掉 "title"、"images" 這類 id）
    if (data.attrName === 'id' && /^H[1-6]$/.test(node.nodeName)) {
      data.forceKeepAttr = true;
      return;
    }
    if (currentBase && (data.attrName === 'src' || data.attrName === 'href' || data.attrName === 'poster')) {
      data.attrValue = resolveUrl(data.attrValue, currentBase);
    }
  });
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.nodeName === 'A') node.removeAttribute('target');
  });

  function sanitize(html, baseHref) {
    currentBase = baseHref;
    try {
      return DOMPurify.sanitize(html, {
        RETURN_DOM_FRAGMENT: true,
        FORBID_TAGS: ['style', 'form'],
        ALLOWED_URI_REGEXP: URI_RE,
      });
    } finally {
      currentBase = null;
    }
  }

  // ---------- 顯示文件 ----------

  function showDocument(doc) {
    const sameDoc = !!state.doc && state.doc.path === doc.path;
    state.doc = doc;
    els.docName.textContent = doc.name;
    els.docName.title = doc.path;
    els.docBadge.hidden = false;
    const ext = (doc.name.split('.').pop() || '').toUpperCase();
    els.docBadge.textContent = doc.type === 'folder' ? '資料夾' : TYPE_LABEL[doc.type] || ext;
    els.docBadge.dataset.type = doc.type;
    els.docMeta.hidden = true;
    document.body.dataset.mode = MODE_OF[doc.type] || 'frame';
    document.body.classList.remove('toc-narrow-open');
    showOnly(VIEW_OF[doc.type] || els.frameHost);
    if (doc.type === 'md') showMarkdown(doc, doc.reload && sameDoc);
    else if (doc.type === 'image') showImage(doc, doc.reload && sameDoc);
    else if (doc.type === 'folder') showFolder(doc, doc.reload && sameDoc);
    else showFrame(doc);
    syncTocButton();
  }

  /** 只顯示一個檢視區；其他的清空，避免背景還留著 PDF、HTML、大圖或整個資料夾的縮圖。 */
  function showOnly(view) {
    for (const v of [els.welcome, els.mdScroll, els.frameHost, els.imageStage, els.gridView]) v.hidden = v !== view;
    if (view !== els.frameHost) els.frameHost.replaceChildren();
    if (view !== els.mdScroll) {
      els.mdBody.replaceChildren();
      buildToc([]);
    }
    if (view !== els.imageStage) els.imageEl.removeAttribute('src');
    if (view !== els.gridView) clearGrid();
  }

  function parentDir(p) {
    return String(p).replace(/[\\/][^\\/]*$/, '');
  }

  function showMarkdown(doc, keepScroll) {
    const scroller = els.mdScroll;
    const top = keepScroll ? scroller.scrollTop : 0;
    els.mdBody.replaceChildren(sanitize(doc.html, doc.baseHref));
    buildToc(doc.toc || []);
    if (doc.hash && !keepScroll) {
      scroller.scrollTop = 0;
      requestAnimationFrame(() => scrollToId(doc.hash, false));
    } else {
      scroller.scrollTop = top;
    }
    updateActiveHeading();
  }

  function showFrame(doc) {
    const frame = document.createElement('iframe');
    frame.title = doc.name;
    if (doc.type === 'html') {
      // 不給 allow-same-origin、allow-top-navigation：文件裡的腳本碰不到軟體本身
      frame.setAttribute(
        'sandbox',
        'allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads'
      );
    }
    frame.src = doc.url + (doc.hash ? `#${doc.hash}` : '');
    els.frameHost.replaceChildren(frame);
  }

  function showWelcome() {
    document.body.removeAttribute('data-mode');
    showOnly(els.welcome);
  }

  // ---------- 圖片 ----------

  const ZOOM_STEPS = [0.05, 0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16];
  // loaded：目前畫面上已載入完成的是哪個檔（路徑）
  const img = { fit: true, scale: 1, shown: 1, nw: 0, nh: 0, loaded: null };

  function showImage(doc, keepZoom) {
    img.loaded = null;
    if (!keepZoom) {
      img.fit = true;
      els.imageStage.scrollTop = 0;
      els.imageStage.scrollLeft = 0;
    }
    els.imagePos.textContent = doc.index >= 0 && doc.total ? `${doc.index + 1} / ${doc.total}` : '';
    els.btnPrev.disabled = els.btnNext.disabled = !(doc.total > 1);
    els.imageEl.alt = doc.name;
    els.imageEl.style.visibility = 'hidden'; // 讀到尺寸、算好大小之後才顯示，避免閃一下原尺寸
    els.imageEl.src = doc.url;
  }

  els.imageEl.addEventListener('load', () => {
    const stage = els.imageStage;
    const doc = state.doc || {};
    // 優先用主程式讀到的原始尺寸（TIFF 等經 Windows 解碼的圖，解碼出來的可能被限制在 8192 以內）；
    // 沒有固有尺寸的 SVG：以視窗大小為準
    const known = doc.width > 0 && doc.height > 0;
    img.nw = known ? doc.width : els.imageEl.naturalWidth || stage.clientWidth - 48;
    img.nh = known ? doc.height : els.imageEl.naturalHeight || stage.clientHeight - 48;
    els.docMeta.textContent = known || els.imageEl.naturalWidth ? `${img.nw} × ${img.nh}` : '';
    els.docMeta.hidden = !els.docMeta.textContent;
    applyZoom();
    els.imageEl.style.visibility = '';
    img.loaded = state.doc ? state.doc.path : null;
  });
  els.imageEl.addEventListener('error', () => {
    if (!els.imageEl.getAttribute('src') || !state.doc || state.doc.type !== 'image') return;
    els.imageEl.style.visibility = '';
    toast(`無法顯示這張圖片：${state.doc.name}`, 'error');
  });

  function fitScale() {
    const stage = els.imageStage;
    const w = stage.clientWidth - 48;
    const h = stage.clientHeight - 48;
    if (!img.nw || !img.nh || w <= 0 || h <= 0) return 1;
    return Math.min(1, w / img.nw, h / img.nh); // 小圖不放大
  }

  /** 套用縮放。anchor 是畫面上的一點（clientX/Y），縮放後那一點下面仍是同一個位置。 */
  function applyZoom(anchor) {
    if (!img.nw) return;
    const stage = els.imageStage;
    const el = els.imageEl;
    const scale = img.fit ? fitScale() : img.scale;
    let rx = 0.5;
    let ry = 0.5;
    if (!anchor) {
      const s = stage.getBoundingClientRect();
      anchor = { clientX: s.left + s.width / 2, clientY: s.top + s.height / 2 };
    }
    const before = el.getBoundingClientRect();
    if (before.width && before.height) {
      rx = (anchor.clientX - before.left) / before.width;
      ry = (anchor.clientY - before.top) / before.height;
    }
    el.style.width = `${Math.max(1, Math.round(img.nw * scale))}px`;
    el.style.height = `${Math.max(1, Math.round(img.nh * scale))}px`;
    el.classList.toggle('pixelated', scale >= 3);
    img.shown = scale;
    const after = el.getBoundingClientRect();
    if (before.width && before.height) {
      stage.scrollLeft += after.left + rx * after.width - anchor.clientX;
      stage.scrollTop += after.top + ry * after.height - anchor.clientY;
    }
    els.zoomLabel.textContent = `${Math.round(scale * 100)}%`;
    els.btnFit.setAttribute('aria-pressed', String(img.fit));
    stage.classList.toggle(
      'pannable',
      stage.scrollWidth > stage.clientWidth + 1 || stage.scrollHeight > stage.clientHeight + 1
    );
  }

  function zoomStep(dir, anchor) {
    const cur = img.shown;
    const next =
      dir > 0
        ? ZOOM_STEPS.find((s) => s > cur + 0.001) || ZOOM_STEPS[ZOOM_STEPS.length - 1]
        : [...ZOOM_STEPS].reverse().find((s) => s < cur - 0.001) || ZOOM_STEPS[0];
    img.fit = false;
    img.scale = next;
    applyZoom(anchor);
  }

  function zoomTo(scale, anchor) {
    img.fit = false;
    img.scale = scale;
    applyZoom(anchor);
  }

  function zoomFit() {
    img.fit = true;
    applyZoom();
  }

  // 放大後拖曳移動
  let pan = null;
  els.imageStage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !els.imageStage.classList.contains('pannable')) return;
    pan = { x: e.clientX, y: e.clientY, left: els.imageStage.scrollLeft, top: els.imageStage.scrollTop };
    els.imageStage.setPointerCapture(e.pointerId);
    els.imageStage.classList.add('panning');
  });
  els.imageStage.addEventListener('pointermove', (e) => {
    if (!pan) return;
    els.imageStage.scrollLeft = pan.left - (e.clientX - pan.x);
    els.imageStage.scrollTop = pan.top - (e.clientY - pan.y);
  });
  const endPan = () => {
    pan = null;
    els.imageStage.classList.remove('panning');
  };
  els.imageStage.addEventListener('pointerup', endPan);
  els.imageStage.addEventListener('pointercancel', endPan);

  // 雙擊：符合視窗 ⇄ 100%。聽外層：放大後拖曳用的 pointer capture 會讓事件落在外層，不在圖片上
  els.imageStage.addEventListener('dblclick', (e) => {
    if (img.fit && Math.abs(img.shown - 1) > 0.001) zoomTo(1, e);
    else zoomFit();
  });

  window.addEventListener('resize', () => {
    if (document.body.dataset.mode === 'image' && img.fit) applyZoom();
  });

  // ---------- 圖片資料夾：瀑布流 ----------
  // 固定欄寬、依原始比例決定高度、放進目前最短的欄；視窗大小改變時重新排版。

  const GRID_GAP = 8;
  const GRID_WIDTHS = { s: 160, m: 220, l: 320, xl: 480 }; // 小／中／大／超大的每欄寬度
  // Windows 解碼的縮圖（TIFF、HEIC）用固定幾種寬度，方便重複使用快取
  const THUMB_BUCKETS = [160, 240, 320, 480, 640, 960, 1280, 1920, 2560];
  const THUMB_RELOAD_DELAY_MS = 300; // 填滿視窗時，停止調整這麼久之後才換更大的縮圖

  const grid = { folder: null, items: [], tiles: [], colWidth: 220, reloadTimer: null, layoutQueued: false };

  function clearGrid() {
    clearTimeout(grid.reloadTimer);
    grid.items = [];
    grid.tiles = [];
    els.gridCanvas.replaceChildren();
  }

  function showFolder(doc, keepScroll) {
    const sc = els.gridScroll;
    const top = keepScroll ? sc.scrollTop : 0;
    const left = keepScroll ? sc.scrollLeft : 0;
    grid.folder = doc.path;
    grid.items = doc.items || [];
    els.docMeta.textContent = `${grid.items.length} 張圖片`;
    els.docMeta.hidden = false;
    els.gridInfo.textContent = doc.path;
    els.gridInfo.title = doc.path;
    els.gridEmpty.hidden = grid.items.length > 0;
    buildTiles();
    layoutGrid();
    updateThumbs();
    const focusIndex = doc.focus
      ? grid.items.findIndex((it) => it.name.toLowerCase() === String(doc.focus).toLowerCase())
      : -1;
    if (focusIndex >= 0) {
      const tile = grid.tiles[focusIndex];
      tile.classList.add('focus');
      tile.scrollIntoView({ block: 'center', inline: 'nearest' });
      tile.focus({ preventScroll: true });
    } else {
      sc.scrollTop = top;
      sc.scrollLeft = left;
    }
  }

  function buildTiles() {
    const frag = document.createDocumentFragment();
    grid.tiles = grid.items.map((it, i) => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'tile';
      tile.title = it.name;
      tile.dataset.index = String(i);
      const im = document.createElement('img');
      im.alt = it.name;
      im.loading = 'lazy';
      im.decoding = 'async';
      im.draggable = false;
      if (it.url) im.src = it.url; // 瀏覽器直接顯示的格式：用原圖，由瀏覽器依顯示大小解碼
      im.addEventListener('load', () => {
        // 沒讀到尺寸的圖：載入後用實際比例重新排版
        if (!(it.width > 0 && it.height > 0) && im.naturalWidth) {
          it.width = im.naturalWidth;
          it.height = im.naturalHeight;
          queueLayout();
        }
      });
      im.addEventListener('error', () => {
        if (im.getAttribute('src')) tile.classList.add('failed');
      });
      const name = document.createElement('span');
      name.className = 'tile-name';
      name.textContent = it.name;
      tile.append(im, name);
      frag.append(tile);
      return tile;
    });
    els.gridCanvas.replaceChildren(frag);
  }

  function gridColumns() {
    return Math.min(8, Math.max(1, Number(state.settings.gridColumns) || 4));
  }

  function layoutGrid() {
    if (document.body.dataset.mode !== 'folder') return;
    const sc = els.gridScroll;
    const cols = gridColumns();
    const fill = state.settings.gridSize === 'fill';
    sc.classList.toggle('fill', fill);
    // 填滿視窗：欄寬 =（可用寬度 − 左右邊距 − 欄間距 ×（欄數 − 1））÷ 欄數
    const w = fill
      ? Math.max(1, Math.floor((sc.clientWidth - 2 * GRID_GAP - GRID_GAP * (cols - 1)) / cols))
      : GRID_WIDTHS[state.settings.gridSize] || GRID_WIDTHS.m;
    const widthChanged = w !== grid.colWidth;
    grid.colWidth = w;
    const heights = new Array(cols).fill(GRID_GAP);
    grid.tiles.forEach((tile, i) => {
      const it = grid.items[i];
      const ratio = it.width > 0 && it.height > 0 ? it.height / it.width : 1; // 不知道比例時先當正方形
      let c = 0;
      for (let k = 1; k < cols; k++) if (heights[k] < heights[c]) c = k;
      const h = Math.max(1, Math.round(w * ratio));
      tile.style.left = `${GRID_GAP + c * (w + GRID_GAP)}px`;
      tile.style.top = `${heights[c]}px`;
      tile.style.width = `${w}px`;
      tile.style.height = `${h}px`;
      heights[c] += h + GRID_GAP;
    });
    // 總寬度超過視窗時可橫向捲動；不足時靠左排
    els.gridCanvas.style.width = fill ? '100%' : `${GRID_GAP + cols * (w + GRID_GAP)}px`;
    els.gridCanvas.style.height = `${Math.max(...heights)}px`;
    els.gridColsLabel.textContent = `欄數：${cols}`;
    if (widthChanged) {
      // 縮圖不夠大時：固定大小立即換；填滿視窗等停止調整後再換
      clearTimeout(grid.reloadTimer);
      grid.reloadTimer = setTimeout(updateThumbs, fill ? THUMB_RELOAD_DELAY_MS : 0);
    }
  }

  function queueLayout() {
    if (grid.layoutQueued) return;
    grid.layoutQueued = true;
    setTimeout(() => {
      grid.layoutQueued = false;
      layoutGrid();
    }, 30);
  }

  /** Windows 解碼的縮圖：解析度至少是欄寬的 2 倍；原圖比較小就用原圖大小；只換大不換小。 */
  function updateThumbs() {
    const need = grid.colWidth * 2;
    const bucket = THUMB_BUCKETS.find((b) => b >= need) || THUMB_BUCKETS[THUMB_BUCKETS.length - 1];
    grid.tiles.forEach((tile, i) => {
      const it = grid.items[i];
      if (!it.thumb) return;
      const want = it.width > 0 ? Math.min(bucket, it.width) : bucket;
      if (Number(tile.dataset.tw || 0) >= want) return;
      tile.dataset.tw = String(want);
      tile.classList.remove('failed');
      tile.querySelector('img').src = `${it.thumb}&w=${want}`;
    });
  }

  // 視窗或側欄大小改變時重新排版
  new ResizeObserver(() => queueLayout()).observe(els.gridScroll);

  els.gridCanvas.addEventListener('click', (e) => {
    const tile = e.target.closest('.tile');
    if (!tile) return;
    const it = grid.items[Number(tile.dataset.index)];
    if (!it) return;
    state.fromFolder = grid.folder;
    api.openPath(it.path, { recent: false });
  });

  // 欄數拖拉條：拖動時畫面立即跟著變，放開時才存檔（不用計時器：視窗在背景時計時器會被延後，關掉前可能來不及存）
  els.gridCols.addEventListener('input', () => {
    state.settings.gridColumns = Number(els.gridCols.value);
    layoutGrid();
  });
  els.gridCols.addEventListener('change', () => {
    state.settings.gridColumns = Number(els.gridCols.value);
    api.setSettings({ gridColumns: state.settings.gridColumns });
  });
  // 大小選單：一改就存
  els.gridSize.addEventListener('change', () => {
    state.settings.gridSize = els.gridSize.value;
    layoutGrid();
    api.setSettings({ gridSize: state.settings.gridSize });
  });

  // ---------- 目錄 ----------

  function findTarget(id) {
    if (!id) return null;
    const esc = CSS.escape(id);
    return (
      els.mdBody.querySelector(`[id="${esc}"]`) ||
      els.mdBody.querySelector(`a[name="${esc}"]`) ||
      els.mdBody.querySelector(`[id="${CSS.escape(id.trim().toLowerCase().replace(/\s+/g, '-'))}"]`)
    );
  }

  function buildToc(toc) {
    els.tocList.replaceChildren();
    state.tocLinks.clear();
    state.activeId = null;
    if (!toc.length) {
      els.tocEmpty.hidden = false;
      state.headings = [];
      return;
    }
    els.tocEmpty.hidden = true;
    const min = Math.min(...toc.map((h) => h.level));
    const frag = document.createDocumentFragment();
    for (const h of toc) {
      const depth = h.level - min;
      if (depth > 3) continue;
      const li = document.createElement('li');
      li.className = `lv${depth}`;
      const a = document.createElement('a');
      a.href = `#${h.id}`;
      a.dataset.id = h.id;
      a.textContent = h.text || '（無標題）';
      a.title = h.text || '';
      li.append(a);
      frag.append(li);
      state.tocLinks.set(h.id, a);
    }
    els.tocList.append(frag);
    state.headings = toc
      .filter((h) => state.tocLinks.has(h.id))
      .map((h) => findTarget(h.id))
      .filter(Boolean);
  }

  function scrollToId(id, smooth = true) {
    const el = findTarget(id);
    if (!el) return false;
    el.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
    return true;
  }

  function setActive(id) {
    if (state.activeId === id) return;
    const prev = state.tocLinks.get(state.activeId);
    if (prev) prev.classList.remove('active');
    state.activeId = id;
    const link = state.tocLinks.get(id);
    if (link) {
      link.classList.add('active');
      link.scrollIntoView({ block: 'nearest' });
    }
  }

  function updateActiveHeading() {
    const hs = state.headings;
    if (!hs.length) return;
    const sc = els.mdScroll;
    const line = sc.getBoundingClientRect().top + 96;
    let active = hs[0];
    for (const h of hs) {
      if (h.getBoundingClientRect().top <= line) active = h;
      else break;
    }
    if (sc.scrollTop > 0 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2) active = hs[hs.length - 1];
    setActive(active.id);
  }

  let scrollQueued = false;
  els.mdScroll.addEventListener('scroll', () => {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => {
      scrollQueued = false;
      updateActiveHeading();
    });
  });

  els.tocList.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-id]');
    if (!a) return;
    e.preventDefault();
    scrollToId(a.dataset.id);
    document.body.classList.remove('toc-narrow-open');
    syncTocButton();
  });

  // ---------- 文件內的點擊：連結、複製按鈕 ----------

  function handleDocClick(e) {
    const copy = e.target.closest('.code-copy');
    if (copy) {
      e.preventDefault();
      const code = copy.closest('.code-block') && copy.closest('.code-block').querySelector('code');
      if (!code) return;
      api.copyText(code.innerText).then(() => {
        copy.textContent = '已複製';
        copy.classList.add('done');
        setTimeout(() => {
          copy.textContent = '複製';
          copy.classList.remove('done');
        }, 1500);
      });
      return;
    }
    const a = e.target.closest('a[href]');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href');
    if (href.startsWith('#')) {
      scrollToId(decodeURIComponent(href.slice(1)));
      return;
    }
    api.openUrl(a.href);
  }

  els.mdBody.addEventListener('click', handleDocClick);
  els.mdBody.addEventListener('auxclick', (e) => {
    if (e.button === 1) handleDocClick(e);
  });

  // ---------- 匯出與列印 ----------

  async function doExport() {
    if (!state.doc || state.doc.type !== 'md') return;
    const res = await api.exportHtml({ theme: resolvedTheme(), fontSize: state.settings.fontSize });
    if (res && res.ok) toast(`已匯出：${res.path}`);
    else if (res && res.error) toast(res.error, 'error');
  }

  async function doPrint() {
    if (!state.doc || state.doc.type !== 'md') return;
    // 列印一律用淺色，深色主題印出來會整頁黑底
    document.documentElement.dataset.theme = 'light';
    try {
      await api.print();
    } finally {
      document.documentElement.dataset.theme = resolvedTheme();
    }
  }

  // ---------- 最近開啟 ----------

  function renderRecent(list) {
    els.recentList.replaceChildren();
    els.recentWrap.hidden = !list || !list.length;
    for (const p of list || []) {
      const parts = p.split(/[\\/]/);
      const name = parts.pop();
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'recent-item';
      b.title = p;
      const n = document.createElement('span');
      n.className = 'recent-name';
      n.textContent = name;
      const d = document.createElement('span');
      d.className = 'recent-dir';
      d.textContent = parts.join('\\');
      b.append(n, d);
      b.addEventListener('click', () => api.openPath(p));
      li.append(b);
      els.recentList.append(li);
    }
  }

  // ---------- 提示訊息 ----------

  let toastTimer = null;
  function toast(message, kind = 'info') {
    els.toast.textContent = message;
    els.toast.dataset.kind = kind;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), kind === 'error' ? 5500 : 3200);
  }

  // ---------- 拖放 ----------

  let dragDepth = 0;
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');

  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    els.dropOverlay.hidden = false;
  });
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) els.dropOverlay.hidden = true;
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    els.dropOverlay.hidden = true;
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;
    const p = api.pathForFile(file);
    if (p) api.openPath(p);
  });

  // ---------- 工具列 ----------

  els.btnOpen.addEventListener('click', () => api.openDialog());
  els.welcomeOpen.addEventListener('click', () => api.openDialog());
  els.welcomeFolder.addEventListener('click', () => api.openFolderDialog());
  els.btnFolder.addEventListener('click', () => api.openFolderOfCurrent());
  els.btnToc.addEventListener('click', () => {
    if (narrowMq.matches) {
      document.body.classList.toggle('toc-narrow-open');
      syncTocButton();
    } else {
      api.setSettings({ toc: !state.settings.toc });
    }
  });
  els.btnSpacing.addEventListener('click', () => api.setSettings({ cjkSpacing: !state.settings.cjkSpacing }));
  els.btnFontDec.addEventListener('click', () => stepFont(-1));
  els.btnFontInc.addEventListener('click', () => stepFont(1));
  els.fontLabel.addEventListener('click', () => stepFont(0));
  els.themeSelect.addEventListener('change', () => api.setSettings({ theme: els.themeSelect.value }));
  els.btnExport.addEventListener('click', doExport);
  els.btnPrint.addEventListener('click', doPrint);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('toc-narrow-open')) {
      document.body.classList.remove('toc-narrow-open');
      syncTocButton();
    }
    // 從瀑布流點開的圖片：Esc 回到瀑布流
    if (
      e.key === 'Escape' &&
      document.body.dataset.mode === 'image' &&
      state.fromFolder &&
      state.doc &&
      parentDir(state.doc.path).toLowerCase() === state.fromFolder.toLowerCase()
    ) {
      e.preventDefault();
      api.openFolderOfCurrent();
    }
    // 數字鍵盤的 + / -
    if (e.ctrlKey && !e.altKey && (e.code === 'NumpadAdd' || e.code === 'NumpadSubtract')) {
      e.preventDefault();
      zoomCommand(e.code === 'NumpadAdd' ? 'zoom-in' : 'zoom-out');
    }
    // 圖片：←／→（或 PageUp／PageDown）切換同資料夾的上一張／下一張
    if (document.body.dataset.mode === 'image' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const t = e.target;
      if (t && (t.tagName === 'SELECT' || t.tagName === 'INPUT')) return;
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        api.stepImage(-1);
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        api.stepImage(1);
      }
    }
  });

  // Ctrl＋滾輪：Markdown 調字級，圖片以游標位置縮放
  window.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return;
      const mode = document.body.dataset.mode;
      if (mode === 'image') {
        e.preventDefault();
        zoomStep(e.deltaY < 0 ? 1 : -1, e);
      } else if (mode === 'md') {
        e.preventDefault();
        stepFont(e.deltaY < 0 ? 1 : -1);
      }
    },
    { passive: false }
  );

  /** 選單的放大／縮小／重設：依目前的文件決定是調字級還是縮放圖片。 */
  function zoomCommand(cmd) {
    const mode = document.body.dataset.mode;
    if (mode === 'image') {
      if (cmd === 'zoom-in') zoomStep(1);
      else if (cmd === 'zoom-out') zoomStep(-1);
      else zoomFit();
    } else if (mode === 'md') {
      stepFont(cmd === 'zoom-in' ? 1 : cmd === 'zoom-out' ? -1 : 0);
    }
  }

  els.btnPrev.addEventListener('click', () => api.stepImage(-1));
  els.btnNext.addEventListener('click', () => api.stepImage(1));
  els.btnZoomIn.addEventListener('click', () => zoomStep(1));
  els.btnZoomOut.addEventListener('click', () => zoomStep(-1));
  els.zoomLabel.addEventListener('click', () => zoomTo(1));
  els.btnFit.addEventListener('click', zoomFit);

  // ---------- 與主程序連線 ----------

  // 設定讀到之前先把文件留著：避免先用預設值排一次版（例如瀑布流先排 4 欄再跳成存好的欄數）
  let settingsReady = false;
  const pendingDocs = [];
  api.onDocument((doc) => {
    if (settingsReady) showDocument(doc);
    else pendingDocs.push(doc);
  });
  api.onSettings(applySettings);
  api.onRecent(renderRecent);
  api.onToast(({ kind, message }) => toast(message, kind));
  api.onCommand((cmd) => {
    if (cmd === 'export') doExport();
    else if (cmd === 'print') doPrint();
    else if (cmd === 'zoom-in' || cmd === 'zoom-out' || cmd === 'zoom-reset') zoomCommand(cmd);
  });

  showWelcome();
  api.getState().then(({ settings, recent }) => {
    applySettings(settings);
    renderRecent(recent);
    settingsReady = true;
    for (const doc of pendingDocs.splice(0)) showDocument(doc);
  });

  // 給自動化測試看的狀態（不含任何能力）
  window.__docreaderState = () => ({
    mode: document.body.dataset.mode || 'welcome',
    doc: state.doc ? { type: state.doc.type, path: state.doc.path, name: state.doc.name } : null,
    activeId: state.activeId,
    theme: document.documentElement.dataset.theme,
    image: { fit: img.fit, shown: img.shown, nw: img.nw, nh: img.nh, loaded: img.loaded },
    grid: { count: grid.items.length, colWidth: grid.colWidth, columns: gridColumns(), size: state.settings.gridSize },
  });
})();
