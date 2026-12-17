'use strict';

const MarkdownIt = require('markdown-it');
const footnote = require('markdown-it-footnote');
const taskLists = require('markdown-it-task-lists');
const hljs = require('highlight.js');

// 中日韓文字（含韓文字母，不含全形標點）
const CJK =
  '⺀-⻿⼀-⿟぀-ゟ゠-ヺー-ヿ' +
  '㄀-ㄯ㈀-㋿㐀-䶿一-鿿豈-﫿ᄀ-ᇿ㄰-㆏가-힯';
// 中日韓文字＋全形標點（判斷換行要不要變成空白用）
const CJK_WIDE = `${CJK}　-〿＀-￯`;
const LATIN = 'A-Za-z0-9';

const RE_CJK_THEN_LATIN = new RegExp(`([${CJK}])([${LATIN}])`, 'g');
const RE_LATIN_THEN_CJK = new RegExp(`([${LATIN}%])([${CJK}])`, 'g');
const RE_IS_CJK = new RegExp(`[${CJK}]`);
const RE_IS_LATIN = new RegExp(`[${LATIN}%]`);
const RE_IS_CJK_WIDE = new RegExp(`[${CJK_WIDE}]`);

/** 在中日韓文字與英數字之間加一個空格。 */
function spaceCjk(text) {
  return text.replace(RE_CJK_THEN_LATIN, '$1 $2').replace(RE_LATIN_THEN_CJK, '$1 $2');
}

