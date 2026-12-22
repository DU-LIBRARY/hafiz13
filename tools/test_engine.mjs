// Proves feedback/engine.js against Quran Lab's engine vectors (https://sdk.quranlab.ai/docs/engine,
// "Prove it: the vectors"). Run:  node tools/test_engine.mjs
// Every number must match within the file's tolerance and every flag exactly. A failure is a fault in
// the engine, never in the vectors: do not loosen the tolerance.
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { judge, fullLL } from "../feedback/engine.js";

const dir = new URL("../feedback/vectors/", import.meta.url);
// The vector files, by calibration, with the SHA-256 the index at sdk.quranlab.ai/engine-vectors/index.json gives.
const KNOWN = { "747b7b4cff040efbd46b2ef709f9344c35771b109a4ca1bee1e52b65a5bd991c": "b4a4f6b9b78cfd11d91009ef5f953de97adba03f8f4eae6c1860ba2d337199a2" };

let failures = 0, checked = 0, worstBand = 0;
const fail = (id, what) => { failures++; if (failures <= 40) console.log("FAIL", id, what); };
const near = (id, what, got, want, tol) => {
  checked++;
  if (want === null || got === null) { if (want !== got) fail(id, `${what}: got ${got}, want ${want}`); return; }
  if (!(Math.abs(got - want) <= tol)) fail(id, `${what}: got ${got}, want ${want}`);
};
const same = (id, what, got, want) => { checked++; if (JSON.stringify(got) !== JSON.stringify(want)) fail(id, `${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); };

function decodeHeads(h) {
  const out = {};
  for (const [name, v] of Object.entries(h)) {
    const buf = Buffer.from(v.float32le_base64, "base64");
    out[name] = { frames: v.frames, classes: v.classes, values: new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4) };
  }
  return out;
}
function setPath(obj, path, value) {
  const keys = path.split(".");
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k];
  o[keys.at(-1)] = value;
}

for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  const text = readFileSync(new URL(file, dir));
  const sha = createHash("sha256").update(text).digest("hex"), calSha = file.replace(".json", "");
  if (KNOWN[calSha] !== sha) { fail(file, "the file's SHA-256 is not the one the index gives"); continue; }
  const vec = JSON.parse(text), tol = vec.tolerance, byId = new Map(vec.cases.map((c) => [c.id, c]));
  let cases = 0;
  for (const c of vec.cases) {
    const src = c.heads ? c : c.heads_from ? byId.get(c.heads_from) : null;
    if (!src) continue;                       // a case for the live check only
    cases++;
    const calibration = JSON.parse(vec.calibration);
    for (const [path, value] of Object.entries(c.calibration_changes || {})) setPath(calibration, path, value);
    const heads = decodeHeads(src.heads);
    const out = judge({ heads, calibration, context: c.context, units: c.input.units, words: c.input.words, lengthening: c.input.lengthening, geminate: c.input.geminate, optIn: c.opt_in || [], sets: vec.presets });

    same(c.id, "path", out.path, c.path);
    same(c.id, "path_word", out.path_word, c.path_word);
    same(c.id, "site count", out.sites.length, c.sites.length);
    c.sites.forEach((want, n) => {
      const got = out.sites[n];
      if (!got) return;
      same(c.id, `site ${n} i`, got.i, want.i); same(c.id, `site ${n} window`, got.window, want.window); same(c.id, `site ${n} word`, got.word, want.word);
      same(c.id, `site ${n} classes`, Object.keys(got.classes).sort(), Object.keys(want.classes).sort());
      for (const [cls, w] of Object.entries(want.classes)) {
        const g = got.classes[cls];
        if (!g) continue;
        same(c.id, `site ${n} ${cls} alternative`, g.alternative, w.alternative);
        near(c.id, `site ${n} ${cls} llr_log_probs`, g.llr_log_probs, w.llr_log_probs, tol.llr);
        near(c.id, `site ${n} ${cls} llr_inter1`, g.llr_inter1, w.llr_inter1, tol.llr);
        near(c.id, `site ${n} ${cls} fused`, g.fused, w.fused, tol.llr);
      }
      for (const set of vec.presets.sites) {
        same(c.id, `site ${n} flagged ${set}`, got.flagged[set], want.flagged[set].classes);
        same(c.id, `site ${n} site_class ${set}`, got.site_class[set], want.flagged[set].site_class);
      }
    });
    for (const set of vec.presets.sites) {
      same(c.id, `must_flag ${set}`, out.sites.filter((s) => s.site_class[set]).map((s) => [s.i, s.site_class[set]]), c.must_flag[set]);
    }
    same(c.id, "word count", out.words.length, c.words.length);
    c.words.forEach((want, n) => {
      const got = out.words[n];
      if (!got) return;
      near(c.id, `word ${n} fused`, got.fused, want.fused, tol.llr);
      same(c.id, `word ${n} class`, got.class, want.class);
      same(c.id, `word ${n} label`, got.edit.slice(0, 2).join(""), want.label.split(":")[0]);
      for (const set of vec.presets.word) same(c.id, `word ${n} flagged ${set}`, got.flagged[set], want.flagged[set]);
    });
    same(c.id, "spans", out.spans, c.spans);
    near(c.id, "short vowel median", out.madd.short_vowel_median_frames, c.madd.short_vowel_median_frames, tol.ratio);
    same(c.id, "madd count", out.madd.items.length, c.madd.items.length);
    c.madd.items.forEach((want, n) => {
      const got = out.madd.items[n];
      if (!got) return;
      same(c.id, `madd ${n}`, [got.i, got.class, got.scoring, got.aared_at_stop], [want.i, want.class, want.scoring, want.aared_at_stop]);
      near(c.id, `madd ${n} ratio`, got.ratio, want.ratio, tol.ratio);
      same(c.id, `madd ${n} count`, got.count, want.count); same(c.id, `madd ${n} flagged`, got.flagged, want.flagged);
    });
    same(c.id, "qalqalah count", out.qalqalah.length, c.qalqalah.length);
    c.qalqalah.forEach((want, n) => { const got = out.qalqalah[n]; if (!got) return; same(c.id, `qalqalah ${n} i`, got.i, want.i); near(c.id, `qalqalah ${n} p_burst`, got.p_burst, want.p_burst, tol.probability); same(c.id, `qalqalah ${n} flagged`, got.flagged, want.flagged); });
    same(c.id, "gemination count", out.gemination.length, c.gemination.length);
    c.gemination.forEach((want, n) => { const got = out.gemination[n]; if (!got) return; same(c.id, `gemination ${n} i`, got.i, want.i); near(c.id, `gemination ${n} p_held`, got.p_held, want.p_held, tol.probability); same(c.id, `gemination ${n} flagged`, got.flagged, want.flagged); });

    // A long ayah is computed in a band of states around the best path. Forced here on a short take, at
    // a sixth of the width the engine uses, it must change no flag and no value by more than the tolerance.
    if (c.heads) {
      const narrow = judge({ heads, calibration, context: c.context, units: c.input.units, words: c.input.words, lengthening: c.input.lengthening, geminate: c.input.geminate, optIn: c.opt_in || [], sets: vec.presets, band: 16 });
      out.sites.forEach((site, n) => {
        for (const [cls, g] of Object.entries(site.classes)) { const d = Math.abs(narrow.sites[n].classes[cls].fused - g.fused); worstBand = Math.max(worstBand, d); near(c.id, `band, site ${n} ${cls}`, narrow.sites[n].classes[cls].fused, g.fused, tol.llr); }
        same(c.id, `band, site ${n} flags`, narrow.sites[n].site_class, site.site_class);
      });
      out.words.forEach((w, n) => near(c.id, `band, word ${n}`, narrow.words[n].fused, w.fused, tol.llr));
    }

    // The fast likelihood of an alternative must equal a plain full forward of the changed sequence.
    if (c.heads) {
      for (const s of out.sites.slice(0, 6)) for (const [cls, g] of Object.entries(s.classes)) {
        const e = s.i + s.window.length, alt = [...out.path.slice(0, s.i), ...g.alternative, ...out.path.slice(e)];
        const clip = (x) => Math.min(30, Math.max(-30, x));
        near(c.id, `full forward, site ${s.i} ${cls}`, g.llr_log_probs, clip(fullLL(heads.log_probs, alt, false) - out.ll.log_probs), 1e-9);
        near(c.id, `full forward (early head), site ${s.i} ${cls}`, g.llr_inter1, clip(fullLL(heads.inter1_log_probs, alt, true) - out.ll.inter1), 1e-9);
      }
    }
  }
  console.log(`${file.slice(0, 12)}…: ${cases} cases with heads`);
}
console.log(`a band of 16 states each side moved a value by at most ${worstBand.toExponential(1)} nats`);
console.log(failures ? `${failures} FAILED of ${checked} checks` : `all ${checked} checks pass`);
process.exit(failures ? 1 : 0);
