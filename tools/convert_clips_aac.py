"""Converts the single-word clips that are not cut from the word list to the app's one audio
format, AAC 24 kbps in ADTS (.aac): media/families/*.mp3 and data/game/het/*.m4a. The old
files stay in the repository (not published, see _config.yml). Re-run after gen_families.py.
Usage: convert_clips_aac.py [REPO]"""
import glob, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
repo = sys.argv[1] if len(sys.argv) > 1 else "."
src = sorted(glob.glob(os.path.join(repo, "media", "families", "*.mp3")) + glob.glob(os.path.join(repo, "data", "game", "het", "*.m4a")))
def one(p):
    out = p.rsplit(".", 1)[0] + ".aac"
    if os.path.exists(out) and os.path.getmtime(out) >= os.path.getmtime(p): return 0
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", p, "-ac", "1", "-ar", "24000", "-c:a", "aac", "-b:a", "24k",
                    "-map_metadata", "-1", "-f", "adts", out], check=True)
    return 1
with ThreadPoolExecutor(4) as ex: n = sum(ex.map(one, src))
print("converted", n, "of", len(src))
