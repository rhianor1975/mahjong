"""Makes the AppImage's own Chinese font: Noto Sans CJK Bold, cut down to the characters the game uses, for computers
without a Chinese font. Runs in the container (build.sh). Stops the build if a character of the game is in none of the
fonts that tauri.json packs."""
import json, os, sys
from fontTools import subset
from fontTools.ttLib import TTCollection, TTFont

OUT = "desktop/src-tauri/target/appimage/fonts/MahjongHan.otf"
used = set(map(chr, range(0x1F000, 0x1F02B)))  # the "Unicode glyphs" tiles
for top in ("web", "engine"):
    for folder, _, files in os.walk(top):
        for name in files:
            if name.endswith((".js", ".css", ".html")):
                used |= set(open(os.path.join(folder, name), encoding="utf8").read())
cjk = {ord(c) for c in used if 0x2E80 <= ord(c) <= 0x9FFF or 0xAC00 <= ord(c) <= 0xD7AF}

fonts = TTCollection("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc").fonts
font = next(f for f in fonts if f["name"].getDebugName(1) == "Noto Sans CJK JP")
cut = subset.Subsetter(subset.Options(layout_features=[], name_IDs=[0, 1, 2, 3, 4, 5, 6, 13, 14]))
cut.populate(unicodes=cjk)
cut.subset(font)
for record in font["name"].names:
    if record.nameID in (1, 3, 4, 6):
        record.string = "MahjongHan" if record.nameID in (3, 6) else "Mahjong Han"
font["CFF "].cff.fontNames = ["MahjongHan"]
os.makedirs(os.path.dirname(OUT), exist_ok=True)
font.save(OUT)

packed = json.load(open("desktop/appimage/tauri.json"))["bundle"]["linux"]["appimage"]["files"].values()
have = set()
for path in packed:
    if path.endswith((".ttf", ".otf")):
        have |= set(TTFont(path).getBestCmap())
skip = {0xFE0E, 0xFE0F, 0x200D, 0x2500}  # invisible marks, and the rulers in code comments
lack = sorted(c for c in used if ord(c) > 0x20 and ord(c) not in have | skip)
print("Chinese and Korean characters:", len(cjk), "in", os.path.getsize(OUT) // 1024, "KB")
if lack:
    sys.exit("In none of the packed fonts: " + " ".join(f"{c} U+{ord(c):04X}" for c in lack))
