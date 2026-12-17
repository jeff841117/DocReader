'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { buildStandaloneHtml, embedImages } = require('../../src/main/exporter');
const { renderMarkdown } = require('../../src/main/markdown');

const fixtures = path.join(__dirname, '..', 'fixtures');
const css = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'markdown.css'), 'utf8');

test('AC-030 本機圖片（含中文檔名）會內嵌成 data URI，網址圖片不動', () => {
  const { html } = renderMarkdown('![a](img/示意圖.png)\n\n![b](https://example.com/x.png)\n\n<img src="img/示意圖.png">');
  const out = embedImages(html, fixtures);
  const embedded = out.match(/src="data:image\/png;base64,/g) || [];
  assert.equal(embedded.length, 2);
  assert.match(out, /src="https:\/\/example\.com\/x\.png"/);
});

test('AC-030 找不到的圖片保留原本的路徑', () => {
  const out = embedImages('<img src="img/none.png">', fixtures);
  assert.equal(out, '<img src="img/none.png">');
});

test('AC-030 匯出的 HTML 自成一體：帶排版樣式、主題、字級', () => {
  const md = fs.readFileSync(path.join(fixtures, 'sample.md'), 'utf8');
  const { html, title } = renderMarkdown(md);
  const out = buildStandaloneHtml({ html, title, theme: 'dark', fontSize: 18, css, baseDir: fixtures });
  assert.match(out, /^<!DOCTYPE html>/);
  assert.match(out, /<html lang="zh-Hant" data-theme="dark">/);
  assert.match(out, /<title>DocReader 範例文件<\/title>/);
  assert.match(out, /--md-font-size: 18px;/);
  assert.match(out, /\.markdown-body h1/);
  assert.match(out, /<article class="markdown-body">/);
  assert.match(out, /data:image\/png;base64,/);
  assert.doesNotMatch(out, /<link /);
});

test('匯出時不合法的主題與字級會改用預設值', () => {
  const out = buildStandaloneHtml({ html: '<p>x</p>', title: '<t>', theme: 'evil"', fontSize: NaN, css: '', baseDir: fixtures });
  assert.match(out, /data-theme="light"/);
  assert.match(out, /--md-font-size: 16px;/);
  assert.match(out, /<title>&lt;t&gt;<\/title>/);
});
