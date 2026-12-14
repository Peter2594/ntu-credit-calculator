# 大學生學分計算表

臺大學生用的畢業學分試算工具。貼上「成績與名次查詢」的成績，就能看到主修、院學士、雙主修、輔系、
學分學程各自的進度。純前端、沒有伺服器，資料只存在瀏覽器的 localStorage。

線上版：<https://peter2594.github.io/ntu-credit-calculator/>

非官方工具，一切以系辦與教務處審查為準。

## 開發

```
npm install
npm run dev        # 開發伺服器
npm test           # vitest
npm run typecheck  # tsc（core 與 ui 兩份設定）
npm run build      # typecheck + vite build
```

推上 `master` 會由 GitHub Actions 自動部署到 GitHub Pages。

程式分成兩層：`src/core` 是純 TypeScript 的計算邏輯（解析成績單、歸類課程、計算進度），
不碰 DOM、可單獨測試；`src/ui` 是 React 介面。

## 資料來源與更新

課程與法規資料都不是寫死在程式裡，而是由 `scripts/` 的程式從官方來源產生。
每學年度規定變動時，重跑對應的程式即可。

| 產出 | 程式 | 來源 | 什麼時候要重跑 |
|---|---|---|---|
| `public/data/requirements/{110..115}.json` | `scripts/fetch-requirements.ts` | 必修課程查詢系統、教務處「轉系、輔系及雙主修相關規定查詢」 | 新學年度的系訂必修與門檻公告後 |
| `src/core/generalCourses.ts` | `scripts/fetch-general-courses.ts` | 課程網的溝通表達與職涯發展課程、新生專題／新生講座清單 | 每學期開課清單更新後 |
| `public/data/programs.json` | `scripts/programs-data.py` | 各學分學程公告的科目表 | 學程新增、停招或科目表改版 |
| `public/data/college-degrees.json` | `scripts/college-degrees.py` | 八個學院的院學士學位修業辦法 | 修業辦法修正後 |
| `scripts/college-course-codes.json` | `scripts/college-course-codes.py`、`scripts/liberal-arts-courses.py` | 課程網課名查詢；文學院院學士課程清單 xlsx | 院學士科目名稱異動後 |
| `scripts/medical-courses.json` | `scripts/medical-courses.py` | 醫學院院學士網站「應修科目」的 C1／C2 清單 | 每學期清單公告後 |
| `public/data/specializations.json` | `scripts/specializations.py` | 教務處領域專長查詢系統 specom.aca.ntu.edu.tw | 每學期領域專長異動後 |
| `public/data/alliance-programs.json`（臺科大） | `scripts/alliance-programs.py` | 臺科大教務處註冊組「各系應修科目表」 | 每學年度的科目表公告後 |
| `public/data/alliance-programs.json`（臺師大） | `scripts/ntnu-structures.py` | 臺師大課架查詢系統的課程架構表 | 每學年度的課架更新後 |

### 執行順序

`alliance-programs.py` 會重建整個 `alliance-programs.json`（含臺師大區塊的預設值），
所以**一定要先跑臺科大、再跑臺師大**：

```
python scripts/alliance-programs.py
python scripts/ntnu-structures.py <臺師大課架 PDF 資料夾> 115
```

院學士同理，課號要先查好再產資料：

```
python scripts/college-course-codes.py
python scripts/liberal-arts-courses.py "115-1文學院院學士學位課程清單.xlsx"
python scripts/medical-courses.py
python scripts/college-degrees.py
```

`medical-courses.py` 會上網抓醫學院院學士網站的 PDF。沒跑過也不會壞，
`college-degrees.py` 會退回只算總學分與共同必修的單一醫學院條目。
新學期的清單換檔名時要改 `C1_FILES` 與 `C2_FILE`（網址在「應修科目」頁面）。

### 臺師大課架要手動下載

臺師大的課架查詢系統擋自動擷取（`CourseStructReportCtrl` 對 curl、urllib 與瀏覽器內的 fetch
都回「系統偵測到異常請求」），所以 PDF 要用瀏覽器下載：

1. 用瀏覽器開 `scripts/ntnu-download.html`
2. 按「開始下載」，允許瀏覽器下載多個檔案（38 系 × 雙主修／輔系 = 76 份）
3. `python scripts/ntnu-structures.py <下載資料夾>`

檔名重複沒關係，每份 PDF 的標題就寫了系名與種類，程式靠內容辨認，下載順序不影響；
資料夾裡其他 PDF 會自動略過。

### 抓取禮儀

所有抓取程式都有固定間隔、把原始 HTML 快取在 `scripts/.cache`，重跑只補抓缺的頁面。
改程式時請保留這些行為，不要對學校伺服器連續大量請求。

## 已知限制

