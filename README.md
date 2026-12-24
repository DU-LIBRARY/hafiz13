# Quran

A clean 13-line IndoPak Quran reader (Taj Company layout, 847 pages) for iPhone, iPad and Android, as an installable web app.

- Every page is 13 lines, laid out line-for-line like the printed hafizi mushaf, with ruled lines and close word spacing.
- Margin notes as printed: ruku' (ع with its number in the surah, ayat in the ruku' and number in the para), ربع / نصف / ثلثة, para, manzil and sajdah.
- Swipe left-to-right to turn forward, like a real mushaf; two facing pages on iPad in landscape.
- Surah / juz / page navigation, bookmarks, Paper / White / Night themes.
- Opens on the page you were last reading.
- Verse search (magnifier in the top bar): type Arabic words — vowels and spelling differences are ignored, so a plain "الصلاة" finds "الصَّلٰوةَ" — or a reference like `2:255`, `Yasin 12` or `Kahf`. Tap a result to open its page with the verse highlighted.
- Apple Pencil: write anywhere on the page, including the margins. Circle or underline mistakes with the pen, or go over them with the highlighter, which sits under the letters so the text stays clear. The pencil always writes and your fingers still swipe and tap as usual. The toolbar (the pencil button in the top bar, or it appears the first time you write) has pen, highlighter, eraser, colours, undo and clear-page. Without a pencil, open the toolbar and write with a finger; tap **Done** to swipe pages again. Notes are saved on the device and listed under Contents → **Notes**. Turn them off under Display → **Show my pencil notes**.
- Listen (the microphone button in the top bar): recite from the top of the open page, or from anywhere, and the app follows you word by word, turns the page with you, and marks a word you get wrong (red), miss or skip (amber). A word is marked, lightly, the moment a mistake is suspected (about a second after it begins) with a short bleep, as a teacher would stop you (Display → **Bleep on a mistake**); the mark firms up when the mistake is confirmed and goes if it is withdrawn. Tap a marked word to see why. Marks stay for review after you stop, until you tap **Clear** or start again. If you move to a place far from the open page, it tells you where it heard you and offers to go there instead of jumping. Display → **Tajwīd: rough live check** is optional and experimental: the word-follower's own check of sounds, which also marks correct recitation. Display → **Larger listening model** catches more mistakes on computers and recent iPads.
- Ḥarakāt check (Display → **Check ḥarakāt at each stop**, off by default): whenever you stop, at the end of an ayah or at a waqf sign inside one, what you recited since the last stop is checked and a vowel or letter that was heard differently from the ayah gets a blue underline. Tap it to read what was heard against what the ayah has, for example "Ḥarakah on ب: heard ḍammah, the ayah has kasrah". The first time you turn it on it asks how much to mark: **Careful** (the default) marks only strong evidence and fits itself to your voice after about a page; **Strict**, **Balanced** and **Sensitive** each catch more and mark more correct recitation. Tap a mark and choose **I read it right** to remove it; the check then marks a little less, to fit your voice. Two tajwīd checks are optional extras under it: madd lengths, and qalqalah (not validated yet).
- Works offline once opened. No accounts. The reader and the word-following send nothing anywhere; the optional ḥarakāt check reports anonymous usage counts to Quran Lab (see below).

## Margin marks

`tools/build_marks.py` reads the marks from the text (they are encoded on the end-of-ayah glyphs) and writes them into `mushaf.json`. It checks every surah's ayah count and finds 558 ruku', 30 paras (each starting at the top of a page), 7 manzils and 14 sajdahs. The source text has no ثلثة mark for para 27.

## Listening

