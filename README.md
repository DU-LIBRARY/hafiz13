# Quran

A clean 13-line IndoPak Quran reader (Taj Company layout, 847 pages) for iPhone, iPad and Android, as an installable web app.

- Every page is 13 lines, laid out line-for-line like the printed hafizi mushaf, with ruled lines and close word spacing.
- Margin notes as printed: ruku' (ع with its number in the surah, ayat in the ruku' and number in the para), ربع / نصف / ثلثة, para, manzil and sajdah.
- Swipe left-to-right to turn forward, like a real mushaf; two facing pages on iPad in landscape.
- Surah / juz / page navigation, bookmarks, Paper / White / Night themes.
- Opens on the page you were last reading.
- Verse search (magnifier in the top bar): type Arabic words — vowels and spelling differences are ignored, so a plain "الصلاة" finds "الصَّلٰوةَ" — or a reference like `2:255`, `Yasin 12` or `Kahf`. Tap a result to open its page with the verse highlighted.
- Apple Pencil: write anywhere on the page, including the margins. Circle or underline mistakes with the pen, or go over them with the highlighter, which sits under the letters so the text stays clear. The pencil always writes and your fingers still swipe and tap as usual. The toolbar (the pencil button in the top bar, or it appears the first time you write) has pen, highlighter, eraser, colours, undo and clear-page. Without a pencil, open the toolbar and write with a finger; tap **Done** to swipe pages again. Notes are saved on the device and listed under Contents → **Notes**. Turn them off under Display → **Show my pencil notes**.
- Listen (the microphone button in the top bar): recite from the top of the open page, or from anywhere, and the app follows you word by word, turns the page with you, and marks a word you get wrong (red), miss or skip (amber). A short bleep sounds the moment a mistake is marked, as a teacher would stop you (Display → **Bleep on a mistake**). Tap a marked word to see why. Marks stay for review after you stop, until you tap **Clear** or start again. If you move to a place far from the open page, it tells you where it heard you and offers to go there instead of jumping. A wrong vowel or letter inside a word gets a blue underline when it is caught. Display → **Check tajwīd while listening** also marks shaddah, madd, ghunnah, qalqalah and heavy or light letters; this part is experimental. Display → **Larger listening model** catches more mistakes on computers and recent iPads.
- Works offline once opened. No accounts, no tracking.

## Margin marks

`tools/build_marks.py` reads the marks from the text (they are encoded on the end-of-ayah glyphs) and writes them into `mushaf.json`. It checks every surah's ayah count and finds 558 ruku', 30 paras (each starting at the top of a page), 7 manzils and 14 sajdahs. The source text has no ثلثة mark for para 27.

## Listening

Listening uses [Tilawa](https://tilawa.dev) (MIT), which runs entirely on the device: the voice is never uploaded, and Tilawa's optional usage counts are switched off. The first time, the app downloads the listening model from tilawa.dev (about 35 MB on a phone or tablet, 80 MB on a computer) and keeps it, so after that listening works offline too. Nothing is downloaded until someone taps the microphone button.

What it is good at is words: a wrong, missed, extra or skipped word. It is weak at ḥarakāt. A wrong vowel inside a word is only sometimes caught, and the vowel at the end of a word (رَبِّ read as رَبُّ) is not checked at all, because Tilawa accepts any ending there. The small model that phones and tablets use also misses some short wrong words that the larger one catches.

Listening starts from the ayah at the top of the open page, which lets it follow from the first words (about two seconds; starting anywhere else takes five or more). It still follows a reciter who goes elsewhere.

It is for Ḥafṣ at a steady pace; very fast recitation and children's voices are not supported yet. It can miss a mistake and it can mark a correct word, so it helps with practice and does not replace a teacher. It has been tested here in Chrome on a computer with recorded recitation; Tilawa's own notes say Safari on iPhone and iPad has not yet been tested on a device.

Words are numbered the way Tilawa counts them. `vendor/tilawa.js` is Tilawa bundled with onnxruntime-web; `tools/build_tilawa.sh` rebuilds it for a newer version.

## Install

- **Android:** open the site in Chrome and tap **Install** on the banner (or ⋮ menu → **Install app**). Links opened inside WhatsApp, Instagram and similar apps can't install; the app shows an **Open in Chrome** button there.
- **iPhone / iPad:** open the site in Safari → Share → **Add to Home Screen**.

## Credits

- Text and 13-line Taj Company layout: [Quranic Universal Library](https://qul.tarteel.ai) (Tarteel).
- IndoPak Nastaleeq font: QuranWBW. Surah-name font: QUL.
- Listening: [Tilawa](https://github.com/yazinsai/tilawa) by yazinsai, with onnxruntime-web (both MIT). Licences and notices: `vendor/LICENSES.md`.
