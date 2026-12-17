# -*- coding: utf-8 -*-
"""抓臺大領域專長查詢系統的課程清單，輸出 public/data/specializations.json。

領域專長是院學士畢業條件的一環（工學院至少 48 學分、醫學院至少一門或 12 學分），
法規本身只寫專長名稱，課程清單在教務處的領域專長查詢系統（specom.aca.ntu.edu.tw）。
那裡的清單帶課程識別碼，而且認證本來就是用識別碼自動審核的，所以比課名比對精確。

清單有「以下課程 N 選 M 門」這種選修組，必修課與選修組分開記，計算時才不會把整組都當必修。

刻意不抓主責教師與聯絡窗口：那是個資，公開 repo 不放。

執行：python scripts/specializations.py（會上網，約 300 個頁面，每頁之間會停一下）
"""
import io
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "data", "specializations.json")
BASE = "https://specom.aca.ntu.edu.tw"
HEADERS = {"User-Agent": "Mozilla/5.0"}
PAUSE = 0.4

IDENTIFIER = re.compile(r"^[0-9A-Z]{3}\s?[0-9A-Z]{5,6}$")
# 各選項學分不同的時候，合計寫成區間：「合計 5 門課，共 13 - 15 學分」。
# 只吃單一數字的話，這類專長（287 個裡有 25 個）的學分會整個抓不到。
TOTAL = re.compile(r"合計\s*(\d+)\s*門課，共\s*([\d.]+)(?:\s*[-–~]\s*([\d.]+))?\s*學分")
PERIOD = re.compile(r"施行學期：\s*(\S+)")
OWNER = re.compile(r"主責單位：\s*(\S+)")
NAME_HEAD = re.compile(r'<div class="main-title">(.*?)</div>', re.S)
# 「以下課程 4 選 2 門」就寫在 multirow 裡面
CHOICE = re.compile(r'card-table-multirow-title zh"[^>]*>\s*以下課程\s*(\d+)\s*選\s*(\d+)')

# 課程資訊表的結構（class 名稱就是語意，比把 HTML 壓成文字可靠得多）：
#   card-table-row        單獨一門必修，自己佔一個編號
#   card-table-multirow   一個編號底下有多個選項或替代課程
#     card-table-row-choose    該編號的可選項
#     card-table-replace       緊接在它前面那一個選項的替代課程區塊
#       card-table-row-replace   區塊裡的一門替代課程
# 替代課程只屬於緊接在它前面的那個選項（該選項的課名欄位會有 span.alt 標記），
# 不是整個名額共用：101001 古典詩歌的名額 4 是 3 選 1，替代課程只替代「陶淵明詩」。
# 一個編號就是一個名額；「N 選 M」代表那個編號要選 M 門。
BLOCK = re.compile(r'<div class="card-table-(multirow|row)">')
ROW_CHOOSE = re.compile(r'<div class="card-table-row-choose">(.*?)(?=<div class="card-table-(?:row-choose|replace)"|\Z)', re.S)
ROW_REPLACE = re.compile(r'<div class="card-table-row-replace">(.*?)(?=<div class="card-table-row-replace"|\Z)', re.S)
REPLACE_BOX = re.compile(r'^\s*<div class="card-table-replace">(.*?)(?=<div class="card-table-row-choose"|\Z)', re.S)
FIELD = re.compile(r'<div class="card-table-(courseID|name|credit)[^"]*"[^>]*>(.*?)</div>', re.S)


