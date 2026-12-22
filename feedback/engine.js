/* The feedback engine for Quran Lab's TajweedFormer, as documented at https://sdk.quranlab.ai/docs/engine.
 *
 * The SDK hears a recitation and reports what it heard; it judges nothing. This module is the app's own
 * judge: the one computation the model's thresholds were fitted for. It reads a whole take after it has
 * ended (one ayah, from its start to its stop) and says, place by place, what the model heard against
 * what the ayah has. Every threshold comes from the loaded model's calibration; none is written here.
 *
 * tools/test_engine.mjs proves this file against Quran Lab's published engine vectors. Read the docs page
 * before changing anything here, and keep that test passing.
 */

const NEG = -Infinity;
const BLANK = 0, BAR = 1;
const isCons = (u) => u >= 2 && u <= 29;        // the 28 consonants
const isConsGroup = (u) => u >= 2 && u <= 30;   // consonants and the ikhfa nasal: one substitution group
const isVowel = (u) => u >= 31 && u <= 36;
const isShort = (u) => u >= 31 && u <= 33;
const QALQALAH = new Set([3, 6, 9, 17, 22]);

function logadd(a, b) {
  if (a === NEG) return b;
  if (b === NEG) return a;
  return a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b));
}

/** A head's values as doubles, row by row. `foldBar` merges the word bar into blank (the early head's preparation). */
function rows(head, foldBar) {
  const { frames: T, classes: C } = head, y = new Float64Array(T * C);
  for (let i = 0; i < y.length; i++) y[i] = head.values[i];
  if (foldBar) for (let t = 0; t < T; t++) { y[t * C + BLANK] = logadd(y[t * C + BLANK], y[t * C + BAR]); y[t * C + BAR] = NEG; }
  return { y, T, C };
}

// A long ayah is computed in a band: per frame, only the states near the best path are kept. A short
// one (every vector case among them) keeps every state, which is exact.
const BAND_ABOVE = 400000;   // frames x states
const BAND_HALF = 96;        // states kept on each side of the best path: about 48 units, many seconds of recitation

/** The best path's state at every frame, to centre the band on. */
function bestStates(h, P, S) {
  const { y, T, C } = h, lab = (j) => (j & 1 ? P[(j - 1) >> 1] : BLANK);
  const back = new Int8Array(T * S);
  let prev = new Float64Array(S).fill(NEG), cur = new Float64Array(S);
  prev[0] = y[BLANK];
  if (S > 1) prev[1] = y[P[0]];
  for (let t = 1; t < T; t++) {
    const r = t * C;
    for (let j = 0; j < S; j++) {
      let v = prev[j], from = 0;
      if (j > 0 && prev[j - 1] > v) { v = prev[j - 1]; from = 1; }
      if ((j & 1) && j > 1 && P[(j - 1) >> 1] !== P[(j - 3) >> 1] && prev[j - 2] > v) { v = prev[j - 2]; from = 2; }
      cur[j] = v === NEG ? NEG : v + y[r + lab(j)];
      back[t * S + j] = from;
    }
    const swap = prev; prev = cur; cur = swap;
  }
  const at = new Int32Array(T);
  let j = S > 1 && prev[S - 2] > prev[S - 1] ? S - 2 : S - 1;
  for (let t = T - 1; t >= 0; t--) { at[t] = j; j -= back[t * S + j]; }
  return at;
}

/**
 * The CTC forward and backward variables of the path P on one head: alpha(t, j) is the likelihood of the
 * first t + 1 frames ending in state j, beta(t, j) that of the frames after t starting from state j.
 * States: blank, unit 0, blank, unit 1, ..., blank (2U + 1 of them).
 */
