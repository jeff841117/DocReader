# DocReader

Windows 桌面閱讀器：開啟 Markdown 時直接顯示成排版好的網頁樣式，同一個視窗也能開 PDF、HTML、圖片，並以瀑布流瀏覽整個圖片資料夾。

## 功能

- **Markdown 自動排版**：適合閱讀的內容寬度與行高、中文字型、標題層級、表格、引用、程式碼上色（含語言標籤與「複製」按鈕）、待辦清單、註腳、圖片（相對路徑、中文檔名都可以）。
- **左側目錄**：依標題自動產生，點擊跳到該段，閱讀時標示目前段落。
- **中英文自動空格**：「用Electron寫」→「用 Electron 寫」，不影響程式碼；兩行中文之間的換行不會多出空白。可在工具列關閉。
- **主題與字級**：跟隨系統／淺色／深色／護眼，字級可放大縮小，設定會記住。
- **即時更新**：用其他編輯器修改後存檔，畫面自動更新並保留捲動位置。
- **匯出 HTML**：把 Markdown 匯出成單一 `.html`（帶排版、圖片內嵌）。
- **列印／另存 PDF**：列印時自動用淺色、不印工具列與目錄。
- **PDF**：用 Chromium 內建檢視器（縮放、翻頁、縮圖、列印）。
- **HTML**：帶它自己的 CSS、圖片與腳本顯示，但放在隔離沙盒裡，碰不到軟體本身。
- **圖片**（png、jpg、gif、webp、svg、bmp、ico、avif、tiff、heic）：預設符合視窗（小圖不放大），可放大縮小、看實際大小、拖曳移動、雙擊切換；←／→ 切換同資料夾的上一張下一張。TIFF 與 HEIC 透過 Windows 內建的解碼顯示（HEIC 需要 Windows 已安裝「HEIF 影像延伸模組」）。
- **圖片資料夾（瀑布流）**：一次看整個資料夾的縮圖，固定欄寬、依原始比例排列。右下角可調欄數（1～8）與大小（小／中／大／超大／填滿視窗）。點縮圖看單張，按 Esc 回到瀑布流。
- Word、Excel、PowerPoint 檔不支援。

## 下載

到 Releases 下載其中一種：

| 檔案 | 說明 |
|---|---|
| `DocReader-Setup-版本.exe` | 安裝版。安裝後 `.md` 可以直接用 DocReader 開啟。 |
| `DocReader-版本-portable.exe` | 免安裝單一檔案。設定存在 exe 旁邊的 `DocReader-data` 資料夾，不在電腦上留下其他東西。每次啟動要先解壓，會比較慢幾秒。 |
| `DocReader-版本-win-x64.zip` | 免安裝資料夾。解壓後執行 `DocReader.exe`，啟動最快；設定存在 `%APPDATA%\DocReader`。 |

程式沒有數位簽章，第一次執行時 Windows SmartScreen 可能會警告，按「其他資訊」→「仍要執行」即可。

## 開檔方式

- 工具列「開啟」或 `Ctrl+O`；開啟圖片資料夾 `Ctrl+Shift+O`
- 把檔案或資料夾拖進視窗
- 歡迎畫面或「檔案 → 最近開啟」
- 安裝版：在檔案總管雙擊 `.md`
- 命令列：`DocReader.exe 路徑\文件.md` 或 `DocReader.exe 路徑\圖片資料夾`

## 快捷鍵

| 按鍵 | 功能 |
|---|---|
| `Ctrl+O` / `Ctrl+Shift+O` | 開啟檔案／開啟圖片資料夾 |
| `F5` | 重新載入 |
| `Ctrl+\` | 顯示／隱藏目錄 |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Markdown：放大／縮小／重設字級；圖片：放大／縮小／符合視窗 |
| `Ctrl` + 滾輪 | 同上（圖片以游標位置為中心縮放） |
| `←` / `→` | 圖片：上一張／下一張 |
| `Esc` | 從瀑布流點開的圖片：回到瀑布流 |
| `Ctrl+Shift+E` | 匯出 HTML |
| `Ctrl+P` | 列印 |
| `F11` | 全螢幕 |
| `Alt` | 顯示選單列 |

## 開發

需要 Node.js 20 以上。

```powershell
npm install
npm start                 # 開發模式執行
npm test                  # 單元測試（轉換、檔案判斷、圖片尺寸、匯出）
npm run test:e2e          # 實際啟動視窗操作的測試（Playwright）
npm run dist              # 打包成安裝版、免安裝單一檔案、zip（輸出在 dist\）
```

需求、驗收條件與架構見 [docs/requirements.md](docs/requirements.md)、[docs/architecture.md](docs/architecture.md)。

## 授權

[MIT](LICENSE) © 2026 jeff841117。第三方套件的授權見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
