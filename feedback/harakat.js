/* Ḥarakāt and letter check with Quran Lab's TajweedFormer (https://sdk.quranlab.ai).
 *
 * The SDK hears: audio in, what the model heard out, on this device. It judges nothing. The judging is
 * the documented engine in ./engine.js, run on one whole ayah after it has been recited, never on live
 * audio. A flag says what was heard against what the ayah has; it is not a ruling on anyone's recitation.
 *
 * Read https://sdk.quranlab.ai/skills/quranlab-sdk/ref/engine.md before changing how anything is judged.
 */
import { cost } from "./engine.js";

const LOADER = "https://web.quranlab.ai/4/loader.js";
const HEADS = ["log_probs", "inter1_log_probs", "timing_log_probs", "attr_qalqalah", "gem"];
const BAR = 1;
// Half a second of the timing head with no sound between two words: the reciter stopped. Shorter gaps
// are not stops: the closure of a doubled or heavy letter at the start of a word is silent for a third of a second.
const PAUSE_FRAMES = 25;
const BREATH_FRAMES = 10;           // a fifth of a second: perhaps a short stop, where dropping the last vowel is correct
const MAX_COST = 3e6;               // frames x states kept: beyond this a stretch is too long to judge on a phone

/* How much is marked: for each class of mistake, a bar the fused evidence has to pass.
 *
 * `strict`, `balanced` and `sensitive` are the calibration's own sets, as Quran Lab fitted them on trained
 * reciters. On ordinary voices they mark far more: `strict` marked 6.3 of every 100 correctly recited places
 * of non-Arab learners (RetaSy/quranic_audio_dataset, 4,190 places) and 5.8 of native speakers reading
 * aloud (QuranMB v2, 19,598 places), against a target of 0.5.
 *
 * `careful`, the default, is read off the calibration too: for each class a set's threshold and a margin
 * in nats past it. It only ever removes marks from that set. Measured on 2,439 real, labelled mistakes of
 * 18 speakers (QuranMB v2) and on the learners' correct recitation:
 *   - a vowel swapped for another is the class the model hears best: 72 % of real ones pass a margin of 2;
 *   - a vowel added where the ayah has none passed a margin of 2 in 0 of 12 real cases, and the
 *     `balanced` threshold in 10 of 12, at 0.07 wrong marks per 100 places: so that class uses `balanced`;
 *   - letters cost the most wrong marks on learners, so they need 5.
 * Reading the model's other heads as well (inter4, id, timing) was fitted and cross-checked on the same
 * real mistakes: it caught no more at the same number of wrong marks, so only the documented fusion is used.
 */
const LEVELS = {
  careful: { vowel_sub: ["strict", 2], vowel_del: ["strict", 2], vowel_ins: ["balanced", 0], short_to_long: ["strict", 2], long_to_short: ["strict", 2], cons_sub: ["strict", 5], cons_del: ["strict", 5] },
  strict: "strict", balanced: "balanced", sensitive: "sensitive",
};
/* The careful level fits itself to the reciter. How high the evidence usually runs differs from voice to
 * voice, and it predicts that voice's wrong marks (correlation 0.7 to 0.8 across reciters): at `strict` some
 * voices get none and others one place in eight. So once `min` places of a class have been heard from the
 * reciter, that class's bar is the reciter's own median evidence plus `vowels` or `letters` nats, and never
 * below the calibration's threshold. On the 18 speakers this marked as many correct places as the fixed
 * margins (1.95 against 2.12 per 100) and caught 40 % of their real mistakes against 31 %; the worst voice
 * went from 5.7 to 4.4 wrong marks per 100. The median is of every place read, so the few mistakes do not move it.
 */
const VOICE = { min: 40, keep: 400, vowels: 8, letters: 11, floor: { vowels: 1, letters: 2 } };
const isLetter = (cls) => cls === "cons_sub" || cls === "cons_del";
const median = (a) => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
/** Adds a stretch's evidence to what has been heard of a reciter, keeping the most recent places of each class. */
export function hearVoice(voice, more) {
  const out = { ...voice };
  for (const [cls, v] of Object.entries(more || {})) out[cls] = [...(out[cls] || []), ...v].slice(-VOICE.keep);
  return out;
}
/** How many places the careful level has heard of the reciter, and how many it needs before it fits them. */
export const voiceHeard = (voice) => ({ heard: Math.max(0, ...Object.values(voice || {}).map((v) => v.length)), needs: VOICE.min });

