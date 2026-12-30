"""Replay settings controls in an OpenCode Desktop headless test fixture."""

import argparse
import json
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[1]
NUMBERS = {
    "zoom": "1.05", "pan-x": "0.55", "pan-y": "0.55", "dim": "0.30",
    "brightness": "0.87", "blur": "0.05", "glow": "0.65",
    "density": "0.40", "speed": "0.60",
}

def replay(exe, work, events, frames, *, root=ROOT, size="1440x1600", snap=None):
    script, tree = work / "events.json", work / "tree.json"
    script.write_text(json.dumps({"events": events}), encoding="utf-8")
    args = [str(exe.resolve()), "--plugin-dir", str(root), "--script", str(script),
            "--frames", str(frames), "--fps", "60", "--tree", str(tree),
            "--size", size, "--scale", "1", "--theme", "dark"]
    if snap:
        args += ["--snap", str(snap)]
    run = subprocess.run(
        args, capture_output=True, text=True, encoding="utf-8", errors="replace",
        timeout=180, cwd=ROOT,
    )
    errors = [line for line in run.stderr.splitlines() if line.strip() and not line.startswith("rune:")]
    if run.returncode or errors:
        raise SystemExit(f"Rune exit {run.returncode}: {errors}")
    return json.loads(tree.read_text(encoding="utf-8"))["elements"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exe", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    out = args.out.resolve()
    with TemporaryDirectory(prefix="anime-rune-", dir=out) as folder:
        work = Path(folder)
        events = [
            {"t": 0.4, "type": "tap", "key": "prompt"},
            {"t": 0.7, "type": "type", "text": "/anime-settings"},
            {"t": 1.1, "type": "key", "name": "Enter"},
            {"t": 1.8, "type": "tap", "key": "anime-fit-mode-fit"},
            {"t": 1.95, "type": "tap", "key": "anime-pan-x-increase"},
        ]
        for index, name in enumerate(NUMBERS):
            events.append({"t": 2.1 + index * 0.25, "type": "tap", "key": f"anime-{name}-increase"})
        nodes = replay(args.exe, work, events, 270)
        keyed = {node["key"]: node for node in nodes if node.get("key")}
        for name, expected in NUMBERS.items():
            key = f"anime-{name}-value"
            node = keyed.get(key, {})
            if node.get("text") != expected:
                raise SystemExit(f"{key}: expected {expected}, got {node.get('text')!r}")
        unexpected_popups = [n for n in nodes if n.get("role") == "combobox" and n.get("key") == "select-trigger"]
        if unexpected_popups:
            raise SystemExit("Unexpected popup selectors on the Anime UI settings page")
        if any(key.startswith(("anime-palette", "anime-performance")) for key in keyed):
            raise SystemExit("Removed controls are still present")
        if "anime-mascot" not in keyed:
            raise SystemExit("Mascot switch is missing")
        for required in (
            "anime-mascot-name", "anime-mascot-name-save", "anime-mascot-mood-add",
            "anime-mascot-mood-reset", "anime-mascot-mood-0-label", "anime-mascot-mood-0-quote",
            "anime-mascot-mood-0-save", "anime-mascot-mood-0-remove",
        ):
            if required not in keyed:
                raise SystemExit(f"Mascot customization control is missing: {required}")
        if "anime-bg-dir-apply" not in keyed or "anime-bg-dir-refresh" not in keyed:
            raise SystemExit("Background directory controls are missing")
        print(f"Rune: verified {len(NUMBERS)} increment buttons, mascot customization and directory controls; no popup selectors")
        print("Rune: offset is unchanged by a click at fit/1.00× and becomes adjustable after zooming")

        pointer = [
            {"t": 4.55 + index * 0.45, "type": "drag", "key": f"anime-{name}", "to": f"anime-{name}-increase"}
            for index, name in enumerate(NUMBERS)
        ]
        after = {node.get("key"): node for node in replay(args.exe, work, events + pointer, 530)}
        for name, before in NUMBERS.items():
            actual = after[f"anime-{name}-value"]["text"]
            expected = {"zoom": "3.00", "speed": "2.00"}.get(name, "1.00")
            if actual != expected:
                raise SystemExit(f"Rune: mouse drag {name}: {before} → {actual}; expected {expected}")
            print(f"Rune: mouse drag {name}: {before} → {actual}")
        pixel_test(args.exe, work, events[:3])


def pixel_test(exe, work, open_page):
    from PIL import Image, ImageDraw, ImageStat

    fixture = work / "crop-fixture"
    shutil.copytree(ROOT, fixture, ignore=shutil.ignore_patterns(".git", "test", "docs", ".tmp"))
    image = Image.new("RGB", (1600, 900), "#ff2020")
    draw = ImageDraw.Draw(image)
    draw.rectangle((800, 0, 1599, 449), fill="#20ff20")
    draw.rectangle((0, 450, 799, 899), fill="#2020ff")
    draw.rectangle((800, 450, 1599, 899), fill="#ffff20")
    image.save(fixture / "assets" / "sakura-night.jpg", quality=98)
    tap = lambda t, key: {"t": t, "type": "tap", "key": key}
    prep = open_page + [
        {"t": 1.5, "type": "drag", "key": "anime-zoom", "to": "anime-zoom-increase"},
        tap(2.0, "anime-pan-top"),
    ]
    for side, vertical, channel in [("left", "top", 0), ("right", "top", 1), ("left", "bottom", 2)]:
        snap = work / f"crop-{side}-{vertical}.png"
        nodes = replay(exe, work, prep + [tap(2.2, f"anime-pan-{side}"), tap(2.4, f"anime-pan-{vertical}")],
                       175, root=fixture, size="1280x960", snap=snap)
        keyed = {node.get("key"): node for node in nodes}
        if keyed["anime-zoom-value"]["text"] != "3.00":
            raise SystemExit("Rune: zoom control was not reachable at normal viewport size")
        with Image.open(snap) as screen:
            rgb = ImageStat.Stat(screen.convert("RGB").crop((1110, 450, 1170, 510))).mean
        if rgb[channel] - max(rgb[i] for i in range(3) if i != channel) < 12:
            raise SystemExit(f"Rune: wrong crop for {side}/{vertical}, sampled RGB {rgb}")
        print(f"Rune pixels: {side}/{vertical}, zoom 3.00 → RGB {tuple(round(c) for c in rgb)}")


if __name__ == "__main__":
    main()
