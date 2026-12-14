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

IDENTIFIER = re.compile(r"^[0-9A-Z]{3}\s[0-9A-Z]{5}$")
CREDITS = re.compile(r"^\d+(?:\.\d+)?$")
ROW_NO = re.compile(r"^\d{1,3}$")
# 「以下課程 3 選 1 門」「以下課程三選一」
CHOICE = re.compile(r"以下課程\s*(\d+)\s*選\s*(\d+)")
TOTAL = re.compile(r"合計\s*(\d+)\s*門課，共\s*([\d.]+)\s*學分")
PERIOD = re.compile(r"施行學期：\s*(\S+)")
# 有些課列了替代課程：課名後面標「替代課程」，再用 --> 接替代的那一門。
# 替代課程不是另一門必修，算學分時只能算一次。
ALT_MARKER = "替代課程"
ALT_ARROW = "-->"
OWNER = re.compile(r"主責單位：\s*(\S+)")


def get(path: str) -> str:
    req = urllib.request.Request(BASE + path, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", "replace")


def strip_tags(html: str) -> list[str]:
    """把 HTML 壓成一行一格的文字，表格欄位才好照順序讀。"""
    html = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", html)
    html = re.sub(r"(?i)<br\s*/?>|</(td|th|tr|p|div|li|h\d)>", "\n", html)
    text = re.sub(r"(?s)<[^>]+>", "\n", html)
    text = (text.replace("&nbsp;", " ").replace("&amp;", "&")
                .replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"'))
    return [ln.strip() for ln in text.splitlines() if ln.strip()]


def list_programs() -> list[str]:
    """逐頁取得所有領域專長的代碼。"""
    codes: list[str] = []
    page = 1
    while True:
        html = get(f"/Domain/search?lang=zh&period=all&page={page}")
        found = re.findall(r"program=(\d+)", html)
        new = [c for c in dict.fromkeys(found) if c not in codes]
        if not new:
            break
        codes.extend(new)
        pages = {int(p) for p in re.findall(r"page=(\d+)", html)}
        if not pages or page >= max(pages):
            break
        page += 1
        time.sleep(PAUSE)
    return codes


def parse_program(code: str, html: str) -> dict | None:
    """讀課程資訊表：必修課逐列記，選修組記成 {選幾門, 候選課程}。"""
    lines = strip_tags(html)
    try:
        start = next(i for i, ln in enumerate(lines) if ln == "課程識別碼")
    except StopIteration:
        return None

    name = lines[0] if lines else ""
    for i, ln in enumerate(lines):
        if ln.startswith("領域專長資訊") and i + 1 < len(lines):
            name = lines[i + 1]
            break

    joined = "\n".join(lines)
    period = PERIOD.search(joined)
    owner = OWNER.search(joined)
    total = TOTAL.search(joined)

    required: list[dict] = []
    groups: list[dict] = []
    pending: dict | None = None
    row_seen = False
    is_alt = False

    i = start
    while i < len(lines):
        line = lines[i]
        choice = CHOICE.search(line)
        if choice:
            # 前一組結束，開新的一組
            if pending and pending["courses"]:
                groups.append(pending)
            pending = {"choose": int(choice.group(2)), "outOf": int(choice.group(1)), "courses": []}
            row_seen = False
            i += 1
            continue
        # 選修組裡的候選課之間沒有編號，所以第二個編號出現就表示這一組結束了
        # （華語教學的「4 選 1 門」是編號 5，編號 6 的專案實作是另一門必修）。
        if pending and ROW_NO.match(line):
            if row_seen:
                if pending["courses"]:
                    groups.append(pending)
                pending = None
            else:
                row_seen = True
            i += 1
            continue
        if line.startswith("合計"):
            break
        if line == ALT_ARROW:
            is_alt = True
            i += 1
            continue
        if IDENTIFIER.match(line):
            title, credit = "", ""
            for nxt in lines[i + 1:i + 6]:
                if CREDITS.match(nxt):
                    credit = nxt
                    break
                if nxt in (ALT_MARKER, ALT_ARROW):
                    continue
                if IDENTIFIER.match(nxt) or ROW_NO.match(nxt) or nxt.startswith(("以下課程", "合計")):
                    break
                title += nxt
            if title and credit:
                value = float(credit)
                course = {
                    "identifier": line,
                    "name": re.sub(r"\s+", "", title),
                    "credits": int(value) if value == int(value) else value,
                }
                bucket = pending["courses"] if pending else required
                if is_alt and bucket:
                    # 替代課程掛在前一門課底下，不佔一個名額
                    bucket[-1].setdefault("alternatives", []).append(course)
                else:
                    bucket.append(course)
            is_alt = False
        i += 1
    if pending and pending["courses"]:
        groups.append(pending)

    if not required and not groups:
        return None
    return {
        "code": code,
        "name": name,
        **({"period": period.group(1)} if period else {}),
        **({"owner": owner.group(1)} if owner else {}),
        **({"totalCourses": int(total.group(1)), "totalCredits": float(total.group(2))} if total else {}),
        "required": required,
        "groups": groups,
    }


def main():
    codes = list_programs()
    print(f"列出 {len(codes)} 個領域專長", file=sys.stderr)

    programs, failed = [], []
    for n, code in enumerate(codes, 1):
        try:
            parsed = parse_program(code, get(f"/Domain/program?program={code}&lang=zh"))
        except Exception as exc:  # noqa: BLE001 - 一頁失敗不該中斷整批
            failed.append((code, str(exc)))
            parsed = None
        if parsed:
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
    with io.open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))

    courses = sum(len(p["required"]) + sum(len(g["courses"]) for g in p["groups"]) for p in programs)
    print(f"\n{len(programs)} 個領域專長、{courses} 筆課程寫進 {OUT}")
    if failed:
        print(f"沒讀到的 {len(failed)} 個：{failed[:10]}", file=sys.stderr)


if __name__ == "__main__":
    main()