function tables(h, P, centre, half = BAND_HALF) {
  const { y, T, C } = h, U = P.length, S = 2 * U + 1;
  const banded = !!centre, W = banded ? Math.min(S, 2 * half + 1) : S;
  const lo = new Int32Array(T);
  if (banded) for (let t = 0; t < T; t++) lo[t] = Math.min(Math.max(centre[t] - half, 0), S - W);
  const av = new Float64Array(T * W).fill(NEG), bv = new Float64Array(T * W).fill(NEG);
  const alpha = (t, j) => { const k = j - lo[t]; return k < 0 || k >= W ? NEG : av[t * W + k]; };
  const beta = (t, j) => { const k = j - lo[t]; return k < 0 || k >= W ? NEG : bv[t * W + k]; };
  const lab = (j) => (j & 1 ? P[(j - 1) >> 1] : BLANK);
  if (T) {
    if (lo[0] === 0) { av[0] = y[BLANK]; if (U && W > 1) av[1] = y[P[0]]; }
    for (let t = 1; t < T; t++) {
      const r = t * C, base = t * W - lo[t];
      for (let j = lo[t]; j < lo[t] + W; j++) {
        let v = alpha(t - 1, j);
        if (j > 0) v = logadd(v, alpha(t - 1, j - 1));
        if ((j & 1) && j > 1 && P[(j - 1) >> 1] !== P[(j - 3) >> 1]) v = logadd(v, alpha(t - 1, j - 2));
        av[base + j] = v === NEG ? NEG : v + y[r + lab(j)];
      }
    }
    const end = (T - 1) * W - lo[T - 1];
    if (S - 1 - lo[T - 1] < W) bv[end + S - 1] = 0;
    if (U && S - 2 >= lo[T - 1]) bv[end + S - 2] = 0;
    for (let t = T - 2; t >= 0; t--) {
      const r = (t + 1) * C, base = t * W - lo[t];
      for (let j = lo[t]; j < lo[t] + W; j++) {
        let v = beta(t + 1, j) + y[r + lab(j)];
        if (j + 1 < S) v = logadd(v, beta(t + 1, j + 1) + y[r + lab(j + 1)]);
        if ((j & 1) && j + 2 < S && P[(j - 1) >> 1] !== P[(j + 1) >> 1]) v = logadd(v, beta(t + 1, j + 2) + y[r + lab(j + 2)]);
        bv[base + j] = v;
      }
    }
  }
  // The frames at which each state is inside the band: an alternative is computed over its own frames only.
  const first = new Int32Array(S).fill(T), last = new Int32Array(S).fill(-1);
  for (let t = 0; t < T; t++) for (let j = lo[t]; j < lo[t] + W; j++) { if (first[j] > t) first[j] = t; last[j] = t; }
  const ll = T ? logadd(alpha(T - 1, S - 1), U ? alpha(T - 1, S - 2) : NEG) : NEG;
  return { ...h, P, U, S, alpha, beta, first, last, ll };
}

/**
 * The likelihood of P with its units s..e-1 replaced by W. Only the window changes, so this joins P's
 * forward variables before it, a short forward over W, and P's backward variables after it.
 * Exact when every state is kept: tools/test_engine.mjs checks it against a full forward.
 */
function altLL(tb, s, e, W) {
  const { y, T, C, P, U, alpha, beta, first, last } = tb, m = W.length;
  if (!T || (m === 0 && s === 0 && e === U)) return NEG;
  const next = e < U ? P[e] : -1;
  // Leaving the changed part at frame t: into the blank after it, or straight into the next unit.
  const cross = (t, from) => {
    const r = t * C;
    let v = y[r + BLANK] + beta(t, 2 * e);
    if (next >= 0 && from !== next) v = logadd(v, y[r + next] + beta(t, 2 * e + 1));
    return v;
  };
  // Outside these frames the states on either side of the window are outside the band, and add nothing.
  const t0 = s === 0 ? 0 : first[2 * s - 1], t1 = Math.min(T - 1, Math.max(last[2 * e], next >= 0 ? last[2 * e + 1] : -1));
  let total = NEG;
  if (m === 0) {
    if (s === 0) return logadd(y[BLANK] + beta(0, 2 * e), y[next] + beta(0, 2 * e + 1));
    const before = P[s - 1];
    for (let t = t0; t < T - 1 && t < t1; t++) { const a = alpha(t, 2 * s - 1); if (a !== NEG) total = logadd(total, a + cross(t + 1, before)); }
    if (e === U) total = logadd(total, alpha(T - 1, 2 * s - 1));
    return total;
  }
  const K = 2 * m - 1, tail = W[m - 1];
  let prev = new Float64Array(K).fill(NEG), cur = new Float64Array(K);
  if (s === 0) prev[0] = y[W[0]];
  const skipIn = s > 0 && P[s - 1] !== W[0];
  for (let t = t0; t <= t1; t++) {
    if (t > 0) {
      const r = t * C;
      for (let k = 0; k < K; k++) {
        let v = t === t0 ? NEG : prev[k];
        if (t !== t0) {
          if (k > 0) v = logadd(v, prev[k - 1]);
          if (!(k & 1) && k >= 2 && W[k >> 1] !== W[(k >> 1) - 1]) v = logadd(v, prev[k - 2]);
        }
        if (k === 0) {
          v = logadd(v, alpha(t - 1, 2 * s));
          if (skipIn) v = logadd(v, alpha(t - 1, 2 * s - 1));
        }
        cur[k] = v === NEG ? NEG : v + y[r + (k & 1 ? BLANK : W[k >> 1])];
      }
      const swap = prev; prev = cur; cur = swap;
    }
    const end = prev[K - 1];
    if (end === NEG) continue;
    if (t < T - 1) total = logadd(total, end + cross(t + 1, tail));
    else if (e === U) total = logadd(total, end);
  }
  return total;
}

