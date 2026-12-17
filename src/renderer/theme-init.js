'use strict';
// 在畫面出現前先套用主題與字級，避免閃一下白底
(function () {
  var q = new URLSearchParams(location.search);
  var theme = q.get('theme') || 'system';
  if (theme === 'system') theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  var font = Number(q.get('font'));
  if (font >= 10 && font <= 32) document.documentElement.style.setProperty('--md-font-size', font + 'px');
})();