const VOWELS = { a: "fatḥah (ـَ)", i: "kasrah (ـِ)", u: "ḍammah (ـُ)", aa: "long ā", ii: "long ī", uu: "long ū" };

function loadScript(src) {
  return new Promise((res, rej) => {
    if (globalThis.QuranLab) return res();
    const s = document.createElement("script");
    s.src = src; s.crossOrigin = "anonymous";
    s.onload = () => res(); s.onerror = () => rej(new Error("The Quran Lab loader could not be reached."));
    document.head.append(s);
  });
}

/** What was heard against what the ayah has, in words. */
function describe(site, name) {
  const [kind, pos, v] = site.edit, has = site.window[pos], letter = name(site.window[0]);
  const vowel = (id) => VOWELS[name(id)] || name(id);
  switch (site.cls) {
    case "vowel_sub": return `Ḥarakah on ${letter}: heard ${vowel(v)}, the ayah has ${vowel(has)}`;
    case "vowel_del": return `Ḥarakah on ${letter}: none heard, the ayah has ${vowel(has)}`;
    case "vowel_ins": return `Ḥarakah on ${letter}: heard ${vowel(v)}, the ayah has none (sukūn)`;
    case "short_to_long": return `Vowel on ${letter}: heard long, the ayah has it short`;
    case "long_to_short": return `Vowel on ${letter}: heard short, the ayah has it long`;
    case "cons_sub": return `Letter: heard ${name(v)}, the ayah has ${name(has)}`;
    case "cons_del": return `Letter ${name(has)}: not heard`;
    default: return kind === "sub" ? "Heard differently from the ayah" : "Not heard as the ayah has it";
  }
}

/**
 * Opens the model (the first use downloads it, about 57 MB) and returns a checker.
 *   key          the app's Quran Lab web key
 *   onProgress   (fraction 0..1) while the model downloads
 */
