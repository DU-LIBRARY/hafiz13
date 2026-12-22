/* Ḥarakāt and letter check with Quran Lab's TajweedFormer (https://sdk.quranlab.ai).
 *
 * The SDK hears: audio in, what the model heard out, on this device. It judges nothing. The judging is
 * the documented engine in ./engine.js, run on one whole ayah after it has been recited, never on live
 * audio. A flag says what was heard against what the ayah has; it is not a ruling on anyone's recitation.
 *
 * Read https://sdk.quranlab.ai/skills/quranlab-sdk/ref/engine.md before changing how anything is judged.
 */
const LOADER = "https://web.quranlab.ai/4/loader.js";
const HEADS = ["log_probs", "inter1_log_probs", "timing_log_probs", "attr_qalqalah", "gem"];
const BAR = 1;
// Half a second of the timing head with no sound between two words: the reciter stopped. Shorter gaps
// are not stops: the closure of a doubled or heavy letter at the start of a word is silent for a third of a second.
const PAUSE_FRAMES = 25;
const BREATH_FRAMES = 10;           // a fifth of a second: perhaps a short stop, where dropping the last vowel is correct
const MAX_COST = 6e6;               // frames x states: beyond this an ayah is too long to judge on a phone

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

    /** The ayah's units as it was read: a word before a stop in its stopping form, a word after one in its starting form. */
    function unitsWithStops(wordsRef, stopAfter) {
      const units = [], words = [];
      wordsRef.forEach((w, k) => {
        const last = k === wordsRef.length - 1, start = k === 0 || stopAfter.has(k - 1) ? "ibtida" : "wasl", end = last || stopAfter.has(k) ? "waqf" : "wasl";
        const form = w.forms.find((f) => !f.crossAyah && f.wajh == null && f.start === start && f.end === end && (end === "wasl" || f.mode === "sukun"));
        if (k) { units.push(BAR); words.push(k - 1); }
        for (const u of form ? form.units : w.units) { units.push(u); words.push(k); }
      });
      return { units, words };
    }

    let busy = Promise.resolve();
    /**
     * Check one ayah. `samples` is the whole ayah at 16 kHz, from its first word to its stop.
     * Resolves with { flags: [{ word, cls, label }], checked } or { skipped: reason }.
     */
    function check({ surah, ayah, samples, set = "strict" }) {
      const run = async () => {
        if (!canJudge) return { skipped: "This model build has no calibration, so nothing is judged." };
        const ref = await reference.units(surah, ayah);
        const session = model.session({ sampleRate: 16000, heads: HEADS, context });
        let heads;
        try {
          session.push(samples);
          const h = await session.finish();
          heads = {};
          for (const n of HEADS) { const x = h.get(n); if (!x) return { skipped: "The model did not give " + n + "." }; heads[n] = { frames: x.frames, classes: x.classes, values: x.values }; }
        } catch (err) { try { await session.cancel(); } catch { /* already ended */ } throw err; }
        const unitCount = ref.units.filter((u) => u !== BAR).length;
        if (heads.log_probs.frames * (2 * unitCount + 1) > MAX_COST) { session.reportRecited(surah, ayah, ayah); return { skipped: "This ayah is too long to check on this device." }; }

        const job = { heads, calibration: calibration.json, context, units: ref.units, words: ref.words, set };
        let out = await judge(job);
        // Where the reciter stopped inside the ayah, the words on each side are read in their stopping and
        // starting forms, which the reference lists: judge that reading, as the fit read the closest correct one.
        const stops = new Set(), breaths = new Set(), lastOfWord = new Map(), firstOfWord = new Map();
        out.path_word.forEach((w, i) => { if (!firstOfWord.has(w)) firstOfWord.set(w, i); lastOfWord.set(w, i); });
        for (let w = 0; w + 1 < ref.wordCount; w++) {
          const a = out.spans[lastOfWord.get(w)], b = out.spans[firstOfWord.get(w + 1)];
          if (!a || !b) continue;
          if (b[1] - a[2] >= PAUSE_FRAMES) stops.add(w);
          else if (b[1] - a[2] >= BREATH_FRAMES) breaths.add(w);
        }
        if (stops.size) {
          const wordsRef = await reference.words(surah, ayah);
          out = await judge({ ...job, ...unitsWithStops(wordsRef, stops) });
        }
        // Around a stop more than one reading is correct, so a word is not flagged at the ending it stopped
        // on, nor the next word at the beginning it started again with.
        const lastUnit = new Map(), firstUnit = new Map();
        out.path_word.forEach((w, i) => { if (!firstUnit.has(w)) firstUnit.set(w, i); lastUnit.set(w, i); });
        const ending = (s) => s.i + s.window.length - 1 === lastUnit.get(s.word);
        const atStop = (s) => (stops.has(s.word) && ending(s)) || (stops.has(s.word - 1) && s.i === firstUnit.get(s.word))
          || (breaths.has(s.word) && ending(s) && s.cls === "vowel_del");   // a last vowel left unsaid before a short gap
        const flags = out.sites.filter((s) => !atStop(s)).map((s) => ({ word: s.word, cls: s.cls, label: describe(s, name) }));
        // Tell the SDK which ayah this take was, with the app's own judgement, so it runs no search of its own.
        session.reportRecited(surah, ayah, ayah, { outcome: flags.length ? { correct: false, mistakes: flags.length, rules: [...new Set(flags.map((f) => f.cls))] } : { correct: true } });
        return { flags, checked: out.checked, wordCount: ref.wordCount, stops: stops.size };
      };
      const next = busy.then(run, run);      // one take at a time: a Model has one open Session
      busy = next.catch(() => {});
      return next;
    }

    return {
      canJudge, check,
      wordCount: async (surah, ayah) => (await reference.units(surah, ayah)).wordCount,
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