Listening uses [Tilawa](https://tilawa.dev) (MIT), which runs entirely on the device: the voice is never uploaded, and Tilawa's optional usage counts are switched off. The first time, the app downloads the listening model from its own `engine/` folder (about 35 MB on a phone or tablet, 80 MB on a computer) and keeps it, so after that listening works offline too. Nothing is downloaded until someone taps the microphone button.

Tilawa is for words: a wrong, missed, extra or skipped word. It does not judge ḥarakāt reliably, and not at all at the end of a word (رَبِّ read as رَبُّ); the ḥarakāt check below does that. The small model that phones and tablets use also misses some short wrong words that the larger one catches.

Listening starts from the ayah at the top of the open page, which lets it follow from the first words (about two seconds; starting anywhere else takes five or more). It still follows a reciter who goes elsewhere.

It is for Ḥafṣ at a steady pace; very fast recitation and children's voices are not supported yet. It can miss a mistake and it can mark a correct word, so it helps with practice and does not replace a teacher. It has been tested here in Chrome on a computer with recorded recitation; Tilawa's own notes say Safari on iPhone and iPad has not yet been tested on a device.

Words are numbered the way Tilawa counts them. `vendor/tilawa.js` is Tilawa bundled with onnxruntime-web; `tools/build_tilawa.sh` rebuilds it for a newer version. `engine/` holds the files it downloads (models, reference and WebAssembly runtime, all MIT apart from the credits in `vendor/LICENSES.md`), because tilawa.dev removed the 2.x files when it released 3.0. They must match the bundled version: `cd engine && sha256sum -c SHA256SUMS` checks them against the copies this version was tested with.

## Ḥarakāt check

The ḥarakāt check uses [Quran Lab](https://sdk.quranlab.ai)'s TajweedFormer model, through their SDK. It hears the recitation on the device and reports the sounds it heard; it judges nothing itself. The judging is this app's own code, `feedback/engine.js`: the feedback engine Quran Lab documents, using the thresholds that come with the model. `node tools/test_engine.mjs` proves it against Quran Lab's published test vectors, and must keep passing.

- **When it marks.** At every stop: about half a second of silence, at the end of an ayah or at a waqf inside one. Quran Lab's model itself hears the stop, so a breath or a noisy room does not hide it. The recitation goes into the model as it is recited, so what was recited since the stop before is judged as one stretch within about half a second of the stop being heard. Ayahs read on without a stop are checked together, except the last word of each one read on. A stretch with a word left out is checked without that word. Left unchecked: a stretch with a skipped passage or an extra word, one where the reciter went back or was not followed from its first word, a single word, and a stretch longer than about three minutes.
- **What it marks.** A vowel heard as another, a vowel missing or added, a short vowel held long or a long one cut short, and a letter heard as another or not heard. Madd lengths and qalqalah are optional switches. Shaddah, ghunnah and heavy or light letters are never marked: this model's own data switches the shaddah check off, and Quran Lab gives no thresholds for the other two.
- **Around a stop.** A word stopped on inside an ayah is read in its stopping form, and the word begun with afterwards in its starting form. The ending of the word stopped on is not marked: its vowel is not said there.
- **How much it catches, and how much it marks wrongly.** Quran Lab fitted its thresholds on trained reciters, where Strict marks about 1 correct place in 200. On ordinary voices it is very different (see Testing): Strict marked about 1 correct place in 16 of learners' recitation. So the default is **Careful**: for each kind of mistake, a threshold of the calibration plus a margin (`LEVELS` in `feedback/harakat.js`), and after about a page it fits that margin to the reciter's own voice (`VOICE`). It marked about 1 correct place in 110 of learners' recitation, and about 4 in 10 of real, clearly spoken slips: a vowel swapped for another a little over half the time, a vowel added where there is none nearly always, a dropped vowel or a long vowel read short about 1 time in 4 or 5. Subtle slips, the kind reviewers hear in a learner's al-Ikhlāṣ, it does not catch. It can be wrong; it does not replace a qualified teacher, and a mark is what the model heard, never a ruling on anyone's recitation.
- **What it costs.** A further 57 MB download the first time, from Quran Lab's servers. Audio is not sent anywhere. Quran Lab's SDK always reports anonymous daily counts (takes, seconds, which ayahs, no audio or identifiers), and after a few sessions its own sheet asks whether you want to share recordings with them; that choice is yours and the app cannot switch the question off.
- **The key.** `quranlab.json` holds the site's Quran Lab web key. It is public by design and works only from `https://du-library.github.io`. A local copy of the app reads a development key from `quranlab.local.json`, which is not committed.

## Testing

`node tools/test_engine.mjs` proves the ḥarakāt engine against Quran Lab's vectors. Beyond that, the listening was tested with recorded recitation fed in as the microphone:

- **The word-follower, widely:** an-Nabaʾ 1–16 from eight reciters, each at normal speed, 1.3× and 1.6×, with background noise, as a phone-quality recording, with room echo, and fast and noisy together, on both model sizes. In 5,488 correctly recited words there was no wrong mark and no suspicion. With one word dropped, all 192 cases were caught, about 1.3 seconds after the gap. With one word swapped for another, 167 of 192 were confirmed (87%) and 186 were at least suspected, about a second after the wrong word began.
- **The ḥarakāt check, narrowly,** because Quran Lab asks for test volume to be declared and kept small: Āyat al-Kursī and al-Baqarah 2–5 clean, with noise, at 1.3× and phone-quality, checked at each of the reciter's stops with no marks at Strict; a spliced-in wrong vowel marked on its word.
- **Ordinary learners:** 911 short recitations by non-Arab learners on phones, each labelled correct or incorrect by reviewers ([RetaSy/quranic_audio_dataset](https://huggingface.co/datasets/RetaSy/quranic_audio_dataset), CC BY 4.0).
  - *Word-follower* (761 clips it could place): of 345 recitations labelled correct, one got a mark. It found the place in 99% of them and followed 93% of the words. Of 416 labelled incorrect, 7% got a mark: learners' mistakes are mostly in pronunciation, which it does not judge.
  - *Ḥarakāt check* (754 clips, 4,192 correctly recited places): Careful marked 0.9 of every 100 correct places and 9% of correct ayahs; Strict 6.3 and 42%; Balanced 10.7 and 60%. Of the recitations labelled incorrect, Careful marked 38%, Strict 76%, Balanced 91%. The reviewers' label covers tajwīd as well, which this check does not judge.
  - *A long vowel added where the ayah has none* (مَعَهَا for مَعَهُ): marked at Careful when read on. On a word stopped on, where the ending trails off, it is marked only on strong evidence.
- **Real, labelled mistakes:** 1,528 recordings of 18 ordinary speakers reading passages with scripted slips, each slip written down ([QuranMB v2](https://huggingface.co/datasets/IqraEval/QuranMB.v2), CC BY-NC 4.0, used for testing only): 2,439 mistakes, of which 257 are a vowel swapped for another. Judged by the app's own checker on the model's kept output:

  | | Words with a real mistake marked | Vowel swapped | Vowel added | Vowel dropped | Long read short | Letter changed | Letter dropped | Places read right marked |
  |---|---|---|---|---|---|---|---|---|
  | Careful, voice not yet heard | 34% | 59% | 12 of 12 | 24% | 19% | 22% | 37% | 1.75 per 100 |
  | Careful, fitted to the voice | 41% | 56% | 12 of 12 | 25% | 20% | 36% | 41% | 1.65 per 100 |
  | Strict | 60% | 64% | 9 of 12 | 33% | 34% | 60% | 61% | 3.9 per 100 |

  Wrong marks depend on the voice: at Strict the 18 speakers ranged from 1.3 to 10.2 per 100 places, and a reciter's ordinary level of evidence predicts it (correlation 0.7 to 0.8). Fitting the bar to the voice brought the worst voice at Careful from 5.3 to 3.7.
- **Al-Ikhlāṣ by 384 people**, with reviewers' phoneme labels ([azizbekphd/ikhlas_recitations](https://huggingface.co/datasets/azizbekphd/ikhlas_recitations), MIT): Careful marked 0.63 of every 100 correct places and Strict 2.2. The subtle slips reviewers labelled there (كُفْوًا for كُفُوًا, يَلَد for يَلِد and others, 172 in all) were marked 0 times at Careful and 4 times at Strict: the model hears them, but no more strongly than it mishears correct recitation.
- **What was tried and not kept:** reading three more of the model's heads, with weights fitted on the real mistakes and cross-checked by speaker, caught no more at the same number of wrong marks. Mistakes planted by changing the expected text are caught nine times in ten and say little about real ones, so no figure here comes from them.
- **Not tested:** a live voice, a real phone or tablet, Safari, and children. The scripted slips are read by native speakers in a plain reading style, not recited; the learners' recordings are single ayahs of short surahs, and "correct" there is reviewers' judgement, not a qārī's. The margins for fitting to a voice were chosen on the same 18 speakers they are reported on.

The **Listening log** (Display → Listening log) records what was followed, marked and checked, and why something was left unchecked. Copy it into a message to report a problem.

## Install

- **Android:** open the site in Chrome and tap **Install** on the banner (or ⋮ menu → **Install app**). Links opened inside WhatsApp, Instagram and similar apps can't install; the app shows an **Open in Chrome** button there.
- **iPhone / iPad:** open the site in Safari → Share → **Add to Home Screen**.

## Credits

- Text and 13-line Taj Company layout: [Quranic Universal Library](https://qul.tarteel.ai) (Tarteel).
- IndoPak Nastaleeq font: QuranWBW. Surah-name font: QUL.
- Ḥarakāt check: [Quran Lab](https://quranlab.ai) TajweedFormer, under the Quran-Lab No-Profit License 1.3: free, never behind a payment, never used to train other models.
- Listening: [Tilawa](https://github.com/yazinsai/tilawa) by yazinsai, with onnxruntime-web (both MIT). Licences and notices: `vendor/LICENSES.md`.
