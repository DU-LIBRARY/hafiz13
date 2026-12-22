// Runs the feedback engine off the main thread, so judging a long ayah never freezes the page.
import { judge } from "./engine.js";

onmessage = (e) => {
  const { id, job } = e.data;
  try {
    const out = judge({ ...job, perWord: false });
    // Only what the page shows: each site's class at the chosen set, and where every unit was heard.
    const sites = out.sites.filter((s) => s.site_class[job.set]).map((s) => {
      const c = s.classes[s.site_class[job.set]];
      return { i: s.i, word: s.word, cls: s.site_class[job.set], window: s.window, edit: c.edit, fused: c.fused };
    });
    postMessage({ id, sites, spans: out.spans, path_word: out.path_word, checked: out.sites.length });
  } catch (err) {
    postMessage({ id, error: String(err && err.message || err) });
  }
};