function kindOf(ch) {
  if (!ch) return null;
  if (RE_IS_CJK.test(ch)) return 'cjk';
  if (RE_IS_LATIN.test(ch)) return 'latin';
  return 'other';
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 標題錨點：保留各國文字與數字，空白換成連字號。 */
function slugify(text) {
  return String(text)
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** 拿掉開頭的 YAML front matter，回傳 { body, title }。 */
function stripFrontMatter(src) {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return { body: src, title: null };
  const t = /^title:[ \t]*(.+?)[ \t]*$/m.exec(m[1]);
  const title = t ? t[1].replace(/^(['"])(.*)\1$/, '$2').trim() || null : null;
  return { body: src.slice(m[0].length), title };
}

function inlineText(token) {
  if (!token || !token.children) return token ? token.content || '' : '';
  let out = '';
  for (const c of token.children) {
    if (c.type === 'text' || c.type === 'code_inline') out += c.content;
    else if (c.type === 'softbreak' || c.type === 'hardbreak') out += ' ';
  }
  return out.trim();
}

/**
 * 在一段行內 token 裡處理：
 * 1. 中英文自動空格（含跨 token 的邊界，例如「中文**English**」）
 * 2. 兩個中文字之間的換行不顯示成空白
 */
function processInline(children, cjkSpacing, Token) {
  // 換行兩側都是中文時，換行不輸出空白
  for (let i = 0; i < children.length; i++) {
    const t = children[i];
    if (t.type !== 'softbreak') continue;
    const before = lastVisibleChar(children, i - 1, -1);
    const after = lastVisibleChar(children, i + 1, 1);
    if (before && after && RE_IS_CJK_WIDE.test(before) && RE_IS_CJK_WIDE.test(after)) {
      t.meta = Object.assign({}, t.meta, { cjkJoin: true });
    }
  }

  if (!cjkSpacing) return;

  for (const t of children) {
    if (t.type === 'text') t.content = spaceCjk(t.content);
  }

  // 跨 token 邊界：空格插在格式標籤外側（關閉標籤之後、開啟標籤之前）
  const inserts = [];
  let prev = null; // { index, ch }
  for (let i = 0; i < children.length; i++) {
    const t = children[i];
    if (t.type === 'text' || t.type === 'code_inline') {
      if (!t.content) continue;
      if (prev) {
        const a = kindOf(prev.ch);
        const b = kindOf(t.content[0]);
        if ((a === 'cjk' && b === 'latin') || (a === 'latin' && b === 'cjk')) {
          let at = prev.index + 1;
          while (at < i && children[at].nesting === -1) at++;
          inserts.push(at);
        }
      }
      prev = { index: i, ch: t.content[t.content.length - 1] };
    } else if (t.type === 'softbreak' || t.type === 'hardbreak' || t.type === 'image' || t.type === 'html_inline') {
      prev = null;
    }
    // 其他（strong_open、link_close…）是透明的，不重設
  }
  for (let k = inserts.length - 1; k >= 0; k--) {
    const space = new Token('text', '', 0);
    space.content = ' ';
    children.splice(inserts[k], 0, space);
  }
}

function lastVisibleChar(children, start, step) {
  for (let i = start; i >= 0 && i < children.length; i += step) {
    const c = children[i];
    if (c.type === 'text' || c.type === 'code_inline') {
      if (!c.content) continue;
      return step < 0 ? c.content[c.content.length - 1] : c.content[0];
    }
    if (c.type === 'softbreak' || c.type === 'hardbreak' || c.type === 'image') return null;
  }
  return null;
}

const LANG_NAMES = {
  js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript',
  py: 'Python', python: 'Python', sh: 'Shell', bash: 'Bash', shell: 'Shell', ps1: 'PowerShell',
  powershell: 'PowerShell', json: 'JSON', html: 'HTML', xml: 'XML', css: 'CSS', md: 'Markdown',
  markdown: 'Markdown', yaml: 'YAML', yml: 'YAML', sql: 'SQL', c: 'C', cpp: 'C++', cs: 'C#',
  csharp: 'C#', java: 'Java', go: 'Go', rust: 'Rust', rs: 'Rust', php: 'PHP', rb: 'Ruby',
  ruby: 'Ruby', kotlin: 'Kotlin', swift: 'Swift', diff: 'Diff', dockerfile: 'Dockerfile',
};

function highlightCode(code, lang) {
  if (lang && hljs.getLanguage(lang)) {
    try {
      return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    } catch {
      /* 上色失敗就用純文字 */
    }
  }
  return escapeHtml(code);
}

function createRenderer(options) {
  const md = new MarkdownIt({ html: true, linkify: true, typographer: false, breaks: false });
  md.use(footnote);
  md.use(taskLists, { enabled: false, label: true });

  md.core.ruler.push('docreader_typography', (state) => {
    for (const t of state.tokens) {
      if (t.type === 'inline' && t.children) processInline(t.children, options.cjkSpacing, state.Token);
    }
  });

  md.core.ruler.push('docreader_headings', (state) => {
    const used = new Map();
    const toc = [];
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type !== 'heading_open') continue;
      const inline = tokens[i + 1];
      const raw = inline ? inline.content : '';
      const base = slugify(raw) || 'section';
      const n = used.get(base) || 0;
      used.set(base, n + 1);
      const id = n === 0 ? base : `${base}-${n}`;
      t.attrSet('id', id);
      toc.push({ level: Number(t.tag.slice(1)), text: inlineText(inline), id });
    }
    state.env.toc = toc;
  });

  const defaultSoftbreak = md.renderer.rules.softbreak;
  md.renderer.rules.softbreak = (tokens, idx, opts, env, self) => {
    if (tokens[idx].meta && tokens[idx].meta.cjkJoin) return '';
    return defaultSoftbreak ? defaultSoftbreak(tokens, idx, opts, env, self) : '\n';
  };

  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx];
    const info = token.info ? md.utils.unescapeAll(token.info).trim() : '';
    const lang = (info.split(/\s+/)[0] || '').toLowerCase();
    const label = lang ? LANG_NAMES[lang] || lang : '';
    const langClass = lang ? ` language-${escapeHtml(lang)}` : '';
    return (
      `<div class="code-block">` +
      `<div class="code-head"><span class="code-lang">${escapeHtml(label)}</span>` +
      `<button type="button" class="code-copy">複製</button></div>` +
      `<pre><code class="hljs${langClass}">${highlightCode(token.content, lang)}</code></pre>` +
      `</div>\n`
    );
  };

  md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n';
  md.renderer.rules.table_close = () => '</table></div>\n';

  return md;
}

const renderers = new Map();
function getRenderer(cjkSpacing) {
  const key = cjkSpacing ? 'spaced' : 'plain';
  if (!renderers.has(key)) renderers.set(key, createRenderer({ cjkSpacing }));
  return renderers.get(key);
}

/**
 * Markdown → { html, toc, title }
 * toc: [{ level, text, id }]
 */
function renderMarkdown(src, { cjkSpacing = true } = {}) {
  const { body, title: fmTitle } = stripFrontMatter(String(src).replace(/\r\n?/g, '\n'));
  const env = {};
  const html = getRenderer(cjkSpacing).render(body, env);
  const toc = env.toc || [];
  const h1 = toc.find((h) => h.level === 1);
  return { html, toc, title: fmTitle || (h1 ? h1.text : null) };
}

module.exports = { renderMarkdown, spaceCjk, slugify, stripFrontMatter, escapeHtml };