/** A plain full forward of a unit sequence, for checking altLL. */
export function fullLL(head, units, foldBar) { return tables(rows(head, foldBar), units).ll; }

/** Every single edit of the window `win`, in the documented order, with its class and a label for reading. */
function alternatives(win) {
  const out = [];
  win.forEach((u, pos) => {
    const [lo, hi] = isVowel(u) ? [31, 36] : [2, 30];
    for (let v = lo; v <= hi; v++) {
      if (v === u) continue;
      const w = win.slice(); w[pos] = v;
      let cls;
      if (isVowel(u)) cls = Math.abs(v - u) === 3 ? (isShort(u) ? "short_to_long" : "long_to_short") : "vowel_sub";
      else cls = "cons_sub";
      out.push({ w, cls, edit: ["sub", pos, v] });
    }
    out.push({ w: win.filter((_, k) => k !== pos), cls: isVowel(u) ? "vowel_del" : "cons_del", edit: ["del", pos] });
    if (isConsGroup(u) && !isVowel(win[pos + 1])) {
      for (let v = 31; v <= 36; v++) out.push({ w: [...win.slice(0, pos + 1), v, ...win.slice(pos + 1)], cls: "vowel_ins", edit: ["ins", pos, v] });
    }
  });
  return out;
}

const clip = (x, [lo, hi]) => Math.min(hi, Math.max(lo, x));

/** The fused evidence for one alternative: how much better it explains the take than what the ayah has. */
function evidence(A, B, s, e, alt, fusion) {
  const llrA = altLL(A, s, e, alt.w) - A.ll, llrB = altLL(B, s, e, alt.w) - B.ll;
  const a = fusion.a[alt.cls] ?? fusion.a.default;
  let fused = a * llrA + (1 - a) * llrB;
  if (Number.isNaN(fused)) fused = -30;
  const fix = (x) => clip(Number.isNaN(x) ? -30 : x, fusion.clip);
  return { llrA: fix(llrA), llrB: fix(llrB), fused: clip(fused, fusion.clip) };
}

/** Does a check's status let it show? `validated` always; the others only where it was chosen; `off` never. */
function shows(status, name, optIn) {
  if (status === "validated") return true;
  if (status === "off" || status == null) return false;
  return optIn.includes(name);
}

/** The best path of the units through the timing head: each unit's frames, [first, one past the last]. */
function spans(timing, P, wordOf) {
  const { frames: T, classes: C, values } = timing;
  const st = [BLANK];                    // a blank, the units of a word, a blank, the next word, ..., a blank
  const unitState = [];
  for (let i = 0; i < P.length; i++) {
    if (i > 0 && wordOf[i] !== wordOf[i - 1]) st.push(BLANK);
    unitState.push(st.length); st.push(P[i]);
  }
  st.push(BLANK);
  const isBlankState = st.map((u, k) => !unitState.includes(k));
  const N = st.length, back = new Int8Array(T * N);
  let prev = new Float64Array(N).fill(NEG), cur = new Float64Array(N);
  prev[0] = values[st[0]];
  if (N > 1) prev[1] = values[st[1]];
  for (let t = 1; t < T; t++) {
    const r = t * C;
    for (let k = 0; k < N; k++) {
      let best = prev[k], from = 0;                                   // staying comes first on a tie
      if (k > 0 && prev[k - 1] > best) { best = prev[k - 1]; from = 1; }
      if (k > 1 && isBlankState[k - 1] && !isBlankState[k] && prev[k - 2] > best) { best = prev[k - 2]; from = 2; }
      cur[k] = best === NEG ? NEG : best + values[r + st[k]];
      back[t * N + k] = from;
    }
    const swap = prev; prev = cur; cur = swap;
  }
  let k = N - 1;
  if (N > 1 && prev[N - 2] > prev[N - 1]) k = N - 2;                  // of the two ends, the last blank wins a tie
  const first = new Int32Array(N).fill(-1), last = new Int32Array(N).fill(-1);
  for (let t = T - 1; t >= 0; t--) {
    if (last[k] < 0) last[k] = t;
    first[k] = t;
    k -= back[t * N + k];
  }
  return unitState.map((s, i) => [i, first[s], last[s] + 1]);
}

