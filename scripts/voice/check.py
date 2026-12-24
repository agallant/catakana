"""Does the synthesizer read a text the way the app spells it? Used by make.py; run it alone to list problems."""
import json
import re
import sys

import pyopenjtalk

VOWEL = {}
for row in ("アカガサザタダナハバパマヤラワャァ", "イキギシジチヂニヒビピミリィ", "ウクグスズツヅヌフブプムユルュゥヴ", "エケゲセゼテデネヘベペメレェ", "オコゴソゾトドノホボポモヨロヲョォ"):
    for ch in row:
        VOWEL[ch] = row[0]

END = r"(?=[\s　。、？?！!…」]|$)"


def kata(s):
    return "".join(chr(ord(c) + 0x60) if "ぁ" <= c <= "ゖ" else c for c in s)


def canon(s):
    """Katakana with long vowels spelled out, so がっこう, ガッコー and ガッコオ compare equal."""
    out = ""
    for c in re.sub(r"[^ァ-ヶー]", "", kata(s)):
        v = VOWEL.get(out[-1]) if out else None
        if c == "ー" and v:
            c = v
        elif c == "ウ" and v == "オ":
            c = "オ"
        elif c == "イ" and v == "エ":
            c = "エ"
        out += {"ヅ": "ズ", "ヂ": "ジ", "ヲ": "オ"}.get(c, c)
    return out


def expected(kana):
    """The sounds a text stands for. The particles は and へ, at the end of a word in a sentence, are wa and e."""
    if re.search(r"\S[\s　]+\S", kana):
        kana = re.sub("は" + END, "わ", kana)
        kana = re.sub("(?<=[^\\s])へ" + END, "え", kana)
    return canon(kana)


def heard(say):
    return canon(pyopenjtalk.g2p(say, kana=True))


def spelling(say, kana):
    """A spelling the synthesizer reads correctly, or None."""
    want = expected(kana)
    # は and へ inside a word written in katakana can't be mistaken for particles
    inside = re.sub(r"は(?![\s　。、？?！!…」]|$)", "ハ", re.sub(r"へ(?![\s　。、？?！!…」]|$)", "ヘ", kana))
    words = re.split(r"([\s　。、？?！!…」]+)", inside)
    one_kata = ["".join(kata(w) if i == j else w for j, w in enumerate(words)) for i in range(len(words))]
    sounded = re.sub("は" + END, "ワ", re.sub("(?<=[^\\s])へ" + END, "エ", kana))
    for s in [say, kana, inside, *one_kata, kata(sounded)]:
        if heard(s) == want:
            return s
    return None


if __name__ == "__main__":
    bad = [(t["kana"], t["say"], heard(t["say"]), heard(t["kana"])) for t in json.load(open(sys.argv[1])) if spelling(t["say"], t["kana"]) is None]
    print(len(bad), "misread")
    for b in bad:
        print(*b, sep=" | ")
