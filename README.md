# NEXUS 特徵矩陣檢視器 / NEXUS Matrix Viewer

適用於古生物及現生生物的形態特徵比較，可用於古生物學、比較形態學與系統分類研究，不限於古生物學。支援 `DATATYPE=STANDARD` 的單字元離散特徵狀態 (discrete character states)，不支援 DNA、RNA、蛋白質序列或連續測量值；本工具用於檢視、比較與匯出矩陣。

以 TypeScript 開發，於本機離線執行，資料不會上傳。

## 畫面預覽

![NEXUS Matrix Viewer：物種與特徵篩選、綠色狀態矩陣及最大化矩陣按鈕](./docs/images/nexus-matrix-viewer.png)

## 直接使用

1. 下載或複製 [dist/nex-viewer.html](./dist/nex-viewer.html)，直接雙擊，以桌面 Edge、Chrome 或 Firefox 開啟。
2. 檔案對話框預設篩選本機 `.nex`／`.nexus` 檔案；切換為「所有檔案」亦可選擇其他副檔名的 UTF-8 NEXUS 文字檔。
3. 匯入後物種與特徵預設全選。兩個清單僅透過 Checkbox 勾選縮小範圍，並提供「全選／Select all」及「清除全部選取／Clear all」；不提供搜尋框或特徵編號／區間輸入。
4. 按「套用選取」更新矩陣。尚未套用時，匯出仍使用上一次套用的選取。
5. 用「轉置」對調物種與特徵方向；按「匯出 HTML」或「匯出 Markdown」下載目前結果。
6. 按矩陣工具列的「最大化矩陣／Maximize matrix」，可收起篩選、訊息、檔案資訊、操作按鈕與配色說明，讓矩陣填滿視窗。按「顯示控制項／Show controls」或 `Esc` 還原；待套用勾選、已套用選取及轉置方向均保留。預設展開控制項，重新整理不保存收合狀態。
7. 按「僅顯示差異特徵／Show differing characters only」，只在畫面顯示已套用物種之間有差異的已選特徵，再按一次還原。此按鈕不改變已勾選或已套用條件，HTML／Markdown 匯出仍包含全部已套用選取。比較時忽略 `?`（缺失）與 `-`（間隙／不適用），自訂 MISSING／GAP 亦同；其餘狀態沿用完整狀態分組，至少有兩種不同狀態才視為有差異。只有一個物種、有效狀態不足兩個或全部相同時，顯示無差異提示。畫面計數反映實際顯示數量；支援轉置，新檔匯入成功後預設關閉。

只有建置原始碼時才需要 Node.js；執行已建置的 HTML 不需要安裝環境或啟動伺服器，亦不需要網路。重新整理會清除已載入的資料與選取。

### 語言 / Language

啟動時依瀏覽器偏好語言順序選擇第一個支援語言：`zh`／`zh-*` 使用正體中文，`en`／`en-*` 使用英文；沒有符合者使用英文。原始物種名、特徵名與狀態說明不翻譯。若要改變介面語言，調整瀏覽器偏好後重新開啟頁面。

## 資料解讀

- 支援單一 `DATA` 或 `TAXA` + `CHARACTERS` 矩陣，`DATATYPE=STANDARD` 單字元離散形態狀態。
- 支援 sequential 與 `INTERLEAVE`，後續交錯段可具名或依首段順序省略名稱。交錯段每個物種的片段長度必須一致；無法唯一判讀時會報錯。
- 依 `SYMBOLS` 的順序對應 `STATELABELS`，以原始 1-based 特徵編號顯示。
- 支援引號、`''`、巢狀註解、未加引號名稱的底線轉空白、多態 `(01)`、不確定 `{01}`、自訂 `MISSING`／`GAP` 及 `MATCHCHAR`。
- MATCHCHAR 先於篩選解析，參照 TAXLABELS 第一個物種；沒有 TAXLABELS 時參照 MATRIX 第一個物種。
- 預設 `SYMBOLS="01"`、`MISSING=?`、產品預設 `GAP=-`；沒有明示 MATCHCHAR 就不啟用。介面可展開有效 FORMAT 與預設值。
- 缺少名稱或狀態說明會警告並顯示對應提示；無效狀態、長度不符、重複物種或不支援的解碼設定會阻止新檔案套用，保留舊資料。
- 略過的分析區塊會列入警告；**不套用** PAUP 指令、權重、排除設定，也不執行系統發育分析。
- 不支援多矩陣、連續資料、分子序列、TOKENS、EQUATE、RESPECTCASE=YES、來源 TRANSPOSE、CHARSTATELABELS 或 ELIMINATE；其他未支援的矩陣解碼設定也會明確拒絕。