- **醫學院院學士的科目表逐系公告**：依修業辦法第三條，基礎醫學與非臨床專業科目由學生所屬學系認定，
  所以選單拆成六個「醫學院（原○○系）」，各帶自己的 C1（限原學系學生修課）與全院共用的 C2（可跨系修）。
  清單取自院學士網站「應修科目」頁的 114 學年度第 1 學期 PDF，帶課程識別碼，比其他學院的科目表精確。
  要注意三件事：清單是「可列入畢業資格之科目」而不是每門都必修（所以當成選單計算）；
  修課還要照該學期課程時間表所列的課號與班次，否則學分不承認；領域專長那一項工具沒有計算。
  醫學院網站首頁會擋非瀏覽器的請求（403），但 `files/` 底下的 PDF 抓得到。
- **工學院的必修不指定開課系所**：工程數學、材料力學、專題研究這類課名全校多系都開，
  修業辦法只寫課名，且明訂同名或高度相似的科目須經院學士學位審查小組檢視課綱後決定是否充抵，
  所以這些科目以課名比對、不釘課號（工學院 32 門裡 19 門如此）。
  課號只在全校同名課都指向同一門、或本院只有一門非研究所的同名課時才補。
  普通物理學依課程規劃限甲上＋甲下（或乙上）、乙下不認列，本工具分不出版本。
- **已終止的領域專長留在清單裡**：287 個裡有 29 個標了「終止／退場」。終止表示該學期起不再
  招收新學生，退場才是整個移除，已經登記的人要在退場前修完，所以不刪掉，只排在後面並標出
  終止學期。專長改版時會發新代碼、把舊的標終止，所以同名會有兩三筆（如「資料導向決策與
  視覺化」有三筆），選單上靠施行學期與終止註記分辨。
- **領域專長的併修名額只比對第一門**：287 個領域專長裡有 11 個名額要兩門課併修才算數
  （如「近現代文學史上＋下」），清單上只放第一門的識別碼，所以只修了其中一門也會顯示已修。
  選到這類專長時，說明文字會提醒兩門都要修完。
- **領域專長與院學士的銜接還沒做**：領域專長本身可以單獨加進來試算（287 個、課程清單帶識別碼），
  但院學士條文裡「至少修畢一個領域專長」「領域專長至少 48 學分」這類要求，
  還沒有跟已選的領域專長自動勾稽，得自己對照兩邊的數字。
  文學院的人類學系、戲劇系完全以領域專長構成，院學士清單上仍然沒有科目可比對。
- **臺師大企管系與表演藝術學系沒有輔系課架**（表藝採甄選制），選單會標示。
- **院學士科目的課號覆蓋率約六成**：查得到唯一課號的改用課號比對，其餘退回課名比對，
  他系同名課有誤判的可能。
- **結論旁會標出依據**：每個學程的進度下方顯示「依 N 學年度規定 · 資料抓取於 YYYY-MM-DD」，
  院學士標修業辦法版本、跨校標科目表學年度。規定每年會改，學生要能看出自己看的是哪一版。
  達標時的措辭是「依本工具計算已達標」，不是「已達標」。
- **重修的課只計一次學分**：同一識別碼、兩次都及格時，較早那次歸為不計入，課程頁會標示。
  可重複修習的課（體育、書報討論、專題研究、獨立研究、導師時間等）不去重；
  手動加入、沒有識別碼的課也不去重，避免把兩門同名的不同課誤刪。
  GPA 兩次都算，因為重修不會抹掉舊成績。
- **科目無法驗證時不顯示「已達標」**：院學士、以及沒有科目表或科目表只列必修的跨校學程，
  進度只會顯示「學分夠了，科目未驗證」，因為工具算得出學分、算不出科目是否符合規定。

## 回報解析問題

匯入時若有「看起來是課、但沒讀出來」的列，介面會把原文列出來，並提供一鍵開 GitHub issue
（只帶那幾列的學期、課號、課名、成績，不含姓名與學號）。解析失敗本來是靜默的，
使用者只會看到偏低的學分數，所以這是目前唯一的回報管道——沒有後端也就沒有遙測。

判斷方式：成績頁每門課以 `❮` 分隔，帶成績等第的列卻沒對應到任何解析出來的課，就算被略過。
表頭與每學期統計列不含成績等第，不會被誤報；貼上的內容沒有 `❮` 時不判斷，避免誤報。

## 隱私

- 沒有後端，成績只存在使用者自己的瀏覽器。
- 這個 repo 是公開的，**不要把任何真實成績、學號、姓名或教職員聯絡方式提交進來**。
- 教務處的規定說明本來就附著承辦人姓名與信箱，`src/core/regrules.ts` 的 `redactContacts()`
  在解析階段就拿掉；既有檔案可用 `node scripts/redact-requirements.ts` 清理。
- `src/core/publicData.test.ts` 會掃過 `public/data/` 的每個 JSON，確認沒有信箱、電話與學號，
  擋的是「抓取程式改壞了、個資又被 commit 進來」。
