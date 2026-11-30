"""Builds data/media-index.json: for each offline package on GitHub (media branch),
the first and last file it holds (files are sorted) and where its zip central
directory is. The service worker can then fetch ONE image/audio straight out of
a package with HTTP Range requests -- no full download, works where r2.dev and
workers.dev are blocked.

    python3 tools/build_media_index.py
"""
import json
import os
import struct
import subprocess
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "https://raw.githubusercontent.com/AndrezaFerreira/zwords/media/packages/"


def get_range(url, spec, attempts=5):
    for attempt in range(attempts):
        out = subprocess.run(["curl", "-s", "-f", "-m", "60", "-r", spec, url], capture_output=True)
        start, end = (int(x) for x in spec.split("-"))
        if out.returncode == 0 and len(out.stdout) == end - start + 1:
            return out.stdout
        time.sleep(2 + attempt * 3)
    raise RuntimeError(f"could not read {url} {spec}")


manifest = json.load(open(os.path.join(ROOT, "offline-manifest.json")))
packages = []
for pkg in manifest["packages"]:
    name = pkg["url"].split("/")[-1]
    size = pkg["sizeBytes"]
    tail = get_range(BASE + name, f"{size - 22}-{size - 1}")
    assert tail[:4] == b"PK\x05\x06", name
    entries, cd_size, cd_offset = struct.unpack("<HII", tail[10:20])
    cd = get_range(BASE + name, f"{cd_offset}-{cd_offset + cd_size - 1}")
    names, p = [], 0
    while p < len(cd):
        assert cd[p:p + 4] == b"PK\x01\x02"
        n, e, c = struct.unpack("<HHH", cd[p + 28:p + 34])
        names.append(cd[p + 46:p + 46 + n].decode())
        p += 46 + n + e + c
    names = [x for x in names if not x.endswith("/")]
    # Packages were sorted ignoring letter case ("…1afff15b…" < "…1aFJ1f4e…").
    assert names == sorted(names, key=str.lower) and len(names) == pkg["fileCount"], name
    packages.append([name, names[0], names[-1], cd_offset, cd_size])
    print(name, len(names), names[0], "…", names[-1], flush=True)

packages.sort(key=lambda row: row[1].lower())
for a, b in zip(packages, packages[1:]):
    assert a[2].lower() < b[1].lower(), f"overlap {a[0]} {b[0]}"
with open(os.path.join(ROOT, "data", "media-index.json"), "w") as f:
    json.dump({"base": BASE, "packages": packages}, f, separators=(",", ":"))
print("packages:", len(packages))