def get(path: str) -> str:
    req = urllib.request.Request(BASE + path, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", "replace")


ROW = re.compile(r"(?is)<tr[^>]*>(.*?)</tr>")
CELL = re.compile(r"(?is)<td[^>]*>(.*?)</td>")
# 備註欄寫「114-2終止， 116-2退場」：終止＝該學期起不再招收新學生，退場＝整個移除。
# 同一個專長改版時會發新代碼、舊的標終止，所以同名會有兩三筆，不看備註就分不出現行的是哪個。
ENDED = re.compile(r"(\d+-\d)\s*終止")
RETIRED = re.compile(r"(\d+-\d)\s*退場")


def list_programs() -> dict[str, str]:
    """逐頁取得所有領域專長的代碼與備註欄（代碼 -> 備註原文，沒有備註就是空字串）。"""
    found: dict[str, str] = {}
    page = 1
    while True:
        html = get(f"/Domain/search?lang=zh&period=all&page={page}")
        before = len(found)
        for tr in ROW.findall(html):
            cells = CELL.findall(tr)
            code = re.search(r"program=(\d+)", tr)
            if not code or len(cells) < 4 or code.group(1) in found:
                continue
            note = re.sub(r"\s+", " ", re.sub(r"(?s)<[^>]+>", " ", cells[3])).strip()
            found[code.group(1)] = note
        if len(found) == before:
            break
        pages = {int(x) for x in re.findall(r"page=(\d+)", html)}
        if not pages or page >= max(pages):
            break
        page += 1
        time.sleep(PAUSE)
    return found


def clean(html: str) -> str:
    # 課名欄位裡夾著「替代課程」「併修」這些標記元素，去掉才是課名本身
    html = re.sub(r"(?is)<(script|style|svg)[^>]*>.*?</\1>", " ", html)
    html = re.sub(r"(?is)<span class=\"alt\".*?</span>", " ", html)
    html = re.sub(r"(?is)<i class='merge-icon'[^>]*>.*?</i>", " ", html)
    text = re.sub(r"(?s)<[^>]+>", " ", html)
    text = (text.replace("&nbsp;", " ").replace("&amp;", "&")
                .replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"'))
    return re.sub(r"\s+", " ", text).strip()


def strip_tags(html: str) -> list[str]:
    """把 HTML 壓成一行一格的文字，用來讀施行學期、主責單位、合計這些單行資訊。"""
    html = re.sub(r"(?is)<(script|style|svg)[^>]*>.*?</\1>", " ", html)
    html = re.sub(r"(?i)<br\s*/?>|</(td|th|tr|p|div|li|h\d)>", "\n", html)
    text = re.sub(r"(?s)<[^>]+>", "\n", html)
    text = (text.replace("&nbsp;", " ").replace("&amp;", "&")
                .replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"'))
    return [ln.strip() for ln in text.splitlines() if ln.strip()]


def read_course(block: str) -> dict | None:
    """從一列裡讀出識別碼、課名、學分。

    有些名額要兩門課併修才算數：識別碼欄用 <br> 隔開兩個識別碼，課名寫成
    「近現代文學史上(2.00) 併修 近現代文學史下(2.00)」，學分是合併後的。
    兩門都要修完，所以算「門數」時佔兩門。
    """
    raw = {}
    for kind, value in FIELD.findall(block):
        raw.setdefault(kind, value)
    ids = [re.sub(r"\s+", " ", clean(x)).strip()
           for x in re.split(r"(?i)<br\s*/?>", raw.get("courseID", ""))]
    ids = [x for x in ids if x and IDENTIFIER.match(x.replace(" ", "") if " " not in x else x)]
    name = clean(raw.get("name", ""))
    credit = clean(raw.get("credit", ""))
    # 0 學分的必修存在（機械工程概論在頁面上寫成「.00」，小數點前沒有數字），
    # 要求學分大於 0 或小數點前一定有數字，都會把這種名額整個丟掉。
    if not ids or not name or not re.match(r"^(?:\d+(?:\.\d+)?|\.\d+)$", credit):
        return None
    value = float(credit)
    course = {
        "identifier": ids[0],
        "name": re.sub(r"[（(]\s*\d+(?:\.\d+)?\s*[）)]", "", name).strip(),
        "credits": int(value) if value == int(value) else value,
    }
    if len(ids) > 1:
        course["coRequisites"] = ids[1:]
    return course


def parse_program(code: str, html: str) -> dict | None:
    """讀課程資訊表，輸出每個編號的名額與可選課程。"""
    try:
        body = html[html.index('data-i18n="course-info"'):]
    except ValueError:
        return None

    lines = strip_tags(html)
    joined = "\n".join(lines)
    period = PERIOD.search(joined)
    owner = OWNER.search(joined)
    total = TOTAL.search(joined)
    head = NAME_HEAD.search(html)
    name = clean(head.group(1)) if head else (lines[0] if lines else "")

    # 依 class 切出每個編號的區塊
    marks = [(m.start(), m.group(1)) for m in BLOCK.finditer(body)]
    slots: list[dict] = []
    for idx, (pos, kind) in enumerate(marks):
        chunk = body[pos:marks[idx + 1][0] if idx + 1 < len(marks) else len(body)]
        if kind == "row":
            course = read_course(chunk)
            if course:
                slots.append({"choose": 1, "options": [course]})
            continue

        choice = CHOICE.search(chunk)
        options: list[dict] = []
        for opt in ROW_CHOOSE.finditer(chunk):
            course = read_course(opt.group(1))
            if not course:
                continue
            # 只有「緊接在」這個選項後面的區塊才是它的替代課程。用 search 往後找整段的話，
            # 同名額排在前面的選項會全部被掛上後面某個選項的替代課程。
            box = REPLACE_BOX.match(chunk[opt.end(1):])
            if box:
                alts = [a for a in (read_course(r.group(1)) for r in ROW_REPLACE.finditer(box.group(1))) if a]
                if alts:
                    course["alternatives"] = alts
            options.append(course)
        if options:
            slots.append({"choose": int(choice.group(2)) if choice else 1, "options": options})

    if not slots:
        return None
    return {
        "code": code,
        "name": name,
        **({"period": period.group(1)} if period else {}),
        **({"owner": owner.group(1)} if owner else {}),
        # totalCredits 取區間下限＝修到的最少學分，也就是門檻；上限另外記
        **({"totalCourses": int(total.group(1)), "totalCredits": float(total.group(2))} if total else {}),
        **({"totalCreditsMax": float(total.group(3))} if total and total.group(3) else {}),
        "slots": slots,
    }


def main():
    notes = list_programs()
    codes = list(notes)
    print(f"列出 {len(codes)} 個領域專長", file=sys.stderr)

    programs, failed = [], []
    for n, code in enumerate(codes, 1):
        try:
            parsed = parse_program(code, get(f"/Domain/program?program={code}&lang=zh"))
        except Exception as exc:  # noqa: BLE001 - 一頁失敗不該中斷整批
            failed.append((code, str(exc)))
            parsed = None
        if parsed:
            note = notes.get(code, "")
            if note:
                parsed["note"] = note
                if m := ENDED.search(note):
                    parsed["endedAt"] = m.group(1)
                if m := RETIRED.search(note):
                    parsed["retiredAt"] = m.group(1)
            programs.append(parsed)
        else:
            failed.append((code, "沒有課程資訊表"))
        if n % 25 == 0:
            print(f"  [{n}/{len(codes)}] 已解析 {len(programs)}", file=sys.stderr)
        time.sleep(PAUSE)

    data = {
        "source": "臺大領域專長查詢系統 specom.aca.ntu.edu.tw",
        "fetchedAt": time.strftime("%Y-%m-%d"),
        "programs": sorted(programs, key=lambda p: p["code"]),
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    # 網站改版或臨時故障時，寧可不寫也不要用殘缺資料覆蓋好的那一份
    if failed:
        print(f"有 {len(failed)} 個頁面沒讀到，不覆蓋既有資料：{failed[:10]}", file=sys.stderr)
        return 1
    if len(programs) < len(codes):
        print(f"只解析出 {len(programs)}/{len(codes)}，不覆蓋既有資料", file=sys.stderr)
        return 1

    with io.open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))

    courses = sum(len(o) + sum(len(c.get("alternatives", [])) for c in o)
                  for p in programs for s_ in p["slots"] for o in [s_["options"]])
    print(f"\n{len(programs)} 個領域專長、{courses} 筆課程寫進 {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
