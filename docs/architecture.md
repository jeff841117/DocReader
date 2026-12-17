# 技術選型與架構

## 技術選型

| 決定 | 選擇 | 理由 |
|---|---|---|
| 桌面框架 | Electron | 內建 Chromium：HTML 原生顯示、PDF 用 Chromium 內建檢視器（縮放、翻頁、列印都有）。這台電腦沒有 Rust，Tauri 不考慮。 |
| Markdown 引擎 | markdown-it + footnote + task-lists 外掛 | CommonMark／GFM 相容、外掛生態成熟、能在 token 層做自動排版。 |
| 程式碼上色 | highlight.js | 語言多、純 JS，在主程序轉換時一起處理。 |
| 安全清理 | DOMPurify（畫面端） | 去掉 Markdown 內的腳本與事件屬性。 |
| 測試 | `node --test`（轉換邏輯）＋ Playwright `_electron`（實際操作視窗） | 不需要額外測試框架。 |
| 打包 | electron-builder（NSIS 安裝檔關聯 `.md`、portable 單一 exe、zip） | 安裝版可從檔案總管雙擊開啟 Markdown；另有兩種免安裝版。 |
| 圖片尺寸 | image-size | 只讀檔頭就能知道寬高（含 EXIF 方向），瀑布流在縮圖載入前就能排好版。 |
| TIFF、HEIC 解碼 | Windows 內建（`nativeImage.createThumbnailFromPath`，和檔案總管縮圖同一套） | Chromium 不支援這兩種格式；不用另外打包解碼器。實測 TIFF 可解碼到任意尺寸、比例正確。 |

## 模組

```
src/
  main/
    main.js        視窗、選單、單一執行個體、檔案監看、IPC
    documents.js   判斷檔案類型、讀檔、命令列參數解析、docfile 網址（純函式，可測）
    images.js      圖片尺寸、列出資料夾的圖片、縮圖網址
    markdown.js    Markdown → HTML、目錄、中英空格、front matter（純函式，可測）
    exporter.js    匯出單一 HTML（圖片內嵌）
    settings.js    設定與最近檔案（userData/settings.json）
  preload/
    preload.js     contextBridge 暴露最小 API：開檔、設定、匯出、列印、拖放路徑
  renderer/
    index.html     外殼：工具列、目錄、檢視區、歡迎畫面
    app.js         畫面邏輯：顯示文件、目錄、主題、字級、連結處理
    app.css        外殼樣式
    markdown.css   Markdown 排版（同時用在匯出的 HTML）
```

## 資料流

1. 主程序收到開檔要求（對話框／拖放／命令列／第二個執行個體／連結）→ `documents.js` 判斷類型。
2. Markdown：主程序讀檔 → `markdown.js` 轉成 HTML 與目錄 → IPC 送到畫面 → DOMPurify 清理、把相對路徑換成檔案的絕對路徑 → 顯示。
3. PDF：畫面建立 `<iframe>` 載入檔案，由 Chromium 內建 PDF 檢視器顯示（視窗開啟 `plugins`）。
4. HTML：畫面建立 `sandbox="allow-scripts …"`（不給 `allow-same-origin`、不給 `allow-top-navigation`）的 `<iframe>` 載入檔案。
5. 圖片：瀏覽器能直接顯示的格式用 `file://`；TIFF、HEIC 用 `docthumb://` 協定，由主程序請 Windows 解碼成指定寬度（JPEG，有透明時 PNG），排隊一張一張做並快取（上限 200 MB），避免卡住主程序。
6. 圖片資料夾：主程序列出圖片並讀每張的尺寸（只讀檔頭，16 個同時；TIFF 的尺寸在檔尾時才讀整個檔），畫面依比例排瀑布流。一般格式的格子直接用原圖（瀏覽器依顯示大小解碼、捲到才載入）；TIFF、HEIC 用欄寬 2 倍的縮圖，欄寬變大才換大張。
7. 主程序用 `fs.watchFile` 監看目前的檔案（或資料夾），變動時重新送一次；畫面保留捲動位置。

## 安全邊界

- 畫面：`contextIsolation`、`sandbox`、無 `nodeIntegration`；CSP `script-src 'self'`。
- **CSP 不能放寬**：Chromium 用 DOMParser 解析 Markdown 產生的 HTML 時，就會嘗試載入 `<img>` 並觸發 `onerror`——發生在 DOMPurify 清掉事件屬性之前。真正擋下內嵌事件處理器的是 CSP；DOMPurify 負責讓最後插入畫面的內容乾淨。兩層都要保留，不要加 `'unsafe-inline'`。
- HTML 文件用 `docfile://` 協定載入，放在不含 `allow-same-origin` 的沙盒 iframe：它和外殼（`file://`）不同來源，腳本碰不到 `window.parent`。若改回 `file://`，HTML 會和外殼同源、能直接呼叫軟體功能（實測過）。
- HTML 框架裡的連結由 preload 在隔離環境攔截（只處理 `isTrusted` 的真實點擊），preload 在子框架不暴露任何 API。腳本自行導向外部網址會被 CSP `frame-src` 擋下，只影響它自己。
- 外殼不允許被導走（`will-navigate` 一律擋下）；子框架導向網址時改用預設瀏覽器開啟，導向其他本機文件時改由軟體開啟。
- `openExternal` 只接受 `http:` `https:` `mailto:`；不支援的本機檔案只在檔案總管中顯示位置，不直接執行。
- `docthumb://` 只處理圖片副檔名，不開放 fetch；HTML 文件即使載入它，也因為跨來源而讀不到像素內容。
- 免安裝版（單一 exe）每次解壓到 `%TEMP%`。若 `%TEMP%` 繼承了某個 AppContainer 的權限（開發者的電腦就是，來自其他沙盒工具），Electron 的沙盒程序讀不到程式資料夾而直接結束（`install_dir_access.cc` FATAL，實測過）。啟動時只替「這次解壓出來、位在暫存資料夾的程式資料夾」補上 `ALL APPLICATION PACKAGES` 的讀取權限（和 Program Files 預設相同），不動其他資料夾。zip 版解壓到一般資料夾（下載、桌面、D 槽）不會遇到。
- 設定一律在使用者操作完成時（`change` 事件）立即存檔，不用計時器延後：視窗在背景時 Chromium 會把計時器延到 1 秒以上，關掉前可能來不及存（測試抓到過）。
