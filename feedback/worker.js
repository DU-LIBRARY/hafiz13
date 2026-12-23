// Runs the feedback engine off the main thread, so judging a long ayah never freezes the page.
import { judge } from "./engine.js";

onmessage = (e) => {
  const { id, job } = e.data;
  try {
    const out = judge({ ...job, perWord: false });
    // Only what the page shows: each site's class at the chosen set, the lengthening and qalqalah
    // readings that are flagged, and where every unit was heard.
    const sites = out.sites.filter((s) => s.site_class[job.set]).map((s) => {
      const c = s.classes[s.site_class[job.set]];
      const cls = s.site_class[job.set];
      // `over` is how far the evidence is past the calibration's own threshold for this class and set.
      return { i: s.i, word: s.word, cls, window: s.window, edit: c.edit, fused: c.fused, over: c.fused - job.calibration.contexts[job.context].sites[cls].thresholds[job.set] };
    });
    const madd = out.madd.items.filter((m) => m.flagged[job.set]).map((m) => ({ i: m.i, word: out.path_word[m.i], class: m.class, scoring: m.scoring, count: m.count[job.set] }));
    const qalqalah = out.qalqalah.filter((q) => q.flagged[job.set]).map((q) => ({ i: q.i, word: out.path_word[q.i] }));
    postMessage({ id, sites, madd, qalqalah, spans: out.spans, path: out.path, path_word: out.path_word, checked: out.sites.length });
  } catch (err) {
    postMessage({ id, error: String(err && err.message || err) });
  }
};
