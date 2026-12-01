# Quran

A clean 13-line IndoPak Quran reader (Taj Company layout, 847 pages) for iPhone, iPad and Android, as an installable web app.

- Every page is 13 lines, laid out line-for-line like the printed hafizi mushaf, with ruled lines and close word spacing.
- Margin notes as printed: ruku' (ع with its number in the surah, ayat in the ruku' and number in the para), ربع / نصف / ثلثة, para, manzil and sajdah.
- Swipe left-to-right to turn forward, like a real mushaf; two facing pages on iPad in landscape.
- Surah / juz / page navigation, bookmarks, Paper / White / Night themes.
- Opens on the page you were last reading.
- Verse search (magnifier in the top bar): type Arabic words — vowels and spelling differences are ignored, so a plain "الصلاة" finds "الصَّلٰوةَ" — or a reference like `2:255`, `Yasin 12` or `Kahf`. Tap a result to open its page with the verse highlighted.
- Apple Pencil: write anywhere on the page, including the margins. Circle or underline mistakes with the pen, or go over them with the highlighter, which sits under the letters so the text stays clear. The pencil always writes and your fingers still swipe and tap as usual. The toolbar (the pencil button in the top bar, or it appears the first time you write) has pen, highlighter, eraser, colours, undo and clear-page. Without a pencil, open the toolbar and write with a finger; tap **Done** to swipe pages again. Notes are saved on the device and listed under Contents → **Notes**. Turn them off under Display → **Show my pencil notes**.
- Works offline once opened. No accounts, no tracking.

## Margin marks

`tools/build_marks.py` reads the marks from the text (they are encoded on the end-of-ayah glyphs) and writes them into `mushaf.json`. It checks every surah's ayah count and finds 558 ruku', 30 paras (each starting at the top of a page), 7 manzils and 14 sajdahs. The source text has no ثلثة mark for para 27.

## Install

- **Android:** open the site in Chrome and tap **Install** on the banner (or ⋮ menu → **Install app**). Links opened inside WhatsApp, Instagram and similar apps can't install; the app shows an **Open in Chrome** button there.
- **iPhone / iPad:** open the site in Safari → Share → **Add to Home Screen**.

## Credits

- Text and 13-line Taj Company layout: [Quranic Universal Library](https://qul.tarteel.ai) (Tarteel).
- IndoPak Nastaleeq font: QuranWBW. Surah-name font: QUL.
