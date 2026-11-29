"""Splits data files that are too big for Cloudflare (25 MB per file) into parts.

The app (app.js, loadJson) downloads the parts listed in
data/parts/<name>.parts.json, joins the text and parses it as one JSON.

Run again whenever data/02_cards_words.json changes:
    python3 tools/split_large_data.py
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = ["02_cards_words.json"]
CHUNK_BYTES = 15 * 1024 * 1024

for name in FILES:
    source = os.path.join(ROOT, "data", name)
    with open(source, encoding="utf-8") as f:
        text = f.read()
    json.loads(text)  # must be valid JSON
    out_dir = os.path.join(ROOT, "data", "parts")
    os.makedirs(out_dir, exist_ok=True)
    stem = name[:-5]
    for old in os.listdir(out_dir):
        if old.startswith(stem + "."):
            os.remove(os.path.join(out_dir, old))
    parts, piece, size = [], [], 0
    for ch in text:
        b = len(ch.encode("utf-8"))
        if size + b > CHUNK_BYTES:
            parts.append("".join(piece))
            piece, size = [], 0
        piece.append(ch)
        size += b
    if piece:
        parts.append("".join(piece))
    files = []
    for i, part in enumerate(parts):
        part_name = f"{stem}.{i}.txt"
        with open(os.path.join(out_dir, part_name), "w", encoding="utf-8", newline="") as f:
            f.write(part)
        files.append(part_name)
    with open(os.path.join(out_dir, f"{stem}.parts.json"), "w", encoding="utf-8") as f:
        json.dump({"source": name, "parts": files}, f)
    joined = "".join(open(os.path.join(out_dir, p), encoding="utf-8", newline="").read() for p in files)
    assert joined == text, "parts do not rebuild the original"
    print(name, "->", len(files), "parts")
