'use strict';

const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const { escapeHtml } = require('./markdown');

const MAX_EMBED_BYTES = 20 * 1024 * 1024;

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
};

const THEMES = new Set(['light', 'dark', 'sepia']);

function decodeEntities(s) {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** 把圖片的 src 轉成本機檔案路徑；不是本機檔案就回傳 null。 */
function localImagePath(src, baseDir) {
  const raw = decodeEntities(src.trim());
  if (!raw || raw.startsWith('data:') || raw.startsWith('//')) return null;
  try {
    if (/^file:/i.test(raw)) return fileURLToPath(raw);
    if (/^[a-zA-Z]:[\\/]/.test(raw)) return safeDecode(raw);
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return null; // http:、https: 等網址
    const clean = raw.replace(/[?#].*$/, '');
    return path.resolve(baseDir, safeDecode(clean));
  } catch {
    return null;
  }
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** 把 HTML 裡的本機圖片換成 data URI，讓匯出的檔案自成一體。 */
function embedImages(html, baseDir) {
  return html.replace(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])([^"']*)\2/gi, (whole, prefix, quote, src) => {
    const file = localImagePath(src, baseDir);
    if (!file) return whole;
    const mime = MIME[path.extname(file).toLowerCase()];
    if (!mime) return whole;
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > MAX_EMBED_BYTES) return whole;
      const data = fs.readFileSync(file).toString('base64');
      return `${prefix}${quote}data:${mime};base64,${data}${quote}`;
    } catch {
      return whole;
    }
  });
}

const EXPORT_CSS = `
html { background: var(--md-bg); }
body { margin: 0; background: var(--md-bg); color: var(--md-fg); }
.page { max-width: 46em; margin: 0 auto; padding: 56px 32px 96px; font-size: var(--md-font-size); }
@media (max-width: 640px) { .page { padding: 28px 18px 64px; } }
@media print {
  html, body { background: #fff; }
  .page { max-width: none; padding: 0; }
  .markdown-body .code-copy { display: none; }
  .markdown-body pre { white-space: pre-wrap; }
  .markdown-body h1, .markdown-body h2, .markdown-body h3 { break-after: avoid; }
  .markdown-body .code-block, .markdown-body table, .markdown-body img { break-inside: avoid; }
}
`;

const COPY_SCRIPT = `document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.code-copy');if(!b)return;var c=b.closest('.code-block').querySelector('code');if(navigator.clipboard){navigator.clipboard.writeText(c.innerText).then(function(){b.textContent='已複製';setTimeout(function(){b.textContent='複製'},1500)})}});`;

/**
 * 產生單一、自成一體的 HTML 檔內容。
 * @param {{ html: string, title: string, theme: string, fontSize: number, css: string, baseDir: string }} o
 */
function buildStandaloneHtml(o) {
  const theme = THEMES.has(o.theme) ? o.theme : 'light';
  const fontSize = Number.isFinite(o.fontSize) ? Math.min(32, Math.max(10, o.fontSize)) : 16;
  const body = embedImages(o.html, o.baseDir);
  return `<!DOCTYPE html>
<html lang="zh-Hant" data-theme="${theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="DocReader">
<title>${escapeHtml(o.title || '文件')}</title>
<style>
${o.css}
:root { --md-font-size: ${fontSize}px; }
${EXPORT_CSS}
</style>
</head>
<body>
<main class="page"><article class="markdown-body">
${body}
</article></main>
<script>${COPY_SCRIPT}</script>
</body>
</html>
`;
}

module.exports = { buildStandaloneHtml, embedImages, localImagePath };
