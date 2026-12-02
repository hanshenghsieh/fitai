"""Extract exact raw produce samples from the TFDA 20 CSV export.

python3 scripts/nutrition/generate-tfda-produce.py /path/to/20_2.csv.zip
The output records the archive's SHA-256 for reproducibility. No network access.
"""
import argparse
import csv
import hashlib
import io
import json
import math
import re
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "src/lib/nutrition/home-cooked/data/tfda-raw-produce.json"
GROUPS = {"蔬菜類": "E", "水果類": "D", "菇類": "G"}
NUTRIENTS = {"熱量": ("kcal", "kcal"), "粗蛋白": ("protein", "g"),
             "總碳水化合物": ("carbs", "g"), "粗脂肪": ("fat", "g"),
             "膳食纖維": ("fiber", "g"), "鈉": ("sodium", "mg")}
# Exact sample descriptions only. Numbers never come from a category average.
VEG_PREP = {
    "", "去根部", "去皮", "去蒂", "去蒂及籽", "去粗莖", "去蒂及皮", "去皮及籽",
    "去粗皮及粗莖", "去殼", "去根部及葉尾與外葉", "去根部及外皮", "去根部及葉",
    "去蒂及囊籽", "去粗梗", "去根部及粗莖", "去腐葉", "去頭尾", "去心", "去粗根",
    "去外膜", "去外皮", "去莖部", "去莖,取葉片", "去皮及蒂", "去菌柄基部",
}
FRUIT_PREP = {"去皮及籽", "去皮及核", "去蒂及籽", "去皮", "取果肉", "去皮及蒂",
              "去籽", "去核", "去蒂", "去殼及籽", "去籽,含皮", "含皮", "帶皮去核"}
FRUIT_STATES = {"", "紅皮黃肉", "混色", "青皮", "紅皮", "綠皮", "黃皮", "紅黃皮",
                "青皮黃肉", "青皮白肉", "黃皮粉紅肉", "黃皮黃肉", "紅皮紅肉",
                "普遍系", "高接梨", "脆桃", "水蜜桃", "綠皮種", "新興種", "長形種",
                "紅肉種", "白肉種", "紅肉小瓜", "黃肉小瓜", "綠皮北蕉", "黃皮北蕉",
                "橢圓形", "大印度棗", "小印度棗", "有籽種,綠皮", "無籽種,綠皮"}
# These identities already have dedicated curated references (including aliases and P0 ids).
SEPARATELY_CURATED = {"白蘿蔔", "胡蘿蔔", "牛番茄", "玉米筍", "大蒜", "蒜頭", "鴻喜菇", "花椰菜",
                      "芹菜", "西洋芹菜", "白菜芽", "抱子芥菜", "青椒", "黃甜椒", "紅甜椒", "橙甜椒"}
PROCESSED = re.compile("乾|干|熟|汁|漬|醬|粉末|果醬|罐頭|蜜餞|冷凍|冷藏|脫水|加工|醃|滷|蒸|炒|煮|油炸|果餅|柿餅|泡發|果脯|茶湯|平均")


def raw_sample(row):
    group, code, name = row["食品分類"], row["整合編號"], row["樣品名稱"]
    # Lotus root is officially grouped under starches. Admit only its peeled raw
    # sample, not cooked/soaked roots, powders, or other starchy foods.
    if code == "B0900101":
        return (group, row["資料類別"], name, row["內容物描述"]) == (
            "澱粉類", "樣品基本資料", "蓮藕", "樣品狀態:生; 前處理描述:去皮,混合均勻打碎")
    if group not in GROUPS or not re.fullmatch(GROUPS[group] + r"[0-9]{7}", code):
        return False
    qualified_sample = (code, name) in {("D0700101", "紅龍果(白肉)"), ("D0700201", "紅龍果(紅肉)"),
                                        ("G0600101", "雪白菇(長)")}
    if row["資料類別"] != "樣品基本資料" or not (re.fullmatch(r"[\u3400-\u9fff]{2,14}", name) or qualified_sample):
        return False
    if name in SEPARATELY_CURATED or PROCESSED.search(name + row["內容物描述"]):
        return False
    state, sep, description = row["內容物描述"].partition("前處理描述:")
    if not sep or not description.endswith("混合均勻打碎"):
        return False
    prep = description.removesuffix("混合均勻打碎").rstrip(",")
    state = state.removeprefix("樣品狀態:").rstrip("; ")
    if group == "水果類":
        cultivar = re.fullmatch(r"(?:本地|西洋|東洋|南洋|雜交|開英|紅肉|黃肉|白肉|綠肉|粉紅色)種", state)
        return (state in FRUIT_STATES or bool(cultivar)) and prep in FRUIT_PREP
    return state in {"生", "生,長茄", "生,圓茄", "生,鴻喜菇的白變種"} and prep in VEG_PREP


# Two separate cooked references are compared with the peeled raw lotus sample.
# Keep the packaged ingredients in the identity instead of calling every slice plain.
COOKED_LOTUS = {
    "B0900201": ("熟蓮藕", "樣品狀態:熟(已去皮); 前處理描述:浸泡水中,去藕節,混合均勻打碎"),
    "B0900202": ("熟蓮藕切片(水煮)", "樣品狀態:熟(蓮藕,檸檬酸等); 前處理描述:混合均勻打碎"),
}


def cooked_lotus_sample(row):
    return (row["食品分類"] == "澱粉類" and row["資料類別"] == "樣品基本資料" and
            COOKED_LOTUS.get(row["整合編號"]) == (row["樣品名稱"], row["內容物描述"]))


def collect(path):
    samples = {}
    with ZipFile(path) as archive, archive.open("20_2.csv") as data:
        for row in csv.DictReader(io.TextIOWrapper(data, encoding="utf-8-sig")):
            nutrient = NUTRIENTS.get(row["分析項"])
            if not nutrient or not (raw_sample(row) or cooked_lotus_sample(row)):
                continue
            code = row["整合編號"]
            key, unit = nutrient
            value = row["每100克含量"].strip()
            if row["含量單位"] != unit:
                raise ValueError(f"{code}: unexpected unit for {key}")
            if not value:
                continue
            number = float(value)
            if not math.isfinite(number) or number < 0:
                raise ValueError(f"{code}: invalid {key}")
            sample = samples.setdefault(code, {"id": code, "name": row["樣品名稱"], "group": row["食品分類"],
                                                "description": row["內容物描述"], "per100g": {}})
            if key in sample["per100g"]:
                raise ValueError(f"{code}: duplicate {key}")
            sample["per100g"][key] = int(number) if number.is_integer() else number
    names = Counter(s["name"] for s in samples.values())
    return [s for _, s in sorted(samples.items())
            if names[s["name"]] == 1 and len(s["per100g"]) == len(NUTRIENTS)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    records = collect(args.archive)
    meta = {"source": "https://data.gov.tw/dataset/8543",
            "download": "https://data.fda.gov.tw/data/opendata/export/20/csv",
            "sha256": hashlib.sha256(args.archive.read_bytes()).hexdigest(),
            "rows": [r for r in records if r["id"] not in COOKED_LOTUS],
            "cookedLotus": [r for r in records if r["id"] in COOKED_LOTUS]}
    if {r["id"] for r in meta["cookedLotus"]} != COOKED_LOTUS.keys():
        raise ValueError("Check the cooked lotus root sample or preparation before regenerating")
    args.output.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(records)} complete unique samples")
