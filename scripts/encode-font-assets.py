"""Compress the checked-in Barlow fonts for web delivery. Requires fonttools[woff]."""
from pathlib import Path
from fontTools.ttLib import TTFont

assets = Path(__file__).resolve().parent.parent / "public" / "assets"
for source in sorted(assets.glob("barlow*.ttf")):
    target = source.with_suffix(".woff2")
    with TTFont(source, recalcTimestamp=False) as font:
        font.flavor = "woff2"
        font.save(target)
        with TTFont(target) as encoded:
            if font.getBestCmap() != encoded.getBestCmap():
                raise ValueError(f"Character map changed in {target.name}")
    print(f"{target.name}: {source.stat().st_size} -> {target.stat().st_size} bytes")
