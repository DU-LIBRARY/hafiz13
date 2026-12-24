// Runs the feedback engine off the main thread, so judging a long ayah never freezes the page.
import { judge } from "./engine.js";

onmessage = (e) => {
  const { id, job } = e.data;
  try {
    const out = judge({ ...job, perWord: false });
    // Only what the page shows. A site is marked when one of its classes passes that class's bar
    // (`job.bars`, read off the calibration by the page); the class furthest past its bar is the one named.
    // `beyond` is how far past. `voice` is every place's evidence per class, measured from the calibration's
    // strict threshold: what the careful level fits itself to the reciter with.
    const sites = [], voice = {};
    for (const s of out.sites) {
      let top = null, beyond = -Infinity;
      for (const [cls, c] of Object.entries(s.classes)) {
        if (job.base0[cls] !== undefined) (voice[cls] ||= []).push(Math.round((c.fused - job.base0[cls]) * 10) / 10);
        const bar = job.bars[cls];
        if (bar !== undefined && c.fused > bar && c.fused - bar > beyond) { top = cls; beyond = c.fused - bar; }
      }
      if (top) { const c = s.classes[top]; sites.push({ i: s.i, word: s.word, cls: top, window: s.window, edit: c.edit, fused: c.fused, beyond }); }
    }
    const madd = out.madd.items.filter((m) => m.flagged[job.set]).map((m) => ({ i: m.i, word: out.path_word[m.i], class: m.class, scoring: m.scoring, count: m.count[job.set] }));
    const qalqalah = out.qalqalah.filter((q) => q.flagged[job.set]).map((q) => ({ i: q.i, word: out.path_word[q.i] }));
    postMessage({ id, sites, voice, madd, qalqalah, spans: out.spans, path: out.path, path_word: out.path_word, checked: out.sites.length });
  } catch (err) {
    postMessage({ id, error: String(err && err.message || err) });
  }
};
