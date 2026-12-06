"""Turn the captured PNGs (acceptance/reports/screens/) into the walkthrough's .webp files.

Run by `vp run screenshots` after the capture: uv run --no-project --with pillow python …
"""

from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "reports" / "screens"
TARGET = HERE.parent.parent / "frontend" / "src" / "features" / "showcase" / "screens"

for png in sorted(SOURCE.glob("*.png")):
    out = TARGET / f"{png.stem}.webp"
    Image.open(png).convert("RGB").save(out, "WEBP", quality=82, method=6)
    print(f"{out.relative_to(HERE.parent.parent)}  {out.stat().st_size // 1024} KB")
