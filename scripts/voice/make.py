"""Records the built-in voice. See README.md in this folder."""
import base64
import hashlib
import json
import os
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pyopenjtalk

from check import heard, spelling

LEVELS = ["Kana", "N5", "N4", "N3", "N2", "N1"]
# a learner's pace; the app slows down or speeds up from here
SPEED = 0.9


def encode(wave, rate):
    """Each clip is a whole MP3 of its own, so any of them can be cut from a pack and joined to others."""
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", "-", "-ar", "22050", "-b:a", "24k", "-map_metadata", "-1", "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3", "-"],
        input=wave.astype("<i2").tobytes(), capture_output=True, check=True,
    ).stdout


def record(text):
    say = spelling(text["say"], text["kana"])
    # digits and kanji in the app's own spelling can't be compared letter by letter: those are read as written
    note = None if say else f"{text['kana']} -> {heard(text['kana'])}"
    wave, rate = pyopenjtalk.tts(say or text["kana"], speed=SPEED)
    loud = np.flatnonzero(np.abs(wave) > 200)
    if len(loud) == 0:
        return text["key"], None, f"{text['kana']} is silent"
    pad = int(rate * 0.04)
    wave = wave[max(0, loud[0] - pad) : loud[-1] + pad * 2]
    wave = wave * (26000 / np.abs(wave).max())
    return text["key"], encode(wave, rate), note


def main(source, out, pointer):
    texts = json.load(open(source))
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) - 1)) as pool:
        done = list(pool.map(record, texts, chunksize=32))
    for _, _, note in done:
        if note:
            print("check:", note)
    os.makedirs(out, exist_ok=True)
    for old in os.listdir(out):
        if old.endswith((".mp3", ".json")):
            os.remove(os.path.join(out, old))
    packs = {}
    pause = base64.b64encode(encode(np.zeros(12000), 48000)).decode()
    for level in LEVELS:
        clips = [(key, mp3) for (key, mp3, _), t in zip(done, texts) if t["level"] == level and mp3]
        data = b"".join(mp3 for _, mp3 in clips)
        file = f"{level.lower()}.{hashlib.sha256(data).hexdigest()[:8]}.mp3"
        open(os.path.join(out, file), "wb").write(data)
        packs[level] = {"file": file, "bytes": len(data), "clips": [[key, len(mp3)] for key, mp3 in clips]}
        print(level, len(clips), "clips", round(len(data) / 1e6, 2), "MB")
    index = json.dumps({"pause": pause, "packs": packs}, ensure_ascii=False, separators=(",", ":")).encode()
    name = f"index.{hashlib.sha256(index).hexdigest()[:8]}.json"
    open(os.path.join(out, name), "wb").write(index)
    size = {level: p["bytes"] for level, p in packs.items()}
    open(pointer, "w").write(json.dumps({"index": name, "bytes": size}, indent=2) + "\n")
    print("index", round(len(index) / 1e3), "kB")


if __name__ == "__main__":
    main(*sys.argv[1:])
