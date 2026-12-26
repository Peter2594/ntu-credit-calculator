"""
把 Noto Serif TC 裁成只含「標題用字」的子集。

標題字體只用在靜態的介面文字（頁面標題、門檻名稱、判定），
系名、學程名、課名這些動態文字走無襯線，不需要字體覆蓋 ——
全字庫子集要 1300+ 字、好幾百 KB，不值得。

來源：C:/Windows/Fonts/NotoSerifTC-VF.ttf（Noto Serif TC，SIL OFL 1.1）
相依：fontTools、brotli（woff2 壓縮需要）
      pip install fonttools brotli
用法：python scripts/subset_display_font.py   （可在任何目錄執行）
"""
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

# 路徑固定相對於專案根目錄：從別的目錄執行時，
# 相對路徑會把字體寫到那裡，真正的字體卻悄悄留著舊版
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.environ.get("NOTO_SERIF_TC", "C:/Windows/Fonts/NotoSerifTC-VF.ttf")
OUT = os.path.join(ROOT, "src", "ui", "fonts", "NotoSerifTC-display-900.woff2")
WEIGHT = 900

# 會套到襯線字體的靜態文字。改介面標題時要一起更新這裡。
# 驗證方式：在瀏覽器收集所有 font-family 含 "NTUCC Display" 的元素文字，
# 跟本檔產生的 woff2 cmap 對照，不該有漏字。
STATIC_TEXT = [
    # 品牌與頁面標題
    "學分計算表", "畢業進度", "課程", "課表", "試算", "學程設定", "進度", "匯入成績",
    # 門檻名稱
    "系訂必修", "選修合計", "系內選修", "系外選修", "共同＋通識", "體育", "選修課程",
    # 必修清單標題
    "系訂必修清單", "科目",
    # 學程種類（會接在「科目」前面）
    "主修", "雙主修", "輔系", "學程", "院學士", "領域專長",
    # 判定
    "判定", "未達", "達成", "保留",
    # 通識領域
    "指定通識領域",
    # 學期標題與成績
    "學分", "GPA", "累計", "本系", "成績總覽",
]

chars = set("".join(STATIC_TEXT))
chars |= set("0123456789-·／/＋+() .")
chars |= set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")


def main() -> int:
    if not os.path.exists(SRC):
        print(f"找不到字型檔：{SRC}", file=sys.stderr)
        print("設 NOTO_SERIF_TC 環境變數指到 NotoSerifTC-VF.ttf", file=sys.stderr)
        return 1

    font = TTFont(SRC)
    # 可變字體先固定在 900，省掉整條 weight 軸
    if "fvar" in font:
        font = instancer.instantiateVariableFont(font, {"wght": WEIGHT}, inplace=False)

    opts = subset.Options()
    opts.flavor = "woff2"
    opts.desubroutinize = True
    opts.layout_features = ["*"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True

    subsetter = subset.Subsetter(options=opts)
    subsetter.populate(text="".join(sorted(chars)))
    subsetter.subset(font)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    font.save(OUT)

    kb = os.path.getsize(OUT) / 1024
    cmap = set()
    for t in TTFont(OUT)["cmap"].tables:
        cmap |= set(t.cmap)
    missing = sorted(c for c in chars if ord(c) not in cmap)
    print(f"{OUT}  {kb:.1f} KB  glyphs={len(cmap)}")
    if missing:
        print("來源字型沒有這些字：" + "".join(missing), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