淡綠底色只區分**同一個特徵內的完整狀態**；`(01)` 與 `(10)` 同組，但與 `{01}` 不同組。配色使用完整資料建立，篩選與轉置不改變顏色；不代表狀態大小、優劣或跨特徵的對應。缺失與不適用的生物學意義仍應查閱原始論文。

HTML 匯出包含內嵌樣式與完整矩陣，只有選用的主題偵測腳本，不依賴 JavaScript 讀取內容；Markdown 使用 GFM 表格，不保留底色。兩種格式都會跳脫來源文字，將來源換行呈現為 `<br>`，不執行來源 HTML。

## 開發與驗證

需求：Node.js 24 或更新版本、npm。

```powershell
npm ci --ignore-scripts
npm test
npm run build
npm run test:e2e
```

- `npm test`：NEXUS 解析、現有範例逐格核對、語系、配色分組、HTML 跳脫及實際 GFM 解析測試。
- `npm run build`：先執行嚴格 TypeScript 檢查，再以原生 esbuild 封裝為單一 [dist/nex-viewer.html](./dist/nex-viewer.html)。不使用會清除 Windows `SystemRoot`、造成 OpenSSL 亂數來源錯誤的 `esbuild-wasm` 啟動流程；無須切換 Node.js 或修改系統環境變數。
- `npm run test:e2e`：使用獨立的 headless Edge 測試程序與離線瀏覽器 context，不使用或修改日常瀏覽器設定。驗證雙語操作、下載、錯誤保留舊資料、UTF-8、鍵盤操作、兩種主題的對比、捲動固定標頭與效能門檻。
- 已安裝 Chrome 而非 Edge 時，可在 PowerShell 設定 `$env:BROWSER_CHANNEL='chrome'`；自訂相容 Chromium 可設定 `$env:BROWSER_EXECUTABLE='C:\path\to\browser.exe'`。
- 瀏覽器測試會產生 [test-results/](./test-results/) 中的下載結果、截圖與效能紀錄；這些測試輸出不納入版本控制。
- 套件鎖定檔使用 npm 官方 registry 的下載網址與 SHA-512 完整性校驗，保留 `allow-remote=none` 即可執行 `npm ci --ignore-scripts`。請保留 optional dependencies，讓 npm 安裝對應平台的 esbuild 執行檔；不需執行相依套件的安裝腳本。若遇到 `EALLOWREMOTE` 且錯誤指向其他鏡像網址，請先確認使用最新版鎖定檔；組織若要求使用內部 registry，請依規定取得核准設定，不要關閉全域安全限制。本專案本身不包含安裝腳本。

效能測試以 200 物種 × 200 特徵、100 字狀態說明執行五次；斷言至少四次符合規格中的首次檢視 5 秒、套用／轉置 2 秒及匯出 5 秒門檻。大型畫面透過 CSS 延後螢幕外資料列的排版，但 DOM 與匯出仍保留全部資料。

本次自動瀏覽器驗證使用 Windows 上的 Edge；Chrome、Firefox 及各瀏覽器前一穩定版本仍需在對應環境驗收，不將單一引擎測試結果視為完整跨瀏覽器認證。

## 原始碼

- [src/nexus.ts](./src/nexus.ts)：具來源位置的詞法解析、語法驗證與完整狀態模型。
- [src/i18n.ts](./src/i18n.ts)：雙語文字與語系判定。
- [src/matrix.ts](./src/matrix.ts)：欄列投影、狀態文字、穩定分組及安全匯出。
- [src/app.ts](./src/app.ts)：本機匯入、待套用選取及介面事件。
- [src/styles.css](./src/styles.css)：離線雙主題樣式、綠色狀態底色及表格排版。
- [spec.md](./spec.md)：完整需求與驗收標準。

## 授權 / License

本專案程式碼與文件採用 [MIT License](./LICENSE)，Copyright (c) 2026 tomleetaiwan。建置產生的單一 HTML 亦包含完整授權聲明。

範例 NEXUS 研究資料不包含在本專案的 MIT 授權範圍內，其權利與使用條件依原始資料來源而定；第三方開發套件各自遵循其原有授權。
