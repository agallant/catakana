# The built-in voice

Catakana speaks with the device's own Japanese voice when it has one. For devices that don't, `public/voice/` holds
recordings of everything the app says, made by the scripts here.

**When to re-record:** after adding or changing Japanese that is said aloud (words, sentences, stories, …).
`tests/voice.test.ts` fails and lists what is missing.

```sh
pip install pyopenjtalk-plus==0.4.1.post11 numpy      # Python 3.10+; also needs ffmpeg on the PATH
node scripts/voice/list.mjs > /tmp/texts.json         # everything the app says, by level
python scripts/voice/check.py /tmp/texts.json         # optional: texts whose reading can't be confirmed
python scripts/voice/make.py /tmp/texts.json public/voice src/data/voice-files.json
```

Recording takes about five minutes. Commit `public/voice/` and `src/data/voice-files.json` together.

- `texts.ts` collects the texts. It gives the synthesizer the kanji where there are any, for a better pitch accent.
- `check.py` compares how the synthesizer reads each text with the kana the app shows, and picks a spelling that is
  read correctly. Texts with digits or kanji in their kana form can't be compared letter by letter; `make.py` prints
  how it read them (`check: …`), so look those over.
- `make.py` writes one MP3 pack per level and an index. File names contain a hash, so devices can keep them for good.

The synthesizer is Open JTalk (modified BSD licence) and the voice is HTS Voice "Mei", © 2009–2013 Nagoya Institute of
Technology, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The credit in Settings has to stay.
