'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { renderMarkdown, spaceCjk, slugify, stripFrontMatter } = require('../../src/main/markdown');

test('AC-010 GFM 常用語法都會轉成對應的 HTML', () => {
  const src = [
    '# 標題',
    '',
    '**粗** *斜* ~~刪~~ `碼`',
    '',
    '- 項目',
    '1. 步驟',
    '',
    '- [x] 完成',
    '- [ ] 未完成',
    '',
    '| a | b |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '> 引用',
    '',
    '---',
    '',
    '網址 https://example.com',
    '',
    '註腳[^1]',
    '',
    '[^1]: 內容',
  ].join('\n');
  const { html } = renderMarkdown(src, { cjkSpacing: false });
  assert.match(html, /<strong>粗<\/strong>/);
  assert.match(html, /<em>斜<\/em>/);
  assert.match(html, /<s>刪<\/s>/);
  assert.match(html, /<code>碼<\/code>/);
  assert.match(html, /<ul>[\s\S]*<li>項目<\/li>/);
  assert.match(html, /<ol>[\s\S]*<li>步驟<\/li>/);
  assert.match(html, /<input class="task-list-item-checkbox" checked="" disabled="" type="checkbox">/);
  assert.match(html, /<div class="table-wrap"><table>[\s\S]*<th>a<\/th>[\s\S]*<td>2<\/td>[\s\S]*<\/table><\/div>/);
  assert.match(html, /<blockquote>/);
  assert.match(html, /<hr>/);
  assert.match(html, /<a href="https:\/\/example\.com">https:\/\/example\.com<\/a>/);
  assert.match(html, /<section class="footnotes">/);
});

test('AC-011 程式碼區塊依語言上色，並有語言標籤與複製按鈕', () => {
  const { html } = renderMarkdown('```js\nconst x = 1; // hi\n```\n');
  assert.match(html, /<span class="code-lang">JavaScript<\/span>/);
  assert.match(html, /<button type="button" class="code-copy">複製<\/button>/);
  assert.match(html, /<code class="hljs language-js">/);
  assert.match(html, /<span class="hljs-keyword">const<\/span>/);
  assert.match(html, /<span class="hljs-comment">\/\/ hi<\/span>/);
});

test('AC-011 不認得的語言照原文顯示並跳脫 HTML', () => {
  const { html } = renderMarkdown('```nosuchlang\n<b>x</b>\n```\n');
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
});

test('AC-012 front matter 不出現在內文，title 會被取出', () => {
  const { html, title } = renderMarkdown('---\ntitle: "我的文件"\ntags: [a]\n---\n\n內文\n');
  assert.equal(title, '我的文件');
  assert.doesNotMatch(html, /tags/);
  assert.match(html, /<p>內文<\/p>/);
});

test('AC-012 沒有 front matter 時用第一個 h1 當標題', () => {
  assert.equal(renderMarkdown('前言\n\n# 第一章\n\n# 第二章').title, '第一章');
  assert.equal(stripFrontMatter('沒有 front matter').title, null);
});

test('AC-014 依標題產生目錄，錨點支援中文且不重複', () => {
  const { html, toc } = renderMarkdown('# 介紹\n## 安裝 Setup\n### 小節\n### 小節\n## C++ & Go!');
  assert.deepEqual(
    toc.map((h) => [h.level, h.id]),
    [
      [1, '介紹'],
      [2, '安裝-setup'],
      [3, '小節'],
      [3, '小節-1'],
      [2, 'c-go'],
    ]
  );
  assert.match(html, /<h2 id="安裝-setup">/);
  assert.match(html, /<h3 id="小節-1">/);
  assert.equal(slugify('  Hello,   World!  '), 'hello-world');
});

test('AC-015 中英文之間自動加空格', () => {
  assert.equal(spaceCjk('我用Electron寫了100%的程式'), '我用 Electron 寫了 100% 的程式');
  assert.equal(spaceCjk('日本語とEnglish、한국어A'), '日本語と English、한국어 A');
  assert.equal(spaceCjk('全形標點，English。'), '全形標點，English。');
  // 空格要在格式標籤外側；兩邊都是中文（混排、連結）時不加
  const { html } = renderMarkdown('中文**English**和`code`混排[連結](https://x.com)結束，看[Docs](https://x.com)說明');
  assert.match(
    html,
    /<p>中文 <strong>English<\/strong> 和 <code>code<\/code> 混排<a href="https:\/\/x.com">連結<\/a>結束，看 <a href="https:\/\/x.com">Docs<\/a> 說明<\/p>/
  );
});

test('AC-015 程式碼內容不會被加空格，且可以關閉', () => {
  const on = renderMarkdown('`中a中`\n\n```\n中a中\n```\n').html;
  assert.match(on, /<code>中a中<\/code>/);
  assert.match(on, />中a中\n<\/code>/);
  const off = renderMarkdown('中文English', { cjkSpacing: false }).html;
  assert.match(off, /<p>中文English<\/p>/);
});

test('AC-013 兩個中文字之間的換行不會變成多餘的空白', () => {
  const { html } = renderMarkdown('第一行中文\n第二行中文\nEnglish line\nnext');
  assert.match(html, /<p>第一行中文第二行中文\nEnglish line\nnext<\/p>/);
});

test('Windows 換行與 BOM 不影響結果', () => {
  const { html, toc } = renderMarkdown('# 標題\r\n\r\n內文\r\n');
  assert.equal(toc[0].id, '標題');
  assert.match(html, /<p>內文<\/p>/);
});
