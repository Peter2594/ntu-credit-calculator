# -*- coding: utf-8 -*-
"""抓醫學院院學士的系認定修習科目清單，輸出 scripts/medical-courses.json。

醫學院院學士的應修科目依修業辦法第三條由「學生所屬學系」認定，所以科目表是逐系公告的：
  C1：限原學系學生修課，牙醫、職治、醫技、醫學、藥學、護理各一份
  C2：本院院學士學生可跨學系修課，全院共用一份
清單欄位是「No. / 課程識別碼 / 課程名稱 / 學分 / 備註」，有識別碼，比其他學院的科目表精確。

醫學院網站首頁會擋非瀏覽器的請求（403），但 files/ 底下的 PDF 抓得到。

執行：python scripts/medical-courses.py（需要 pymupdf，會上網）
"""
import io
import json
import os
import re
import sys
import urllib.parse
import urllib.request

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "scripts", "medical-courses.json")
BASE = "https://www.mc.ntu.edu.tw/ntuibpcm/files/"
YEAR = "114 學年度第 1 學期"

# 檔名取自醫學院院學士網站的「應修科目」頁（114 學年度第 1 學期，2025-08-04 更新）
C1_FILES = {
    "牙醫學系": "114學年度第1學期臺大醫學院院學士學位｢牙醫學系｣系認定修習科目(C1)清單20250804.pdf",
    "職能治療學系": "114學年度第1學期臺大醫學院院學士學位｢職能治療學系｣系認定修習科目(C1)清單20250804.pdf",
    "醫學檢驗暨生物技術學系": "114學年度第1學期臺大醫學院院學士學位｢醫學檢驗暨生物技術學系｣系認定修習科目(C1)清單20250804.pdf",
    "醫學系": "114學年度第1學期臺大醫學院院學士學位｢醫學系｣系認定修習科目(C1)清單20250804(1).pdf",
    "藥學系": "114學年度第1學期臺大醫學院院學士學位｢藥學系系認定修習科目(C1)清單20250804.pdf",
    "護理學系": "114學年度第1學期臺大醫學院院學士學位｢護理學系｣系認定修習科目(C1)清單20250804.pdf",
}
C2_FILE = "114學年度第1學期臺大醫學院院學士學位系認定修習科目(C2)清單20250804.pdf"

IDENTIFIER = re.compile(r"^[0-9A-Z]{3}\s[0-9A-Z]{5}$")
CREDITS = re.compile(r"^\d+(?:\.\d+)?$")
ROW_NO = re.compile(r"^\d{1,3}$")
# 課名最多折成幾行；超過就不是課名，當成解析失敗
MAX_NAME_LINES = 3


def fetch(name: str) -> bytes:
    url = BASE + urllib.parse.quote(name)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def parse(data: bytes) -> list[dict]:
    """清單排成「編號、識別碼、課名、學分」一組，備註可有可無。

    課名長的時候 PDF 會折成兩行（例如「應用生命動力顱薦治療於職能治」＋「療」），
    所以識別碼後面要一路吃到學分那行為止，再把課名接回來。
    """
    import fitz
    doc = fitz.open(stream=data, filetype="pdf")
    lines = [ln.strip() for p in doc for ln in p.get_text("text").splitlines() if ln.strip()]

    courses, seen = [], set()
    for i, line in enumerate(lines):
        if not IDENTIFIER.match(line):
            continue
        # 識別碼前面是流水號，後面依序是課名與學分
        if i == 0 or not ROW_NO.match(lines[i - 1]):
            continue
        parts: list[str] = []
        credit = ""
        for nxt in lines[i + 1:i + 1 + MAX_NAME_LINES + 1]:
            if CREDITS.match(nxt):
                credit = nxt
                break
            if IDENTIFIER.match(nxt) or ROW_NO.match(nxt):
                break
            parts.append(nxt)
        if not credit or not parts:
            continue
        key = line.replace(" ", "")
        if key in seen:
            continue
        seen.add(key)
        value = float(credit)
        courses.append({
            "identifier": line,
            "name": re.sub(r"\s+", "", "".join(parts)),
            "credits": int(value) if value == int(value) else value,
        })
    return courses


def main():
    result = {"year": YEAR, "source": "臺大醫學院院學士學位網站「應修科目」", "c1": {}, "c2": []}

    for dept, filename in C1_FILES.items():
        try:
            courses = parse(fetch(filename))
        except Exception as exc:  # noqa: BLE001 - 一份失敗不該中斷整批
            print(f"  ! {dept}: {exc}", file=sys.stderr)
            continue
        result["c1"][dept] = courses
        print(f"C1 {dept}：{len(courses)} 科", file=sys.stderr)

    try:
        result["c2"] = parse(fetch(C2_FILE))
        print(f"C2（全院共用）：{len(result['c2'])} 科", file=sys.stderr)
    except Exception as exc:  # noqa: BLE001
        print(f"  ! C2: {exc}", file=sys.stderr)

    with io.open(OUT, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=0, sort_keys=True)
    print(f"\n{len(result['c1'])} 個學系的 C1、{len(result['c2'])} 科 C2 寫進 {OUT}")


if __name__ == "__main__":
    main()
