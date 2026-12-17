# 第三方套件授權

DocReader 本身以 [MIT 授權](LICENSE) 釋出。打包後的程式包含下列第三方套件，各自依原授權條款使用；完整授權文字在各套件的原始碼庫，或打包後 `node_modules` 內各套件資料夾的 LICENSE 檔。

## 執行時使用的套件

| 套件 | 版本 | 授權 | 來源 |
|---|---|---|---|
| Electron（含 Chromium、Node.js） | 45.8.1 | MIT（Chromium 與其元件的授權見打包後的 `LICENSES.chromium.html`） | https://github.com/electron/electron |
| markdown-it | 15.1.0 | MIT | https://github.com/markdown-it/markdown-it |
| markdown-it-footnote | 4.1.0 | MIT | https://github.com/markdown-it/markdown-it-footnote |
| markdown-it-task-lists | 2.1.1 | ISC | https://github.com/revin/markdown-it-task-lists |
| linkify-it | 6.1.2 | MIT | https://github.com/markdown-it/linkify-it |
| mdurl | 2.1.0 | MIT | https://github.com/markdown-it/mdurl |
| uc.micro | 3.0.0 | MIT | https://github.com/markdown-it/uc.micro |
| punycode.js | 2.3.1 | MIT | https://github.com/mathiasbynens/punycode.js |
| entities | 8.1.0 | BSD-2-Clause | https://github.com/fb55/entities |
| argparse | 2.0.1 | Python-2.0 | https://github.com/nodeca/argparse |
| highlight.js | 11.13.0 | BSD-3-Clause | https://github.com/highlightjs/highlight.js |
| DOMPurify | 3.5.1 | MPL-2.0 或 Apache-2.0（雙授權，DocReader 採 Apache-2.0） | https://github.com/cure53/DOMPurify |
| image-size | 2.4.0 | MIT | https://codeberg.org/image-size/image-size |

## 只在開發與打包時使用（不包含在程式裡）

| 套件 | 授權 |
|---|---|
| electron-builder | MIT |
| Playwright | Apache-2.0 |

## 其他

- 程式圖示由 `build/make-icon.js` 產生，屬於本專案。
- 圖片資料夾的瀑布流瀏覽參考作者自己的 image_viewer（Python／PySide6）的操作方式，以 JavaScript 重新實作，未包含其程式碼或 Qt／Pillow 元件。