function median(xs) {
  const s = xs.slice().sort((a, b) => a - b), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

/**
 * Judge one take.
 *
 *   heads        the take's heads from session.finish(): log_probs, inter1_log_probs, timing_log_probs,
 *                attr_qalqalah and gem, each { frames, classes, values }
 *   calibration  the loaded model's calibration, parsed (model.calibration.json)
 *   context      the context the take ran in
 *   units, words the ayah's expected units with the word bars, and each unit's word (model.reference)
 *   lengthening  [{ unit, class, scoring }] and geminate [unit], by position in the units without the bars
 *   set          the threshold set: "strict" unless the learner chose another
 *   optIn        checks chosen beyond the validated ones, by name
 *   wordSet      the per-word set: "strict" by default
 *   perWord      false leaves the per-word readout out (it is the slow part on a long ayah)
 *
 * Returns every value the docs name, whatever its status; `flagged` and `site_class` say what may show.
 */
export function judge({ heads, calibration, context, units, words, lengthening = [], geminate = [], set = "strict", optIn = [], wordSet = "strict", perWord = true, sets, band }) {
  const cal = calibration, ctx = cal.contexts[context];
  if (!ctx) throw new Error("No calibration for context " + context);
  const P = [], wordOf = [];
  units.forEach((u, i) => { if (u !== BAR) { P.push(u); wordOf.push(words[i]); } });
  const U = P.length, fusion = ctx.fusion;
  const siteSets = sets?.sites ?? [set], lenSets = sets?.lengthening ?? [set], wordSets = sets?.word ?? [wordSet];
  const hA = rows(heads.log_probs, false), hB = rows(heads.inter1_log_probs, true);
  // `band` is for the test, which forces a narrow band on short takes to measure what a band costs.
  const centre = (band ? true : hA.T * (2 * U + 1) > BAND_ABOVE) ? bestStates(hA, P, 2 * U + 1) : null;
  const A = tables(hA, P, centre, band), B = tables(hB, P, centre, band);

  // The sites: each consonant with the vowel after it, and the best alternative of every class there.
  const sites = [];
  for (let i = 0; i < U; i++) {
    if (!isCons(P[i])) continue;
    const e = isVowel(P[i + 1]) ? i + 2 : i + 1, win = P.slice(i, e), classes = {};
    for (const alt of alternatives(win)) {
      const ev = evidence(A, B, i, e, alt, fusion), best = classes[alt.cls];
      if (!best || ev.fused > best.fused) classes[alt.cls] = { alternative: alt.w, edit: alt.edit, llr_log_probs: ev.llrA, llr_inter1: ev.llrB, fused: ev.fused };
    }
    const flagged = {}, site_class = {};
    for (const s of siteSets) {
      flagged[s] = cal.classes.filter((c) => classes[c] && ctx.sites[c] && shows(ctx.sites[c].status, c, optIn) && classes[c].fused > ctx.sites[c].thresholds[s]);
      let top = null;
      for (const c of flagged[s]) if (top === null || classes[c].fused > classes[top].fused) top = c;
      site_class[s] = top;
    }
    sites.push({ i, window: win, word: wordOf[i], classes, flagged, site_class });
  }

  // The per-word readout: the best single edit anywhere in the word.
  const wordsOut = [];
  if (perWord && ctx.word) {
    for (let s = 0; s < U;) {
      let e = s; while (e < U && wordOf[e] === wordOf[s]) e++;
      const win = P.slice(s, e);
      let best = null;
      for (const alt of alternatives(win)) {
        if (!alt.w.length) continue;
        const ev = evidence(A, B, s, e, alt, fusion);
        if (!best || ev.fused > best.fused) best = { fused: ev.fused, edit: alt.edit, class: alt.cls, alternative: alt.w };
      }
      const flagged = {};
      for (const w of wordSets) {
        const tau = Math.max(ctx.word.presets[w].tau, ctx.word.floor);
        flagged[w] = !!best && shows(ctx.word.status, "word", optIn) && best.fused >= tau;
      }
      wordsOut.push({ word: wordOf[s], from: s, to: e, ...best, flagged });
      s = e;
    }
  }

  // How long each sound was held.
  const sp = spans(heads.timing_log_probs, P, wordOf), len = (i) => sp[i][2] - sp[i][1];
  const shorts = P.map((u, i) => (isShort(u) ? len(i) : -1)).filter((x) => x >= 0);
  const med = shorts.length >= (ctx.madd?.min_short_vowels ?? Infinity) ? median(shorts) : null;

  // Lengthening: the long vowel's span against the take's own short vowels.
  const byUnit = new Map(lengthening.map((l) => [l.unit, l]));
  const lastWord = U ? wordOf[U - 1] : -1, items = [];
  for (let i = 0; i < U; i++) {
    if (P[i] < 34 || P[i] > 36) continue;
    const entry = byUnit.get(i);
    let cls = entry?.class, scoring = entry?.scoring, aared = false;
    // The last word is read with its stop: a long vowel before one closing consonant may be held 2, 4 or 6.
    if (wordOf[i] === lastWord && i === U - 2 && isCons(P[i + 1]) && (!entry || cls === "fixed2")) { cls = "free"; scoring = [2, 4, 6]; aared = true; }
    if (!cls) continue;
    const ratio = med ? len(i) / med : null, count = {}, flagged = {};
    for (const s of lenSets) {
      const cuts = ctx.madd.preset_cuts?.[s]?.[cls] ?? ctx.madd.cuts[cls] ?? ctx.madd.preset_cuts?.[s]?.free ?? ctx.madd.cuts.free;
      const c24 = cuts["2|4"], c46 = cuts["4|6"] > c24 ? cuts["4|6"] : c24;
      count[s] = ratio === null ? null : ratio < c24 ? 2 : ratio < c46 ? 4 : 6;
      let may = shows(ctx.madd.status, "madd", optIn);
      if (cls === "lazim") may = may && shows(ctx.madd.cuts.lazim?.status ?? "validated", "lazim", optIn);
      flagged[s] = may && count[s] !== null && !scoring.includes(count[s]);
    }
    items.push({ i, class: cls, scoring, aared_at_stop: aared, ratio, count, flagged });
  }

  // Qalqalah: the bounce right after one of its five letters when no vowel follows.
  const q = heads.attr_qalqalah, qal = [];
  for (let i = 0; i < U; i++) {
    if (!QALQALAH.has(P[i]) || isVowel(P[i + 1])) continue;
    const from = sp[i][2] + 2, to = Math.min(from + 12, q.frames);
    let p = null;
    if (from < q.frames) { p = 0; for (let t = from; t < to; t++) p += q.values[t * q.classes + 1] + q.values[t * q.classes + 2]; p /= to - from; }
    const flagged = {};
    for (const s of lenSets) flagged[s] = p !== null && shows(ctx.qalqalah.status, "qalqalah", optIn) && p < (ctx.qalqalah.preset_tau?.[s] ?? ctx.qalqalah.tau);
    qal.push({ i, p_burst: p, flagged });
  }

  // Gemination: whether a doubled letter was held.
  const g = heads.gem, gemOut = [];
  for (const i of geminate) {
    const from = sp[i][1], to = Math.max(sp[i][2], from + 1);
    let p = 0; for (let t = from; t < to; t++) p += g.values[t * g.classes + 1];
    p /= to - from;
    const flagged = {};
    for (const s of lenSets) flagged[s] = shows(ctx.gemination.status, "gemination", optIn) && p < (ctx.gemination.preset_tau?.[s] ?? ctx.gemination.tau);
    gemOut.push({ i, p_held: p, flagged });
  }

  return { path: P, path_word: wordOf, ll: { log_probs: A.ll, inter1: B.ll }, sites, words: wordsOut, spans: sp, madd: { short_vowel_median_frames: med, items }, qalqalah: qal, gemination: gemOut };
}

/** How many states a take needs: the caller skips an ayah too long for the device before judging it. */
export const cost = (frames, unitCount) => frames * Math.min(2 * unitCount + 1, 2 * BAND_HALF + 1);