export async function createHarakat({ key, onProgress }) {
  await loadScript(LOADER);
  const client = await globalThis.QuranLab.TajweedClient.create({ key });
  try {
    await client.prefetch({ onProgress: (p) => onProgress && p.bytesTotal && onProgress(p.bytesDone / p.bytesTotal) });
    const model = await client.model();
    const calibration = model.calibration, reference = model.reference;
    // Without the model's calibration or its reference nothing may be judged.
    const canJudge = !!(calibration && reference);
    if (canJudge) await reference.fetch();
    const context = model.defaultContext, name = (id) => model.tokens.name(id);

    const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    let seq = 0;
    const waiting = new Map();
    worker.onmessage = (e) => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); if (w) (e.data.error ? w.rej(new Error(e.data.error)) : w.res(e.data)); };
    worker.onerror = (e) => { for (const w of waiting.values()) w.rej(new Error(e.message || "The feedback engine stopped.")); waiting.clear(); };
    const judge = (job) => new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); worker.postMessage({ id, job }); });

    /**
     * The units of a stretch of recitation as it was read, built from the forms the reference lists for
     * each word: a word before a stop in its stopping form, a word after one in its starting form, and the
     * words on each side of two ayahs read without a stop in their joined forms. The stretch itself begins
     * after a stop and ends on one, wherever in an ayah that is. A word the reciter left out is left out.
     * `list` is every word of the stretch in order; `stops` holds the words a stop follows.
     */
    function unitsAsRead(list, stops) {
      const said = list.filter((x) => !x.omitted), units = [], words = [], lengthening = [];
      let path = 0;
      said.forEach((x, n) => {
        const before = said[n - 1], after = said[n + 1];
        const start = !before || stops.has(before.g) ? "ibtida" : "wasl", end = !after || stops.has(x.g) ? "waqf" : "wasl";
        // Read on across the ayah's boundary: the first word of an ayah from the one before, the last into the next.
        const cross = (start === "wasl" && x.k === 0) || (end === "wasl" && x.lastOfAyah);
        const form = x.w.forms.find((f) => f.wajh == null && f.crossAyah === cross && f.start === start && f.end === end && (end === "wasl" || f.mode === "sukun"));
        const u = form ? form.units : x.w.units;
        if (n) { units.push(BAR); words.push(before.g); }
        // The lengthening entries belong to the word's usual reading: they are kept only where that is what was read.
        const usual = u.length === x.w.units.length && u.every((v, i) => v === x.w.units[i]);
        if (usual) for (const m of x.w.madd) if (m.maddLetter && m.maddClass !== "consonant_length") lengthening.push({ unit: path + m.unit, class: m.maddClass, scoring: m.accepted });
        for (const v of u) { units.push(v); words.push(x.g); }
        path += u.length;
      });
      return { units, words, lengthening };
    }

    /**
     * A take: one stretch of audio going through the model. Pushed as it is recited, it ends by itself when
     * the model has heard `stopMs` of silence after speech: `onEnd` is then called, and `finish()` gives the
     * take's heads. The times are in ms of the take's own audio; -1 until known.
     * A Model has one open Session, so a take must be finished or cancelled before the next is opened.
     */
    function openTake({ stopMs, onEnd } = {}) {
      const t = { heads: null, speechStart: -1, speechEnd: -1, ended: false, pushed: 0 };
      let told = false;
      // The take can be found ended in two ways, in either order: its `ended` event, or a push it refuses.
      const end = (reason) => { t.ended = true; if (!told) { told = true; if (onEnd) onEnd(reason); } };
      t.session = model.session({
        sampleRate: 16000, heads: HEADS, context, ...(stopMs ? { endOnSilenceMs: stopMs } : {}),
        onEvent: (e) => {
          if (e.type === "speechStarted") { if (t.speechStart < 0) t.speechStart = e.atMs; }
          else if (e.type === "speechEnded") t.speechEnd = e.atMs;
          else if (e.type === "ended") end(e.reason);
        },
      });
      t.push = (pcm) => { if (t.ended || !pcm.length) return; try { t.session.push(pcm); t.pushed += pcm.length; } catch { setTimeout(() => end("closed"), 0); t.ended = true; } };
      t.finish = async () => {
        t.ended = true; told = true;
        const h = await t.session.finish();
        t.heads = {};
        for (const n of HEADS) { const x = h.get(n); if (!x) throw new Error("The model did not give " + n + "."); t.heads[n] = { frames: x.frames, classes: x.classes, values: x.values }; }
        return t;
      };
      t.cancel = async () => { t.ended = true; told = true; try { await t.session.cancel(); } catch { /* already ended */ } };
      return t;
    }

    let busy = Promise.resolve();
    /**
     * Check a stretch of recitation, from a stop to a stop: a whole ayah, part of one, or ayahs read one
     * into the next. `ayahs` is, in order, [{ surah, ayah, n, from, to, omit }]: the ayah, how many words
     * the mushaf writes it in, the first and last of them recited (from 1), and those left out. `samples`
     * is the stretch's audio at 16 kHz, or `take` a finished take that heard it. `level` is one of LEVELS;
     * `extra` ({ vowels, letters }, nats) is the reciter's own tuning on top of it, from marks they said
     * were wrong. `voice` ({ class: [evidence of the places heard so far] }) lets the careful level fit the
     * reciter; the result's `voice` is this stretch's, for the caller to keep. `madd` and `qalqalah` add
     * those two checks.
     * Resolves with { flags: [{ surah, ayah, word (the mushaf's, from 1), cls, label }], voice, fitted } or { skipped }.
     */
    function check({ ayahs, samples, take, level = "careful", extra = {}, voice = {}, madd = false, qalqalah = false }) {
      const lv = LEVELS[level] || LEVELS.careful, set = typeof lv === "string" ? lv : "strict";
      // The bar of each class the calibration validated: an absolute value of the fused evidence.
      const sitesCal = calibration ? calibration.json.contexts[context].sites : {}, bars = {}, base0 = {};
      let fitted = 0;
      for (const [cls, c] of Object.entries(sitesCal)) {
        if (c.status !== "validated") continue;
        const more = (isLetter(cls) ? extra.letters : extra.vowels) || 0;
        base0[cls] = c.thresholds.strict;
        if (typeof lv === "string") { bars[cls] = c.thresholds[lv] + more; continue; }
        if (!lv[cls]) continue;
        const [from, margin] = lv[cls], heard = voice[cls] || [];
        if (heard.length >= VOICE.min) {
          const own = median(heard) + (isLetter(cls) ? VOICE.letters : VOICE.vowels);
          // never below the level's own base for the class, nor closer than `floor` to the strict threshold
          const floor = from === "strict" ? c.thresholds.strict + Math.min(margin, isLetter(cls) ? VOICE.floor.letters : VOICE.floor.vowels) : c.thresholds[from];
          bars[cls] = Math.max(floor, c.thresholds.strict + own) + more; fitted++;
        } else bars[cls] = c.thresholds[from] + margin + more;
      }
      const run = async () => {
        if (!canJudge) return { skipped: "This model build has no calibration, so nothing is judged." };
        // Every word of the stretch, with its place: g counts through the whole stretch, m is the mushaf's word.
        const list = [];
        let plain = ayahs.length === 1 && !(ayahs[0].omit || []).length;
        for (const [ai, a] of ayahs.entries()) {
          const ws = await reference.words(a.surah, a.ayah), extra = ws.length - a.n;
          // The reference counts the names of the opening letters (الٓمّٓ) as separate words; the mushaf writes
          // them as its first word. Any other difference in the count is never guessed at.
          if (extra < 0 || (extra > 0 && !(a.ayah === 1 || (a.surah === 42 && a.ayah === 2)))) return { skipped: `${a.surah}:${a.ayah} is counted in ${ws.length} words by the reference and ${a.n} by the mushaf.` };
          const from = a.from ?? 1, to = a.to ?? a.n;
          if (from !== 1 || to !== a.n) plain = false;
          ws.forEach((w, k) => {
            const m = Math.max(1, k + 1 - extra);
            if (m >= from && m <= to) list.push({ ai, k, m, g: list.length, w, lastOfAyah: k === ws.length - 1, omitted: (a.omit || []).includes(m) });
          });
        }
        if (!take) { take = openTake(); try { take.push(samples); await take.finish(); } catch (err) { await take.cancel(); throw err; } }
        const session = take.session, heads = take.heads;
        const report = (outcome) => {
          // Tell the SDK which ayahs this take was, so it runs no search of its own.
          const same = ayahs.every((a) => a.surah === ayahs[0].surah);
          try { session.reportRecited(ayahs[0].surah, ayahs[0].ayah, same ? ayahs[ayahs.length - 1].ayah : ayahs[0].ayah, outcome ? { outcome } : undefined); } catch { /* too late to report: the SDK counts the take itself */ }
        };

        // One ayah recited whole is judged on the reference's own units; anything else on the forms as read.
        const usual = async (stops) => {
          if (plain && !stops.size) {
            const ref = await reference.units(ayahs[0].surah, ayahs[0].ayah), built = unitsAsRead(list, stops);
            // The lengthening entries are placed by the built reading: used only where it is the reference's own.
            const agree = built.units.length === ref.units.length && built.units.every((u, i) => u === ref.units[i]);
            return { units: ref.units, words: ref.words, lengthening: madd && agree ? built.lengthening : [] };
          }
          const r = unitsAsRead(list, stops);
          return madd ? r : { ...r, lengthening: [] };
        };
        const base = { heads, calibration: calibration.json, context, set, bars, base0, optIn: qalqalah ? ["qalqalah"] : [] };
        const first = await usual(new Set());
        const unitCount = first.units.filter((u) => u !== BAR).length;
        if (cost(heads.log_probs.frames, unitCount) > MAX_COST) { report(); return { skipped: "This is too long to check on this device." }; }
        let out = await judge({ ...base, ...first });

        // Where the reciter stopped, or may have: read from how long the gap between two words was.
        const stops = new Set(), breaths = new Set(), lastUnit = new Map(), firstUnit = new Map();
        const index = () => { lastUnit.clear(); firstUnit.clear(); out.path_word.forEach((w, i) => { if (!firstUnit.has(w)) firstUnit.set(w, i); lastUnit.set(w, i); }); };
        index();
        const said = list.filter((x) => !x.omitted);
        for (let n = 0; n + 1 < said.length; n++) {
          const a = out.spans[lastUnit.get(said[n].g)], b = out.spans[firstUnit.get(said[n + 1].g)];
          if (!a || !b) continue;
          if (b[1] - a[2] >= PAUSE_FRAMES) stops.add(said[n].g);
          else if (b[1] - a[2] >= BREATH_FRAMES) breaths.add(said[n].g);
        }
        if (stops.size) { out = await judge({ ...base, ...(await usual(stops)) }); index(); }

        const at = new Map(list.map((x) => [x.g, x])), opening = said[0], final = said[said.length - 1];
        const beside = (g, d) => { const x = at.get(g + d); return x && x.omitted; };
        const lastOf = (s) => s.i + (s.window ? s.window.length : 1) - 1 === lastUnit.get(s.word);
        // At a stop the last vowel of a word is left unsaid, or only hinted at, and a long vowel may be held
        // short: none of that is judged. A long vowel heard where the word has none is not one of those
        // readings (مَعَهَا where the ayah has مَعَهُ), so it is still marked.
        // Strong evidence only (2 nats past strict): the end of a word stopped on trails off into breath.
        const longHeard = (s) => s.edit && s.edit[0] !== "del" && s.edit[2] >= 34 && s.edit[2] <= 36 && s.cls !== "long_to_short" && s.fused - base0[s.cls] >= 2;
        const ending = (s) => lastOf(s) && !longHeard(s);
        /** Places where more than one reading is correct, or the reading is not known well enough to judge. */
        const unsure = (s, kind) => {
          const x = at.get(s.word), opens = s.i === firstUnit.get(s.word);
          if (stops.has(s.word) && (ending(s) || kind === "madd")) return true;        // the ending it stopped on
          if (stops.has(s.word - 1) && opens) return true;                              // the beginning it started again with
          if (breaths.has(s.word) && ending(s) && s.cls === "vowel_del") return true;   // a last vowel left unsaid before a short gap
          if (x === final && !x.lastOfAyah && (ending(s) || kind === "madd")) return true;   // the stretch ended inside an ayah: the ending stopped on
          if (x === opening && x.k > 0 && opens) return true;                           // and began inside one: the beginning started with
          if (x.lastOfAyah && x !== final && !stops.has(s.word)) return true;           // an ayah's last word read on into the next
          if (x.k === 0 && x.ai > 0 && !stops.has(s.word - 1) && opens) return true;    // and the next ayah's first sound
          return beside(s.word, -1) || beside(s.word, 1);                               // next to a word that was left out
        };
        const flags = [];
        const add = (s, cls, label) => { const x = at.get(s.word), a = ayahs[x.ai]; flags.push({ surah: a.surah, ayah: a.ayah, word: x.m, cls, label, group: isLetter(cls) ? "letters" : cls === "madd" || cls === "qalqalah" ? null : "vowels", beyond: s.beyond ?? null }); };
        for (const s of out.sites) if (!unsure(s, "site")) add(s, s.cls, describe(s, name));
        for (const m of out.madd) if (!unsure(m, "madd")) add(m, "madd", `Madd on ${name(out.path[m.i - 1])}: held for about ${m.count} counts, the ayah has ${m.scoring.length > 1 ? m.scoring[0] + " to " + m.scoring[m.scoring.length - 1] : m.scoring[0]}`);
        for (const q of out.qalqalah) if (!unsure(q, "qalqalah")) add(q, "qalqalah", `Qalqalah on ${name(out.path[q.i])}: the bounce was not heard (this check is not validated yet)`);
        report(flags.length ? { correct: false, mistakes: flags.length, rules: [...new Set(flags.map((f) => f.cls))] } : { correct: true });
        return { flags, checked: out.checked, stops: stops.size, voice: out.voice, fitted: fitted > 0 };
      };
      if (take) return run();                 // already heard: judging needs no Session
      const next = busy.then(run, run);       // one take at a time: a Model has one open Session
      busy = next.catch(() => {});
      return next;
    }

    return {
      canJudge, check, openTake,
      /** For development: the units built from the forms, to compare with the reference's own. */
      _units: async (surah, ayah) => { const ws = await reference.words(surah, ayah); const l = ws.map((w, k) => ({ ai: 0, k, m: k + 1, g: k, w, lastOfAyah: k === ws.length - 1, omitted: false })); return { built: unitsAsRead(l, new Set()), ref: await reference.units(surah, ayah) }; },
      model: { id: model.id, version: model.version, context, calibration: calibration ? calibration.sha256 : null },
      diagnose: () => client.diagnose(),
      /** For the live check and development: play a sample clip of the model and return the engine's raw input. */
      _dev: { model, client, HEADS },
      async close() { worker.terminate(); try { await model.close(); } catch { /* closing */ } await client.close(); },
    };
  } catch (err) {
    try { await client.close(); } catch { /* never opened */ }
    throw err;
  }
}
