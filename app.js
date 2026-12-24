/* Quran — 13-line IndoPak (Taj Company) mushaf reader. No build step, no dependencies. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const book = $("#book");
  const PAGE_ASPECT = 0.66;          // printed page block, width / height
  const LINES = 13;
  // A token made only of Quranic marks (waqf signs, ayah-end symbols) and no letters.
  const MARK_ONLY = /^[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\uE000-\uF8FF\s]+$/;
  const MAX_STRETCH = 1.1;            // most a short line's letters are widened before gaps grow

  // ---------- persisted state ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem("h13." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("h13." + k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  const state = {
    page: store.get("page", 1),
    theme: store.get("theme", "white"),
    spreadPref: store.get("spread", true),
    ruled: store.get("ruled", true),
    margins: store.get("margins", true),
    edgeTap: store.get("edgeTap", true),
    fill: store.get("fill", false),
    bookmarks: store.get("bookmarks", []),   // [{p, t}]
    listenPron: store.get("listenPron", false),   // also check tajwid (shaddah, madd, ghunnah...)
    listenFull: store.get("listenFull", false),
    listenBleep: store.get("listenBleep", true),
    listenHarakat: store.get("listenHarakat", false),   // check harakat at each stop with Quran Lab's model
    harakatSet: store.get("hkLevel", "careful"),        // careful | strict | balanced | sensitive (feedback/harakat.js LEVELS)
    hkExtra: store.get("hkExtra", { vowels: 0, letters: 0 }),   // the reciter's own tuning: marks they said were wrong raise the bar
    hkVoice: store.get("hkVoice", {}),                  // the evidence of the places heard from this reciter: the careful level fits itself to it
    listenMadd: store.get("listenMadd", false),         // tajwid, optional: madd lengths
    listenQalqalah: store.get("listenQalqalah", false), // tajwid, optional: qalqalah (not validated yet)  // sound a short bleep when a mistake is marked   // use the larger, more accurate listening model
  };

  let M = null;                 // { pages, surahs: [en, ar, tr, verses, startPage], juz: [startPage] }
  let spread = false;           // currently showing facing pages
  let slotCount = 0;
  let currentSlot = -1;
  const rendered = new Map();   // slot index -> true
  let highlight = null;         // { s, a } ayah shown highlighted after a verse search
  let highlightT = 0;

  // ---------- lookups ----------
  const pageCount = () => M.pages.length;
  function juzOf(p) { let j = 0; M.juz.forEach((s, i) => { if (s <= p) j = i; }); return j + 1; }
  function surahOf(p) {
    let n = 0;
    M.surahs.forEach((s, i) => { if (s[4] <= p) n = i; });
    // If the surah starts on this page but not at the top, the top still belongs to the previous one.
    const first = M.pages[p - 1].find((l) => l !== 0);
    if (M.surahs[n][4] === p && n > 0 && !(Array.isArray(first) && typeof first[0] === "number" && first[0] === n + 1)) n -= 1;
    return n + 1;
  }
  // ---------- ayahs ----------
  // An ayah ends on a token made only of marks that carries the end-of-ayah sign (as in tools/build_marks.py).
  const isAyahEnd = (w) => MARK_ONLY.test(w) && (w.includes("\u06DF") || [...w].some((c) => c.charCodeAt(0) >= 0xF500 && c.charCodeAt(0) <= 0xF61D));
  const lineWords = (line) => (Array.isArray(line) && typeof line[0] !== "number" ? line : line && line.w ? line.w : null);
  let verses = [];              // [{ s, a, p, l, words, i, wp }] in mushaf order; wp = the page of each word
  let pageStart = [];           // [surah, ayahs finished, words of the next ayah already read] at the top of each page
  const verseIndex = new Map(); // "s:a" -> verse
  // Words are numbered within their ayah ("s:a:w", from 1) the way the listening engine counts them.
  // Two words are drawn as single glyphs of the font: وَلْيَتَلَطَّفْ (18:19) and ثُلُثَىِ (73:20).
  const WORD_GLYPH = /[\uF658\uF666]/;
  // One token that the engine counts as two words: "اِلْ یَاسِیْنَ" (37:130).
  const TWO_WORDS = "\u0627\u0650\u0644\u0652 \u06CC\u064E\u0627\u0633\u0650\u06CC\u0652\u0646\u064E";
  /** How many words of the ayah a token holds: 0 for a waqf or ayah sign, otherwise 1 (or 2, above). */
  function wordsIn(w) {
    if (MARK_ONLY.test(w)) return WORD_GLYPH.test(w) ? 1 : 0;
    return w === TWO_WORDS ? 2 : 1;
  }
  const wordAlias = new Map();  // second word of a two-word token -> the token's key

  function indexAyahs() {
    let s = 0, a = 0, cur = null;
    M.pages.forEach((pg, pi) => {
      pageStart[pi] = [s, a, cur ? cur.wp.length : 0];
      pg.forEach((line, li) => {
        if (Array.isArray(line) && typeof line[0] === "number") { s = line[0]; a = 0; cur = null; return; }
        const ws = lineWords(line);
        if (!ws) return;
        for (const w of ws) {
          if (!cur) { cur = { s, a: a + 1, p: pi + 1, l: li, words: [], i: verses.length, wp: [] }; verses.push(cur); verseIndex.set(s + ":" + cur.a, cur); }
          cur.words.push(w);
          const n = wordsIn(w), first = cur.wp.length + 1;
          for (let k = 0; k < n; k++) {
            cur.wp.push(pi + 1);
            if (k) wordAlias.set(`${s}:${cur.a}:${first + k}`, `${s}:${cur.a}:${first}`);
          }
          if (isAyahEnd(w)) { a++; cur = null; }
        }
      });
    });
  }

  const slotOfPage = (p) => (spread ? Math.floor((p - 1) / 2) : p - 1);
  const pagesOfSlot = (i) => (spread ? [i * 2 + 1, i * 2 + 2].filter((p) => p <= pageCount()) : [i + 1]);

  // ---------- page building ----------
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /** One word. A waqf sign written after it gets its own small box so it never sits on the next word. */
  function wordEl(w) {
    if (MARK_ONLY.test(w)) return el("span", "w mark", w);
    const sp = w.indexOf(" ");
    if (sp < 0 || !MARK_ONLY.test(w.slice(sp + 1))) return el("span", "w", w);
    const s = el("span", "w", w.slice(0, sp));
    s.append(el("span", "mark", w.slice(sp + 1)));
    return s;
  }

  function buildPage(p) {
    const wrap = el("div", "page-wrap");
    wrap.dataset.page = p;
    const head = el("div", "head");
    head.append(el("span", "", "Juz " + juzOf(p)), el("span", "", M.surahs[surahOf(p) - 1][0]));
    const page = el("div", "page" + (p <= 2 ? " opening" : ""));
    const lines = el("div", "lines");
    lines.lang = "ar";
    const data = M.pages[p - 1];
    let [as, aa, aw] = pageStart[p - 1];
    let used = LINES;
    while (used > 0 && data[used - 1] === 0) used--;
    if (p <= 2) page.style.setProperty("--used", used);

    data.forEach((line, i) => {
      if (p <= 2 && i >= used) return;
      const row = el("div", "line");
      if (line === 0) { if (i >= used) row.classList.add("blank"); lines.append(row); return; }
      if (line === "b") {
        row.classList.add("center");
        const inner = el("div", "in bismillah", "﷽");
        row.append(inner);
      } else if (Array.isArray(line) && typeof line[0] === "number") {
        const band = el("div", "surah-band");
        band.append(el("span", "", "surah" + String(line[0]).padStart(3, "0") + " surah-icon"));
        as = line[0]; aa = 0; aw = 0;
        row.append(band);
        row.classList.add("header");
      } else {
        const words = Array.isArray(line) ? line : line.w;
        const centered = !Array.isArray(line) || p <= 2;
        row.classList.add(centered ? "center" : "justify");
        const inner = el("div", "in");
        for (const w of words) {
          const e = wordEl(w), end = isAyahEnd(w), n = wordsIn(w);
          if (highlight && highlight.s === as && highlight.a === aa + 1) e.classList.add("hl");
          if (n) { e.dataset.k = `${as}:${aa + 1}:${aw + 1}`; aw += n; paintWord(e); }
          if (end) { aa++; aw = 0; }
          inner.append(e);
        }
        row.append(inner);
      }
      lines.append(row);
    });
    page.append(lines);
    if (state.margins && M.marks) {
      page.classList.add(p % 2 ? "m-right" : "m-left");
      page.append(buildMargin(p, used));
    }
    if (state.bookmarks.some((b) => b.p === p)) page.append(el("div", "ribbon"));
    const foot = el("div", "foot", String(p));
    wrap.append(head, page, foot);
    return wrap;
  }

  const urdu = (n) => String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);

  const QUARTERS = ["", "ربع", "نصف", "ثلثة"];

  /** The outer margin of the printed page: ruku', quarter, para, manzil and sajdah marks, level with their lines. */
  function buildMargin(p, used) {
    const margin = el("div", "margin " + (p % 2 ? "outer-right" : "outer-left"));
    margin.setAttribute("aria-hidden", "true");
    margin.lang = "ar";
    const byLine = new Map();
    for (const m of M.marks[p - 1]) {
      if (p <= 2 && m[0] >= used) continue;
      if (!byLine.has(m[0])) byLine.set(m[0], []);
      byLine.get(m[0]).push(m);
    }
    for (const [line, ms] of byLine) {
      const cell = el("div", "mk");
      cell.style.gridRow = line + 1;
      for (const m of ms) {
        if (m[1] === "r") {
          // Number in the surah above the ع, ayat in the ruku' below, number in the para at the side.
          const r = el("div", "ruku");
          r.append(el("span", "n", urdu(m[2])), el("span", "ain", "ع"), el("span", "n below", urdu(m[3])), el("span", "jn", urdu(m[4])));
          cell.append(r);
        } else if (m[1] === "q") {
          cell.append(el("div", "lbl", QUARTERS[m[2]]));
        } else if (m[1] === "j" || m[1] === "m") {
          const b = el("div", "lbl" + (m[1] === "j" ? " para" : ""));
          b.append(el("span", "", m[1] === "j" ? "پارہ" : "منزل"), el("span", "big", urdu(m[2])));
          cell.append(b);
        } else if (m[1] === "s") {
          cell.append(el("div", "lbl sajdah", "سجدہ"));
        }
      }
      margin.append(cell);
    }
    return margin;
  }

  /** Size the page block and its type so 13 lines fill it the way the printed page does. */
  function fitPage(wrap) {
    const W = wrap.clientWidth, H = wrap.clientHeight;
    if (!W || !H) return;
    const headH = 30;
    const avH = H - headH * 2;
    // By default the page block keeps the printed proportion, so line spacing never stretches on a
    // tall phone: spare height becomes space above and below the page. With "Fill the screen" on, the
    // page takes the full height instead; the letters keep their size and shape and only the space
    // between the lines grows, so nothing looks stretched.
    const mw = state.margins ? Math.round(Math.min(Math.max(Math.min(W, avH * PAGE_ASPECT) * 0.075, 34), 52)) : 0;
    const pageW = Math.min(W - mw, avH * PAGE_ASPECT);
    const pw = pageW + mw;
    wrap.style.setProperty("--pw", pw + "px");
    wrap.style.setProperty("--pw-num", pw);
    wrap.style.setProperty("--mw", mw + "px");
    wrap.style.setProperty("--ph", (state.fill ? avH : Math.min(avH, pageW / PAGE_ASPECT)) + "px");

    const lines = wrap.querySelector(".lines");
    const slotH = lines.clientHeight / LINES;
    let fs = slotH * 0.62;
    lines.style.setProperty("--fs", fs + "px");

    // Measure every line at its natural (tight) width.
    const rows = [...lines.querySelectorAll(".line")].filter((r) => r.firstChild && r.firstChild.classList.contains("in"));
    rows.forEach((r) => { const i = r.firstChild; i.style.width = "max-content"; i.style.justifyContent = "flex-start"; i.style.transform = ""; i.style.removeProperty("--gap"); });
    const avail = lines.clientWidth;
    let widths = rows.map((r) => r.firstChild.scrollWidth);
    // Size the type so a typical line just fills the width, as the calligrapher does: longer lines are
    // gently condensed and shorter ones gently widened, so words sit close together instead of
    // being pushed apart by big gaps.
    const full = rows.map((r, k) => (r.classList.contains("justify") ? widths[k] : 0)).filter(Boolean).sort((a, b) => a - b);
    if (full.length) {
      const mid = full[Math.floor(full.length * 0.55)];
      const k = Math.min(1, avail / mid);
      if (k < 1) {
        fs *= k;
        lines.style.setProperty("--fs", fs + "px");
        widths = rows.map((r) => r.firstChild.scrollWidth);
      }
    }
    rows.forEach((r, k) => {
      const inner = r.firstChild, w = widths[k];
      if (w > avail) {
        // Condense a long line rather than ever re-wrapping it: first close up the gaps, then narrow the letters.
        inner.style.setProperty("--gap", "0.06em");
        inner.style.transform = `scaleX(${Math.min(1, avail / inner.scrollWidth)})`;
      } else if (r.classList.contains("justify") && w > avail * 0.6) {
        // Widen the letters a little (like kashida), then share out what is left between the words.
        const s = Math.min(avail / w, MAX_STRETCH);
        inner.style.width = avail / s + "px";
        inner.style.justifyContent = "space-between";
        if (s > 1.001) inner.style.transform = `scaleX(${s})`;
      }
    });
    syncInk(wrap);
  }

  function renderSlot(i) {
    if (i < 0 || i >= slotCount || rendered.has(i)) return;
    const slot = book.children[i];
    slot.replaceChildren(...pagesOfSlot(i).map(buildPage));
    rendered.set(i, true);
    slot.querySelectorAll(".page-wrap").forEach(fitPage);
  }
  function unrenderFar(center) {
    for (const i of [...rendered.keys()]) {
      if (Math.abs(i - center) > 3) { book.children[i].replaceChildren(); rendered.delete(i); }
    }
  }
  function refitAll() { for (const i of rendered.keys()) book.children[i].querySelectorAll(".page-wrap").forEach(fitPage); }
  function rerenderAll() { for (const i of [...rendered.keys()]) { rendered.delete(i); renderSlot(i); } }

  // ---------- layout & navigation ----------
  function wantSpread() { return state.spreadPref && innerWidth > innerHeight && innerWidth >= 900; }

  function buildSlots() {
    spread = wantSpread();
    slotCount = spread ? Math.ceil(pageCount() / 2) : pageCount();
    rendered.clear();
    const frag = document.createDocumentFragment();
    for (let i = 0; i < slotCount; i++) frag.append(el("section", "slot" + (spread ? " spread" : "")));
    book.replaceChildren(frag);
    currentSlot = -1;
    goTo(state.page, false);
  }

  function goTo(p, smooth = true) {
    p = Math.min(Math.max(1, p | 0), pageCount());
    const i = slotOfPage(p);
    for (let k = i - 2; k <= i + 2; k++) renderSlot(k);
    // In a right-to-left scroller, scrollLeft runs from 0 down to negative values.
    const anim = smooth && Math.abs(i - currentSlot) <= 2;
    userScroll = false; bookW = book.clientWidth;
    book.scrollTo({ left: -i * book.clientWidth, behavior: anim ? "smooth" : "instant" });
    // An instant jump made while a swipe is still sliding: set it again next frame so the old slide can't carry on.
    if (!anim) requestAnimationFrame(() => book.scrollTo({ left: -i * book.clientWidth, behavior: "instant" }));
    setSlot(i, p);
  }

  function setSlot(i, explicitPage) {
    const changed = i !== currentSlot;
    currentSlot = i;
    const pages = pagesOfSlot(i);
    state.page = explicitPage && pages.includes(explicitPage) ? explicitPage : pages[0];
    store.set("page", state.page);
    if (changed) { for (let k = i - 2; k <= i + 2; k++) renderSlot(k); unrenderFar(i); }
    updateChrome();
  }

  let scrollRaf = 0, settleT = 0, touching = false;
  // Only the reader's own swipe (finger, trackpad, wheel) may change the page from a scroll.
  // Anything else that moves the book (launch, rotation, the app coming back from the background,
  // scroll snapping after a size change) must not, or the place they left off would be overwritten.
  let userScroll = false, bookW = 0;
  const swipeOwnsScroll = () => userScroll && book.clientWidth === bookW && bookW > 0;
  /** Once scrolling stops, make sure the book rests exactly on a page, never between two. */
  function settle() {
    if (touching) return;
    const i = swipeOwnsScroll() ? Math.round(Math.abs(book.scrollLeft) / book.clientWidth) : currentSlot;
    const target = -i * book.clientWidth;
    if (Math.abs(book.scrollLeft - target) > 1) book.scrollTo({ left: target, behavior: "instant" });
  }
  book.addEventListener("scroll", () => {
    cancelAnimationFrame(scrollRaf);
    scrollRaf = requestAnimationFrame(() => {
      if (!swipeOwnsScroll()) return;
      const i = Math.round(Math.abs(book.scrollLeft) / book.clientWidth);
      if (i !== currentSlot && i >= 0 && i < slotCount) setSlot(i);
    });
    clearTimeout(settleT);
    settleT = setTimeout(settle, 180);
  }, { passive: true });
  book.addEventListener("touchstart", () => { touching = true; userScroll = true; }, { passive: true });
  book.addEventListener("wheel", () => { userScroll = true; }, { passive: true });
  book.addEventListener("pointerdown", () => { userScroll = true; }, { passive: true });
  book.addEventListener("touchend", () => { touching = false; clearTimeout(settleT); settleT = setTimeout(settle, 180); }, { passive: true });
  book.addEventListener("touchcancel", () => { touching = false; }, { passive: true });

  let resizeT = 0;
  addEventListener("resize", () => {
    userScroll = false;   // the size changed: keep the current page whatever the scroller does meanwhile
    clearTimeout(resizeT);
    resizeT = setTimeout(() => {
      if (wantSpread() !== spread) buildSlots();
      layoutBook();
      bookW = book.clientWidth;
      book.scrollTo({ left: -currentSlot * book.clientWidth, behavior: "instant" });
    }, 120);
  });

  // Forward is to the left, as in a mushaf.
  // Taps and keys turn the page instantly: a sliding animation could be cut short by a quick second
  // tap and leave the book stuck between two pages. Swiping keeps its natural slide.
  function nextPage() { goTo(pagesOfSlot(Math.min(slotCount - 1, currentSlot + 1))[0], false); }
  function prevPage() { goTo(pagesOfSlot(Math.max(0, currentSlot - 1))[0], false); }

  // Keyboard (iPad keyboards, desktop): left arrow = next page, as in a mushaf.
  addEventListener("keydown", (e) => {
    if (document.querySelector("dialog[open]")) return;
    if (palOpen && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undoInk(); return; }
    if (palOpen && e.key === "Escape") { closePalette(); return; }
    if (e.key === "ArrowLeft") nextPage();
    if (e.key === "ArrowRight") prevPage();
  });

  // ---------- chrome ----------
  const top = $("#topbar"), bottom = $("#bottombar"), scrub = $("#scrub");
  let chromeOn = false;
  /** Show or hide the bars. While they show, the page shrinks to fit between them so no line is ever covered. */
  function showChrome(on) {
    chromeOn = on;
    top.hidden = !on; bottom.hidden = !on;
    document.body.classList.toggle("chrome-on", on);
    layoutBook();
  }
  /** Fit the book between whatever bars are showing (top bar, bottom bar, pencil tools). */
  function layoutBook() {
    let t = 0, b = 0;
    if (chromeOn) {
      t = top.getBoundingClientRect().bottom + 4;
      b = innerHeight - bottom.getBoundingClientRect().top + 4;
    }
    // The pencil tools sit just above the bottom bar when both show.
    inkbar.style.bottom = chromeOn && palOpen ? Math.ceil(b + 4) + "px" : "";
    if (palOpen) b = Math.max(b, innerHeight - inkbar.getBoundingClientRect().top + 4);
    // The listening bar sits above whatever else is at the bottom.
    listenbar.style.bottom = b ? Math.ceil(b + 4) + "px" : "";
    if (!listenbar.hidden) b = Math.max(b, innerHeight - listenbar.getBoundingClientRect().top + 4);
    book.style.top = t ? Math.ceil(t) + "px" : "";
    book.style.bottom = b ? Math.ceil(b) + "px" : "";
    refitAll();
  }
  // Tap the left edge to turn forward, the right edge to go back; tap the middle to show or hide the bars.
  const EDGE = 0.25;
  book.addEventListener("click", (e) => {
    if (performance.now() < ignoreClickUntil) return;   // the end of a pencil stroke, not a tap
    const flagged = e.target.closest && e.target.closest(".w.flag");
    if (flagged) { explainMark(flagged); return; }
    if (state.edgeTap) {
      const x = e.clientX / innerWidth;
      if (x < EDGE) { nextPage(); return; }
      if (x > 1 - EDGE) { prevPage(); return; }
    }
    showChrome(!chromeOn);
  });

  function updateChrome() {
    if (!M) return;
    const p = state.page, s = surahOf(p);
    $("#t-surah").textContent = `${s}. ${M.surahs[s - 1][0]}`;
    $("#t-sub").textContent = `Juz ${juzOf(p)} · Page ${p} of ${pageCount()}`;
    $("#btn-bookmark").classList.toggle("on", state.bookmarks.some((b) => b.p === p));
    if (document.activeElement !== scrub) scrub.value = p;
    $("#scrub-label").textContent = "Page " + p;
    if (!listenbar.hidden) updateListenBar();
  }
  scrub.addEventListener("input", () => { $("#scrub-label").textContent = "Go to page " + scrub.value; });
  scrub.addEventListener("change", () => { goTo(+scrub.value, false); scrub.blur(); });

  $("#btn-bookmark").addEventListener("click", () => {
    const p = state.page;
    const i = state.bookmarks.findIndex((b) => b.p === p);
    if (i >= 0) state.bookmarks.splice(i, 1);
    else { state.bookmarks.push({ p, t: Date.now() }); state.bookmarks.sort((a, b) => a.p - b.p); }
    store.set("bookmarks", state.bookmarks);
    rendered.delete(slotOfPage(p)); renderSlot(slotOfPage(p));
    updateChrome();
  });

  // ---------- dialogs ----------
  const contents = $("#contents"), settings = $("#settings"), find = $("#find");
  document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
  [contents, settings, find, $("#listen-intro"), $("#hk-choose"), $("#log"), $("#mark-sheet")].forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));

  let tab = "surah";
  $("#btn-contents").addEventListener("click", () => { $("#search").value = ""; renderList(); contents.showModal(); scrollToCurrent(); });
  $("#btn-settings").addEventListener("click", () => {
    settings.querySelector(`input[value="${state.theme}"]`).checked = true;
    $("#opt-spread").checked = state.spreadPref;
    $("#opt-ruled").checked = state.ruled;
    $("#opt-margins").checked = state.margins;
    $("#opt-edgetap").checked = state.edgeTap;
    $("#opt-fill").checked = state.fill;
    $("#opt-ink").checked = inkState.show;
    $("#opt-pron").checked = state.listenPron;
    $("#opt-full").checked = state.listenFull;
    $("#opt-bleep").checked = state.listenBleep;
    $("#opt-harakat").checked = state.listenHarakat;
    settings.querySelector(`input[name="hkset"][value="${state.harakatSet}"]`).checked = true;
    $("#opt-madd").checked = state.listenMadd;
    $("#opt-qalqalah").checked = state.listenQalqalah;
    showHarakatOptions();
    settings.showModal();
  });
  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => {
    tab = b.dataset.tab;
    document.querySelectorAll(".tabs button").forEach((x) => x.setAttribute("aria-selected", x === b));
    $("#search").hidden = tab !== "surah";
    renderList();
  }));
  $("#search").addEventListener("input", renderList);
  $("#goto").addEventListener("submit", (e) => {
    e.preventDefault();
    const p = parseInt($("#goto-page").value, 10);
    if (p >= 1 && p <= pageCount()) open(p);
  });

  function open(p) { contents.close(); showChrome(false); goTo(p, false); }

  // Ignore case, spaces, hyphens and apostrophes: "yasin", "ya sin" and "Ya-Sin" all match.
  // A leading "al-", "an-", "ali" etc. is optional too, so "al imran" finds "Ali 'Imran".
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, "");
  const ARTICLES = ["aale", "aal", "ali", "ash", "adh", "al", "an", "ar", "as", "at", "ad", "az"];
  const bare = (s) => [s, ...ARTICLES.filter((a) => s.startsWith(a) && s.length - a.length >= 2).map((a) => s.slice(a.length))];
  const startsLike = (name, q) => { const qs = bare(q); return bare(name).some((v) => qs.some((x) => v.startsWith(x))); };
  /** Does surah index i match a normalized query q (number, English, translation or Arabic name)? */
  function surahMatches(i, q) {
    const [en, ar, tr] = M.surahs[i];
    return String(i + 1) === q || norm(en).includes(q) || startsLike(norm(en), q) || norm(tr).includes(q) || norm(ar).includes(q);
  }

  // ---------- verse search ----------
  // Arabic is matched on its bare letters: vowels, waqf signs and other marks are ignored, letter
  // variants are folded together (ی/ي/ى, ك/ک, ة/ه, أ/إ/آ/ا…), alifs and spaces are dropped. So a
  // plainly typed "الرحمن" finds the IndoPak "الرَّحْمٰنِ", and "الصلاة" finds "الصَّلٰوةَ".
  const ARABIC_FOLD = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ی": "ي", "ئ": "ي", "ے": "ي", "ؤ": "و", "ة": "ه", "ۃ": "ه", "ہ": "ه", "ۂ": "ه", "ھ": "ه", "ک": "ك", "ء": "" };
  function arabicKey(t) {
    return t
      .replace(/\u0670و/g, "")                       // IndoPak small alif + و reads as a long a (صلٰوة = صلاة)
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\uE000-\uF8FF]/g, "")
      .replace(/[أإآٱىیئےؤةۃہۂھکء]/g, (c) => ARABIC_FOLD[c])
      .replace(/[^\u0621-\u064A]/g, "")
      .replace(/ا/g, "");
  }
  // Two words are stored as a single private-use glyph of the IndoPak font. The page draws the glyph;
  // search spells the word out, so it can be matched and the result line (a plain font) shows it.
  const GLYPH_WORDS = { "\uF658": "وَلْیَتَلَطَّفْ", "\uF666": "ثُلُثَیِ" };   // 18:19, 73:20
  const spellGlyphs = (w) => w.replace(new RegExp(WORD_GLYPH.source, "g"), (c) => GLYPH_WORDS[c]);
  let keysReady = false;
  function verseKeys() {
    if (keysReady) return;
    for (const v of verses) v.key = arabicKey(v.words.map(spellGlyphs).join(""));
    keysReady = true;
  }
  const verseText = (v) => v.words.map(spellGlyphs).filter((w) => !MARK_ONLY.test(w)).join(" ");
  const MAX_RESULTS = 60;

  /** Verses for a query: "2:255", "2 255", "Baqarah 255", "Yasin" (the whole surah) or Arabic words. */
  function findVerses(raw) {
    const q = raw.trim();
    if (!q) return { list: [], total: 0 };
    let m = q.match(/^(\d{1,3})\s*[:.\s-]\s*(\d{1,3})$/);
    if (m) { const v = verseIndex.get(+m[1] + ":" + +m[2]); return { list: v ? [v] : [], total: v ? 1 : 0 }; }
    if (/^[\sa-z0-9'’`\-:.]+$/i.test(q)) {
      // A surah by number or name, optionally followed by an ayah number.
      m = q.match(/^(.*?)[\s:.]*(\d{1,3})?$/);
      const name = norm(m[1]), ayah = m[2] && m[1].trim() ? +m[2] : 0;
      let si = -1;
      if (!m[1].trim() && m[2]) si = +m[2] - 1;
      else if (name) { si = M.surahs.findIndex((x, i) => norm(x[0]) === name); if (si < 0) si = M.surahs.findIndex((x, i) => surahMatches(i, name)); }
      if (si < 0 || si >= M.surahs.length) return { list: [], total: 0 };
      if (ayah) { const v = verseIndex.get(si + 1 + ":" + ayah); return { list: v ? [v] : [], total: v ? 1 : 0 }; }
      const all = verses.filter((v) => v.s === si + 1);
      return { list: all, total: all.length };
    }
    const key = arabicKey(q);
    if (key.length < 2) return { list: [], total: 0 };
    verseKeys();
    const list = [];
    let total = 0;
    for (const v of verses) if (v.key.includes(key)) { total++; if (list.length < MAX_RESULTS) list.push(v); }
    return { list, total };
  }

  function renderFind() {
    const list = $("#find-list"), q = $("#find-q").value;
    const { list: found, total } = findVerses(q);
    list.replaceChildren();
    if (!q.trim()) {
      list.append(el("li", "empty", "Type Arabic words, e.g. الرحمن الرحيم — or a reference: 2:255, Yasin 12, Kahf."));
      return;
    }
    if (!found.length) { list.append(el("li", "empty", "No verses found.")); return; }
    if (total > found.length) list.append(el("li", "count", `Showing the first ${found.length} of ${total} verses — type more to narrow it down.`));
    else list.append(el("li", "count", total === 1 ? "1 verse" : `${total} verses`));
    for (const v of found) {
      const li = el("li"), b = el("button", "verse");
      const ref = el("span", "ref");
      ref.append(el("span", "name", `${M.surahs[v.s - 1][0]} ${v.s}:${v.a}`), el("span", "pg", "p. " + v.p));
      const ar = el("span", "ar", verseText(v));
      ar.lang = "ar"; ar.dir = "rtl";
      b.append(ref, ar);
      b.addEventListener("click", () => openVerse(v));
      li.append(b);
      list.append(li);
    }
  }

  /** Go to a verse's page and highlight it for a few seconds. */
  function openVerse(v) {
    find.close();
    contents.close();
    showChrome(false);
    clearTimeout(highlightT);
    highlight = { s: v.s, a: v.a };
    // Re-draw the verse's page (and the next, where a verse can run on) with the highlight.
    const i = slotOfPage(v.p);
    rendered.delete(i); rendered.delete(i + 1);
    goTo(v.p, false);
    highlightT = setTimeout(() => {
      book.querySelectorAll(".w.hl").forEach((e) => e.classList.remove("hl"));
      highlight = null;
    }, 4000);
  }

  let findT = 0;
  $("#find-q").addEventListener("input", () => { clearTimeout(findT); findT = setTimeout(renderFind, 120); });
  $("#find-form").addEventListener("submit", (e) => {
    e.preventDefault();
    clearTimeout(findT); renderFind();
    const first = $("#find-list button.verse");
    if (first) first.click();
  });
  $("#btn-find").addEventListener("click", () => {
    renderFind();
    find.showModal();
    $("#find-q").focus();
    $("#find-q").select();
  });

  function row(n, name, sub, ar, pg, current, onClick) {
    const li = el("li"), b = el("button", current ? "current" : "");
    const left = el("span", "n", n);
    const mid = el("span"); mid.append(el("span", "name", name)); if (sub) mid.append(el("span", "sub", sub));
    const right = el("span", "right"); if (ar) right.append(el("span", "ar", ar)); right.append(el("span", "pg", "p. " + pg));
    b.append(left, mid, right);
    b.addEventListener("click", onClick);
    li.append(b);
    return li;
  }

  function renderList() {
    const list = $("#list");
    list.replaceChildren();
    const p = state.page;
    if (tab === "surah") {
      const q = norm($("#search").value);
      const cur = surahOf(p);
      M.surahs.forEach(([en, ar, tr, v, start], i) => {
        const n = i + 1;
        if (q && !surahMatches(i, q)) return;
        list.append(row(n, en, `${tr} · ${v} ayat`, ar, start, n === cur, () => open(start)));
      });
    } else if (tab === "juz") {
      const cur = juzOf(p);
      M.juz.forEach((start, i) => list.append(row(i + 1, "Juz " + (i + 1), M.surahs[surahOf(start) - 1][0], "", start, i + 1 === cur, () => open(start))));
    } else if (tab === "notes") {
      const pages = [...inks.keys()].filter((q) => inks.get(q).length).sort((a, b) => a - b);
      if (!pages.length) {
        list.append(el("li", "empty", "No pencil notes yet. Write on a page with Apple Pencil, or tap the pencil button to use a finger."));
        return;
      }
      for (const q of pages) {
        const n = inks.get(q).length;
        list.append(row("", "Page " + q, `${M.surahs[surahOf(q) - 1][0]} · Juz ${juzOf(q)} · ${n} ${n === 1 ? "mark" : "marks"}`, "", q, q === p, () => open(q)));
      }
    } else {
      if (!state.bookmarks.length) {
        list.append(el("li", "empty", "No bookmarks yet. Tap a page, then the bookmark button."));
        return;
      }
      state.bookmarks.forEach((bm) => {
        const li = row("", "Page " + bm.p, `${M.surahs[surahOf(bm.p) - 1][0]} · Juz ${juzOf(bm.p)} · ${new Date(bm.t).toLocaleDateString()}`, "", bm.p, bm.p === p, () => open(bm.p));
        li.classList.add("bm");
        const del = el("button", "del", "Remove");
        del.addEventListener("click", () => {
          state.bookmarks = state.bookmarks.filter((x) => x !== bm);
          store.set("bookmarks", state.bookmarks);
          rerenderAll(); updateChrome(); renderList();
        });
        li.append(del);
        list.append(li);
      });
    }
  }
  function scrollToCurrent() { const c = $("#list .current"); if (c) c.scrollIntoView({ block: "center" }); }

  settings.addEventListener("change", (e) => {
    if (e.target.name === "theme") applyTheme(e.target.value);
    if (e.target.id === "opt-ruled") { state.ruled = e.target.checked; store.set("ruled", state.ruled); document.body.classList.toggle("ruled", state.ruled); }
    if (e.target.id === "opt-margins") { state.margins = e.target.checked; store.set("margins", state.margins); rerenderAll(); }
    if (e.target.id === "opt-fill") { state.fill = e.target.checked; store.set("fill", state.fill); refitAll(); }
    if (e.target.id === "opt-ink") { inkState.show = e.target.checked; store.set("inkShow", inkState.show); document.body.classList.toggle("ink-hidden", !inkState.show); }
    if (e.target.id === "opt-harakat") {
      state.listenHarakat = e.target.checked; store.set("listenHarakat", state.listenHarakat);
      showHarakatOptions();
      // How much it marks is the reciter's own choice: asked the first time, before anything is marked.
      if (state.listenHarakat && !store.get("harakatChosen", false)) $("#hk-choose").showModal();
    }
    if (e.target.name === "hkset") { state.harakatSet = e.target.value; store.set("hkLevel", state.harakatSet); store.set("harakatChosen", true); }
    if (e.target.id === "opt-madd") { state.listenMadd = e.target.checked; store.set("listenMadd", state.listenMadd); }
    if (e.target.id === "opt-qalqalah") { state.listenQalqalah = e.target.checked; store.set("listenQalqalah", state.listenQalqalah); }
    if (e.target.id === "opt-bleep") { state.listenBleep = e.target.checked; store.set("listenBleep", state.listenBleep); }
    if (e.target.id === "opt-full") { state.listenFull = e.target.checked; store.set("listenFull", state.listenFull); }
    if (e.target.id === "opt-pron") { state.listenPron = e.target.checked; store.set("listenPron", state.listenPron); }
    if (e.target.id === "opt-edgetap") { state.edgeTap = e.target.checked; store.set("edgeTap", state.edgeTap); }
    if (e.target.id === "opt-spread") { state.spreadPref = e.target.checked; store.set("spread", state.spreadPref); buildSlots(); }
  });
  function showHarakatOptions() {
    for (const id of ["hkset-seg", "row-madd", "row-qalqalah"]) $("#" + id).hidden = !state.listenHarakat;
    showTuning();
  }
  /** Says how far the check has been tuned to the reciter's voice, with a way to undo it. */
  function showTuning() {
    const x = state.hkExtra, said = (x.vowels || 0) > 0 || (x.letters || 0) > 0;
    const heard = Math.max(0, ...Object.values(state.hkVoice || {}).map((v) => v.length)), fitted = heard >= 40 && state.harakatSet === "careful";
    $("#hk-tuned").hidden = !(said || fitted) || !state.listenHarakat;
    $("#hk-tuned-text").textContent = fitted && said ? "Fitted to your voice, and to the marks you said were wrong." : fitted ? "Careful is fitted to your voice from what it has heard you recite." : "Tuned from marks you said were wrong.";
  }
  $("#hk-reset").addEventListener("click", () => {
    state.hkExtra = { vowels: 0, letters: 0 }; store.set("hkExtra", state.hkExtra);
    state.hkVoice = {}; store.set("hkVoice", state.hkVoice);
    logLine("ḥarakāt check: fitting to this voice reset");
    showTuning();
  });
  // The first-time choice of how much the ḥarakāt check marks. Closing it without choosing turns the check off again.
  const hkChoose = $("#hk-choose");
  hkChoose.querySelectorAll("[data-set]").forEach((b) => b.addEventListener("click", () => {
    state.harakatSet = b.dataset.set; store.set("hkLevel", state.harakatSet); store.set("harakatChosen", true);
    settings.querySelector(`input[name="hkset"][value="${state.harakatSet}"]`).checked = true;
    hkChoose.close();
  }));
  hkChoose.addEventListener("close", () => {
    if (store.get("harakatChosen", false)) return;
    state.listenHarakat = false; store.set("listenHarakat", false);
    $("#opt-harakat").checked = false; showHarakatOptions();
  });
  // The listening log: what was followed, marked and checked, to copy and send when something looks wrong.
  const logSheet = $("#log");
  $("#btn-log").addEventListener("click", () => {
    $("#log-text").textContent = listenLog.length ? listenLog.join("\n") : "Nothing yet. Start listening, recite, then come back here.";
    logSheet.showModal();
    $("#log-text").scrollTop = 1e9;
  });
  $("#log-copy").addEventListener("click", () => {
    const text = `Quran app listening log (${navigator.userAgent})\n` + listenLog.join("\n"), done = () => toast("Copied. Paste it into a message.");
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => toast("Could not copy. Select the text and copy it by hand."));
    else toast("Select the text and copy it by hand.");
  });
  function applyTheme(t) {
    state.theme = t; store.set("theme", t);
    document.body.dataset.theme = t;
    const c = getComputedStyle(document.body).getPropertyValue("--paper").trim();
    document.querySelector('meta[name="theme-color"]').setAttribute("content", c);
    book.querySelectorAll(".page-wrap").forEach((w) => redrawInk(w));   // "ink"-coloured pen follows the theme
  }

  // ---------- pencil: write in the margins, mark and highlight mistakes ----------
  // Apple Pencil always writes; fingers still swipe and tap as usual. The pencil button opens the
  // tools (pen, highlighter, eraser, colours, undo); on a device with no pencil, a finger writes
  // while the tools are open. Strokes are kept per page in page-relative units, so they stay on the
  // same words whatever the screen size, and are saved on the device (IndexedDB).
  const INK_TOOLS = {
    pen: { colors: ["#D0312D", "ink", "#1F5FBF", "#1E8A4C"], w: 0.0034 },
    hl: { colors: ["#FFD400", "#6FDB6F", "#FF8CC6", "#74C4FF"], w: 0.046 },
  };
  const inkState = {
    tool: store.get("inkTool", "pen"),                         // pen | hl | eraser
    color: store.get("inkColor", { pen: "#D0312D", hl: "#FFD400" }),
    show: store.get("inkShow", true),
  };
  const inks = new Map();       // page -> [{ t: "pen"|"hl", c, w, p: [x, y, pressure, ...] }]
  const undoStack = [];         // [{ p, before }]
  const inkbar = $("#inkbar");
  let palOpen = false;
  let sawPencil = store.get("sawPencil", false);   // once a pencil is seen, fingers never write
  let ignoreClickUntil = 0;
  let stroke = null;            // the stroke being drawn

  // Storage: IndexedDB (plenty of room); localStorage if that's unavailable.
  let idb = null;
  function loadInk() {
    return new Promise((res) => {
      let rq;
      try { rq = indexedDB.open("hafiz13", 1); } catch { return res(null); }
      rq.onupgradeneeded = () => rq.result.createObjectStore("ink");
      rq.onsuccess = () => res(rq.result);
      rq.onerror = rq.onblocked = () => res(null);
    }).then((db) => new Promise((res) => {
      idb = db;
      if (!db) { for (const [k, v] of Object.entries(store.get("ink", {}))) inks.set(+k, v); return res(); }
      const rq = db.transaction("ink").objectStore("ink").openCursor();
      rq.onsuccess = () => {
        const c = rq.result;
        if (!c) return res();
        if (Array.isArray(c.value) && c.value.length) inks.set(+c.key, c.value);
        c.continue();
      };
      rq.onerror = () => res();
    })).catch(() => {});
  }
  function saveInk(p) {
    const s = inks.get(p) || [];
    if (!s.length) inks.delete(p);
    if (!idb) { store.set("ink", Object.fromEntries(inks)); return; }
    try {
      const os = idb.transaction("ink", "readwrite").objectStore("ink");
      if (s.length) os.put(s, p); else os.delete(p);
    } catch { /* storage unavailable */ }
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // Two canvases per page, made only once a page has ink: highlights under the text, pen on top.
  function inkLayers(wrap, create) {
    let lo = wrap.querySelector(".ink-lo");
    if (!lo) {
      if (!create) return null;
      lo = el("canvas", "ink ink-lo");
      wrap.prepend(lo); wrap.append(el("canvas", "ink ink-hi"));
      sizeInk(wrap);
    }
    return [lo, wrap.querySelector(".ink-hi")];
  }
  function syncInk(wrap) {
    if (inkLayers(wrap, false)) sizeInk(wrap);
    else if ((inks.get(+wrap.dataset.page) || []).length) inkLayers(wrap, true);
  }
  /** Where the page block sits inside its wrap: ink is stored relative to the page block. */
  function inkGeom(wrap) {
    const w = wrap.getBoundingClientRect(), pg = wrap.querySelector(".page").getBoundingClientRect();
    return { left: w.left, top: w.top, ox: pg.left - w.left, oy: pg.top - w.top, pw: pg.width, ph: pg.height };
  }
  function sizeInk(wrap) {
    const ls = inkLayers(wrap, false);
    if (!ls) return;
    const k = Math.min(devicePixelRatio || 1, 2);
    for (const c of ls) { c.width = Math.round(wrap.clientWidth * k); c.height = Math.round(wrap.clientHeight * k); c.k = k; }
    redrawInk(wrap);
  }
  const inkColor = (c) => (c === "ink" ? getComputedStyle(document.body).getPropertyValue("--ink").trim() : c);

  function drawStroke(ctx, g, s) {
    const k = ctx.canvas.k, pts = s.p, n = pts.length / 3;
    const X = (i) => (g.ox + pts[i * 3] * g.pw) * k, Y = (i) => (g.oy + pts[i * 3 + 1] * g.ph) * k;
    ctx.strokeStyle = ctx.fillStyle = inkColor(s.c);
    ctx.lineCap = ctx.lineJoin = "round";
    const base = s.w * g.ph * k;
    if (s.t === "hl") {
      ctx.lineWidth = base;
      ctx.beginPath(); ctx.moveTo(X(0), Y(0));
      for (let i = 1; i < n; i++) ctx.lineTo(X(i), Y(i));
      if (n === 1) ctx.lineTo(X(0) + 0.1, Y(0));
      ctx.stroke();
      return;
    }
    if (n === 1) { ctx.beginPath(); ctx.arc(X(0), Y(0), penWidth(base, pts[2]) / 2, 0, 7); ctx.fill(); return; }
    for (let i = 1; i < n; i++) penSeg(ctx, X, Y, pts, base, i);
    penTail(ctx, X, Y, pts, base, n);
  }
  const penWidth = (base, pr) => base * (0.4 + 1.2 * pr);
  // A smooth curve through the midpoints, one piece per new point, so it can be drawn as the pencil moves.
  function penSeg(ctx, X, Y, pts, base, i) {
    ctx.lineWidth = penWidth(base, (pts[i * 3 - 1] + pts[i * 3 + 2]) / 2);
    ctx.beginPath();
    if (i === 1) ctx.moveTo(X(0), Y(0)); else ctx.moveTo((X(i - 2) + X(i - 1)) / 2, (Y(i - 2) + Y(i - 1)) / 2);
    ctx.quadraticCurveTo(X(i - 1), Y(i - 1), (X(i - 1) + X(i)) / 2, (Y(i - 1) + Y(i)) / 2);
    ctx.stroke();
  }
  function penTail(ctx, X, Y, pts, base, n) {
    ctx.lineWidth = penWidth(base, pts[n * 3 - 1]);
    ctx.beginPath(); ctx.moveTo((X(n - 2) + X(n - 1)) / 2, (Y(n - 2) + Y(n - 1)) / 2); ctx.lineTo(X(n - 1), Y(n - 1)); ctx.stroke();
  }

  function redrawInk(wrap, only) {
    const ls = inkLayers(wrap, false);
    if (!ls) return;
    const g = inkGeom(wrap), list = inks.get(+wrap.dataset.page) || [];
    ls.forEach((c, li) => {
      if (only != null && only !== li) return;
      const ctx = c.getContext("2d");
      ctx.clearRect(0, 0, c.width, c.height);
      for (const s of list) if ((s.t === "hl") === (li === 0)) drawStroke(ctx, g, s);
      if (stroke && stroke.s && stroke.wrap === wrap && (stroke.s.t === "hl") === (li === 0)) drawStroke(ctx, g, stroke.s);
    });
  }
  const wrapsOf = (p) => book.querySelectorAll(`.page-wrap[data-page="${p}"]`);
  function redrawPage(p) { wrapsOf(p).forEach((w) => (inkLayers(w, false) ? redrawInk(w) : syncInk(w))); }

  function remember(p) {
    undoStack.push({ p, before: (inks.get(p) || []).slice() });
    if (undoStack.length > 300) undoStack.shift();
  }
  /** Undo the last change on the page(s) on screen. */
  function undoInk() {
    const visible = pagesOfSlot(currentSlot);
    for (let i = undoStack.length - 1; i >= 0; i--) {
      if (!visible.includes(undoStack[i].p)) continue;
      const { p, before } = undoStack.splice(i, 1)[0];
      inks.set(p, before); saveInk(p); redrawPage(p);
      return;
    }
  }

  // ---------- drawing ----------
  const canDraw = (e) => e.pointerType === "pen" || (palOpen && !sawPencil && e.isPrimary && e.button === 0);
  function toPage(e) {
    const g = stroke.g;
    return [(e.clientX - g.left - g.ox) / g.pw, (e.clientY - g.top - g.oy) / g.ph];
  }
  const r4 = (v) => Math.round(v * 1e4) / 1e4;

  book.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "pen" && !sawPencil) { sawPencil = true; store.set("sawPencil", true); updatePalette(); }
    if (stroke || !canDraw(e)) return;
    const wrap = e.target.closest && e.target.closest(".page-wrap");
    if (!wrap) return;
    e.preventDefault();
    if (!inkState.show) { inkState.show = true; store.set("inkShow", true); document.body.classList.remove("ink-hidden"); }
    const p = +wrap.dataset.page;
    // A stylus held eraser-end down (or with its eraser button) erases, whatever tool is picked.
    const tool = e.button === 5 || e.buttons & 32 ? "eraser" : inkState.tool;
    stroke = { id: e.pointerId, wrap, p, g: inkGeom(wrap), tool, last: null, pen: e.pointerType === "pen" };
    if (tool === "eraser") { stroke.before = (inks.get(p) || []).slice(); stroke.erased = false; }
    else {
      inkLayers(wrap, true);
      stroke.s = { t: tool, c: inkState.color[tool], w: INK_TOOLS[tool].w, p: [] };
    }
    try { book.setPointerCapture(e.pointerId); } catch { /* fine without */ }
    addPoints(e, [e]);
  });
  book.addEventListener("pointermove", (e) => {
    if (!stroke || e.pointerId !== stroke.id) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    addPoints(e, evs.length ? evs : [e]);
  });
  function addPoints(e, evs) {
    const st = stroke;
    if (st.tool === "eraser") { for (const ev of evs) erase(st, ev); return; }
    const pts = st.s.p, startN = pts.length / 3;
    for (const ev of evs) {
      if (st.last && Math.hypot(ev.clientX - st.last[0], ev.clientY - st.last[1]) < 0.7) continue;
      st.last = [ev.clientX, ev.clientY];
      const [x, y] = toPage(ev);
      // A pencil reports how hard it presses; a mouse or finger gets the middle width.
      const pr = ev.pointerType === "pen" && ev.pressure > 0 ? ev.pressure : 0.5;
      pts.push(r4(x), r4(y), Math.round(pr * 100) / 100);
    }
    const n = pts.length / 3;
    if (n === startN) return;
    if (st.s.t === "hl") { redrawInk(st.wrap, 0); return; }
    const c = st.wrap.querySelector(".ink-hi"), ctx = c.getContext("2d"), g = st.g, k = c.k;
    const X = (i) => (g.ox + pts[i * 3] * g.pw) * k, Y = (i) => (g.oy + pts[i * 3 + 1] * g.ph) * k;
    ctx.strokeStyle = inkColor(st.s.c); ctx.lineCap = ctx.lineJoin = "round";
    for (let i = Math.max(1, startN); i < n; i++) penSeg(ctx, X, Y, pts, st.s.w * g.ph * k, i);
  }
  /** Remove every stroke that passes under the eraser. */
  function erase(st, ev) {
    const list = inks.get(st.p);
    if (!list || !list.length) return;
    const g = st.g, x = ev.clientX - g.left - g.ox, y = ev.clientY - g.top - g.oy;
    const keep = list.filter((s) => {
      const reach = 10 + (s.w * g.ph) / 2, pts = s.p;
      for (let i = 0; i < pts.length; i += 3) {
        const ax = pts[i] * g.pw, ay = pts[i + 1] * g.ph;
        const bx = i + 3 < pts.length ? pts[i + 3] * g.pw : ax, by = i + 3 < pts.length ? pts[i + 4] * g.ph : ay;
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
        const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
        if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= reach) return false;
      }
      return true;
    });
    if (keep.length !== list.length) { inks.set(st.p, keep); st.erased = true; redrawPage(st.p); }
  }
  function endStroke(e) {
    if (!stroke || e.pointerId !== stroke.id) return;
    const st = stroke;
    stroke = null;
    ignoreClickUntil = performance.now() + 400;
    // The first time the pencil writes, bring up the tools — after the stroke, so the page never moves under it.
    if (st.pen && !palOpen) setTimeout(openPalette, 0);
    if (st.tool === "eraser") {
      if (st.erased) { undoStack.push({ p: st.p, before: st.before }); saveInk(st.p); }
      return;
    }
    if (e.type === "pointercancel" && st.s.p.length < 9) { redrawInk(st.wrap); return; }
    remember(st.p);
    if (!inks.has(st.p)) inks.set(st.p, []);
    inks.get(st.p).push(st.s);
    saveInk(st.p);
    redrawPage(st.p);
  }
  book.addEventListener("pointerup", endStroke);
  book.addEventListener("pointercancel", endStroke);
  // Writing must never scroll the page: stop the touch that carries the pencil (and, while
  // writing, a resting palm) before the browser turns it into a swipe.
  book.addEventListener("touchstart", (e) => {
    if (stroke || [...e.touches].some((t) => t.touchType === "stylus") || (palOpen && !sawPencil)) e.preventDefault();
  }, { passive: false });
  book.addEventListener("touchmove", (e) => { if (stroke) e.preventDefault(); }, { passive: false });

  // ---------- tools ----------
  function openPalette() {
    if (palOpen) return;
    palOpen = true;
    inkbar.hidden = false;
    updatePalette();
    layoutBook();
  }
  function closePalette() {
    if (!palOpen) return;
    palOpen = false;
    inkbar.hidden = true;
    updatePalette();
    layoutBook();
  }
  function updatePalette() {
    // Without a pencil, a finger writes while the tools are open, so the book stops swiping.
    document.body.classList.toggle("ink-finger", palOpen && !sawPencil);
    $("#btn-ink").classList.toggle("on", palOpen);
    inkbar.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("sel", b.dataset.tool === inkState.tool));
    const box = $("#ink-colors");
    box.replaceChildren();
    const t = INK_TOOLS[inkState.tool];
    box.hidden = !t;
    if (!t) return;
    for (const c of t.colors) {
      const b = el("button", "swatch" + (inkState.tool === "hl" ? " hl" : "") + (inkState.color[inkState.tool] === c ? " sel" : ""));
      b.style.setProperty("--c", c === "ink" ? "var(--ink)" : c);
      b.setAttribute("aria-label", "Colour");
      b.addEventListener("click", () => { inkState.color[inkState.tool] = c; store.set("inkColor", inkState.color); updatePalette(); });
      box.append(b);
    }
  }
  inkbar.querySelectorAll("[data-tool]").forEach((b) => b.addEventListener("click", () => {
    inkState.tool = b.dataset.tool; store.set("inkTool", inkState.tool); updatePalette();
  }));
  $("#btn-ink").addEventListener("click", () => {
    if (palOpen) { closePalette(); return; }
    chromeOn = false; top.hidden = bottom.hidden = true; document.body.classList.remove("chrome-on");
    openPalette();
  });
  $("#ink-done").addEventListener("click", closePalette);
  $("#ink-undo").addEventListener("click", undoInk);
  $("#ink-clear").addEventListener("click", () => {
    const pages = pagesOfSlot(currentSlot).filter((p) => (inks.get(p) || []).length);
    if (!pages.length) return;
    if (!confirm(pages.length > 1 ? "Clear all pencil marks on these two pages?" : "Clear all pencil marks on this page?")) return;
    for (const p of pages) { remember(p); inks.set(p, []); saveInk(p); redrawPage(p); }
  });
  updatePalette();

  // ---------- listen: follow a recitation word by word and mark mistakes ----------
  // The listening engine is Tilawa (MIT, tilawa.dev). It runs on the device: the first use downloads
  // its model, which is then kept, and the voice is never sent anywhere. The app follows whatever is
  // recited, anywhere in the Quran, and marks a word that was wrong, missed or skipped.
  const listenbar = $("#listenbar"), toastEl = $("#toast");
  const listen = {
    on: false, busy: false,
    tilawa: null,          // the loaded engine, kept for the next recitation
    tier: "",              // which model it was loaded with
    bleeped: new Set(),    // mistakes already sounded, so each one bleeps once
    bleptAt: new Map(),    // word key -> when it last bleeped
    firstAt: -1,           // where in the mushaf this recitation was first followed (see wordOrder)
    session: null, mic: null, prepared: null, wake: null,
    now: null,             // key of the word being recited
    said: new Set(),       // words the engine has followed the reciter through in this recitation
    runStart: "", runEnd: "",   // the unbroken run of words being followed now
    marks: new Map(),      // word key -> { cls, label, id }
    ids: new Map(),        // mistake id -> its word keys
    far: null,             // a place heard away from the open page: { p, s, a }
    status: "",
  };
  const LETTERS = {
    h_ha: "ه / ح", ain_hamza: "ع / ء", sad_sin: "ص / س", dad_dal: "ض / د", ta_ta: "ط / ت", qaf_kaf: "ق / ك",
    dhal_zay: "ذ / ز", tha_sin: "ث / س", zha_dhal: "ظ / ذ", kha_ha: "خ / ح", shin_sin: "ش / س",
  };
  const MISTAKES = {
    wrong_word: ["err", "Wrong word"], added_word: ["err", "An extra word was said here"],
    omitted_word: ["miss", "Missed word"], skipped_passage: ["miss", "Skipped"],
    short_vowel: ["pron", "Vowel (ḥarakah)"], long_vowel: ["pron", "Long vowel"], vowel_length: ["pron", "Vowel length"],
    missing_shadda: ["pron", "Shaddah missed"], madd_natural: ["pron", "Madd held too short"],
    tafkheem: ["pron", "Heavy / light letter"], ghunna: ["pron", "Ghunnah"], qalqalah: ["pron", "Qalqalah"],
  };
  function mistakeKind(c) {
    if (MISTAKES[c]) return MISTAKES[c];
    if (c.startsWith("consonant_")) return ["pron", "Letter: " + (LETTERS[c.slice(10)] || "makhraj")];
    return ["pron", "Pronunciation"];
  }

  /** A word's place in the mushaf as one number, for comparing which of two words comes first. */
  function wordOrder(k) {
    const [s, a, w] = k.split(":").map(Number), v = verseIndex.get(s + ":" + a);
    return v ? v.i * 1000 + w : -1;
  }
  /** The ayah at the top of the open page, where a reciter most likely begins, to its surah's end. */
  function openPassage() {
    const p = pagesOfSlot(currentSlot)[0];
    const v = verses.find((x) => x.wp.includes(p));
    return v ? { surah: v.s, fromAyah: v.a, toAyah: M.surahs[v.s - 1][3] } : null;
  }
  const keyOf = (w) => { const k = `${w.surah}:${w.ayah}:${w.word}`; return wordAlias.get(k) || k; };
  const wordEls = (k) => book.querySelectorAll(`.w[data-k="${k}"]`);
  /** Show a word's marks (called for every word as its page is drawn, and whenever a mark changes). */
  function paintWord(e) {
    const k = e.dataset.k, m = listen.marks.get(k);
    e.classList.remove("flag", "err", "miss", "pron", "maybe");
    if (m) e.classList.add("flag", m.cls);
    e.classList.toggle("now", listen.now === k);
  }
  const repaint = (k) => wordEls(k).forEach(paintWord);
  /** The word after a key, in mushaf order (null after the last word of the Quran). */
  function nextKey(k) {
    const [s, a, w] = k.split(":").map(Number), v = verseIndex.get(s + ":" + a);
    if (!v) return null;
    for (let n = w + 1; n <= v.wp.length; n++) if (!wordAlias.has(`${s}:${a}:${n}`)) return `${s}:${a}:${n}`;
    const nv = verses[v.i + 1];
    return nv ? `${nv.s}:${nv.a}:1` : null;
  }
  function pageOfKey(k) {
    const [s, a, w] = k.split(":").map(Number), v = verseIndex.get(s + ":" + a);
    return v ? v.wp[w - 1] || v.p : 0;
  }

  let toastT = 0;
  function toast(text, ms = 3200) {
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => { toastEl.hidden = true; }, ms);
  }
  /** Tapping a mark says what was heard, and lets the reciter say the mark was wrong. */
  let markOpen = null;
  function explainMark(e) {
    const m = listen.marks.get(e.dataset.k);
    if (!m) return;
    markOpen = e.dataset.k;
    $("#mark-text").textContent = m.label;
    $("#mark-note").textContent = m.kind === "harakat" ? "If you read it right, say so: the ḥarakāt check then marks a little less, to fit your voice." : "";
    $("#mark-sheet").showModal();
  }
  $("#mark-right").addEventListener("click", () => {
    const k = markOpen, m = k && listen.marks.get(k);
    $("#mark-sheet").close();
    if (!m) return;
    logLine(`reader says ${k} was read right: "${m.label}"`);
    // Each wrong ḥarakāt mark raises the bar for its kind (vowels or letters) just past that mark's
    // evidence, up to a limit, so the same strength of evidence is not marked on this voice again.
    let tuned = false;
    for (const t of m.tune || []) {
      const want = Math.min(8, Math.round((t.beyond + 0.5) * 10) / 10);
      if (want > (state.hkExtra[t.group] || 0)) { state.hkExtra[t.group] = want; tuned = true; }
    }
    if (tuned) { store.set("hkExtra", state.hkExtra); logLine(`ḥarakāt check tuned to this voice: vowels +${state.hkExtra.vowels}, letters +${state.hkExtra.letters}`); showTuning(); }
    dropMark(m.id);
    updateListenBar();
  });

  function setNow(k) {
    if (listen.now === k) return;
    const old = listen.now;
    listen.now = k;
    if (old) repaint(old);
    if (k) repaint(k);
  }
  /** A short bleep the moment a mistake is marked, the way a teacher taps the desk. Once per mistake. */
  let lastBleep = 0;
  function bleep(id, key) {
    if (!state.listenBleep || !listen.on || listen.bleeped.has(id)) return;
    listen.bleeped.add(id);
    // One mistake can be reported more than once (suspected, then confirmed under another name): one bleep per word.
    if (key) { if (performance.now() - (listen.bleptAt.get(key) || -1e9) < 8000) return; listen.bleptAt.set(key, performance.now()); }
    if (performance.now() - lastBleep < 400) return;   // several marks at once (an ayah just checked) sound once
    lastBleep = performance.now();
    if (navigator.vibrate) { try { navigator.vibrate(70); } catch { /* not allowed here */ } }
    // It plays on the microphone's own audio context, which the tap that started listening has unlocked.
    const ctx = listen.prepared && listen.prepared.context;
    if (!ctx || ctx.state !== "running") return;
    try {
      const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime;
      osc.type = "sine"; osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t); osc.stop(t + 0.18);
    } catch { /* no sound on this device: the mark on the page still shows */ }
  }
  function addMark(id, keys, cls, label, kind) {
    const before = listen.marks.get(keys[0]);
    if (!before || before.id !== id || before.label !== label) logLine(`marked ${keys[0]}${keys.length > 1 ? " (+" + (keys.length - 1) + " words)" : ""}: ${label}`);
    bleep(id, keys[0]);
    dropMark(id);
    listen.ids.set(id, keys);
    for (const k of keys) { listen.marks.set(k, { cls, label, id, kind, at: (before && before.at) || performance.now() }); repaint(k); }
  }
  function dropMark(id, why) {
    const keys = listen.ids.get(id);
    if (!keys) return;
    if (why) logLine(`mark on ${keys[0]} withdrawn (${why})`);
    listen.ids.delete(id);
    for (const k of keys) if ((listen.marks.get(k) || {}).id === id) { listen.marks.delete(k); repaint(k); }
  }
  function clearMarks() {
    const keys = [...listen.marks.keys()];
    listen.marks.clear(); listen.ids.clear();
    keys.forEach(repaint);
  }
  /** Record the words followed so far: the engine reports the unbroken run it has heard, up to the current word. */
  function noteSaid(span, k) {
    listen.said.add(k);
    if (!span) return;
    const start = keyOf(span.start), end = keyOf(span.end);
    // Same run as before: only the new words at its end. A new run (after a jump or a skip): all of it.
    let from = start === listen.runStart && listen.runEnd ? listen.runEnd : start;
    listen.runStart = start; listen.runEnd = end;
    for (let n = 0; from && n < 3000; from = nextKey(from), n++) {
      listen.said.add(from);
      if (from === end) break;
    }
  }
  /** A skipped passage is reported by its first word: it runs on to the next word that was heard. */
  function skippedRun(first) {
    const run = [first];
    for (let k = nextKey(first), n = 0; k && n < 600; k = nextKey(k), n++) {
      if (listen.said.has(k)) return run;
      run.push(k);
    }
    return [first];   // nothing was heard after it yet: mark only where it starts
  }

  /** Keep the page being recited on screen. A place far from the open page is offered, not jumped to. */
  function follow(k) {
    const p = pageOfKey(k);
    if (!p || pagesOfSlot(currentSlot).includes(p)) { listen.far = null; return; }
    if (Math.abs(slotOfPage(p) - currentSlot) <= 1) { listen.far = null; goTo(p); return; }
    const [s, a] = k.split(":").map(Number);
    listen.far = { p, s, a };
  }

  function onListenEvent(e) {
    if (e.type === "position") {
      if (!listen.on) return;   // the last events of a take that was just stopped
      const o = e.observed && e.observed[0];
      if (e.state === "locked" && o) {
        const k = keyOf(o.word);
        const firstLock = listen.firstAt < 0;
        if (firstLock) listen.firstAt = wordOrder(o.span ? keyOf(o.span.start) : k);
        trackWord(k, e.timeMs, firstLock && o.span ? keyOf(o.span.start) : null);
        noteSaid(o.span, k);
        setNow(k);
        follow(k);
        listen.status = "follow";
      } else if (e.state === "lost") { if (listen.status !== "lost") logLine("lost the place"); listen.status = "lost"; }
      else if (listen.status !== "follow") listen.status = "hear";
    } else if (e.type === "checker") {
      if (e.state === "resolved") dropMark(e.id, "corrected or explained");
      else if (e.state === "uncertain") {
        // Too unclear to call a mistake, but something was heard differently here: it stays as a soft mark.
        const keys = listen.ids.get(e.id);
        if (keys && (listen.marks.get(keys[0]) || {}).id === e.id) addMark(e.id, [keys[0]], "maybe", "Unclear: possibly a mistake here", "unclear");
      } else if (e.state === "suspected" && !e.due) {
        // The follower suspects a mistake within half a second and confirms it a second or more later.
        // In testing it suspected nothing in thousands of correctly recited words, so the word is marked
        // (and bleeped) at once, softly; the mark firms up when confirmed and goes if it is withdrawn.
        const first = keyOf(e.location), had = listen.marks.get(first);
        if (listen.ids.has(e.id) || (had && had.cls !== "pron") || listen.firstAt < 0 || wordOrder(first) < listen.firstAt) return;
        if (!/^(wrong_word|added_word|omitted_word|skipped_passage)$/.test(e.errorClass)) return;
        // After a real mistake the follower briefly doubts words further back in the same ayah and then
        // withdraws it: a suspicion behind a mark just made waits for confirmation.
        const ayah = first.slice(0, first.lastIndexOf(":") + 1), at = wordOrder(first);
        for (const [k, m] of listen.marks) if (m.cls !== "pron" && k.startsWith(ayah) && wordOrder(k) > at && performance.now() - (m.at || 0) < 8000) return;
        addMark(e.id, [first], "maybe", "Something was different here", "suspected");
      } else if (e.state === "confirmed" || e.due) {
        const [cls, label] = mistakeKind(e.errorClass), first = keyOf(e.location);
        // A pronunciation mark only counts on a word the reciter was actually followed through. When a
        // reciter moves to another place, the engine can briefly try the new words against the wrong ayah.
        if (cls === "pron" && !listen.said.has(first)) return;
        // The engine is told the top of the open page as the likely start. A reciter who begins further
        // down has not missed, or misread, what comes before: the engine was only trying their first words
        // against the top of the page. So nothing is marked ahead of where they were first followed.
        if (cls !== "pron" && (listen.firstAt < 0 || wordOrder(first) < listen.firstAt)) return;
        // A skip still being weighed shows only where it starts; once confirmed, the whole stretch is marked.
        addMark(e.id, e.errorClass === "skipped_passage" && e.state === "confirmed" ? skippedRun(first) : [first], cls, label, e.errorClass);
      }
    } else return;
    updateListenBar();
  }

  function updateListenBar() {
    const n = listen.ids.size, active = listen.on || listen.busy;
    const show = active || n > 0;
    if (listenbar.hidden === show) { listenbar.hidden = !show; layoutBook(); }
    listenbar.classList.toggle("live", listen.on);
    document.body.classList.toggle("listening", listen.on);
    $("#btn-listen").classList.toggle("on", active);
    const marked = n ? ` · ${n} marked` : "";
    let text = "";
    if (listen.busy) text = listen.status;
    else if (!listen.on) text = `${n} marked · tap a word to see why`;
    else if (listen.far) text = `Heard ${M.surahs[listen.far.s - 1][0]} ${listen.far.s}:${listen.far.a}`;
    else if (listen.status === "follow") text = "Following" + marked;
    else if (listen.status === "lost") text = "Lost your place — keep reciting" + marked;
    else if (listen.status === "hear") text = "Finding your place…" + marked;
    else text = "Listening — start reciting";
    if (listen.on && !listen.far && hk.note) text += " · " + hk.note;
    $("#listen-text").textContent = text;
    // While listening, "Go there" opens the place that was heard; afterwards, "Show" opens the first marked word.
    const review = !active && n ? firstMarkPage() : 0;
    const go = $("#listen-go");
    go.textContent = review ? "Show" : "Go there";
    go.hidden = !((listen.on && listen.far) || (review && !pagesOfSlot(currentSlot).includes(review)));
    $("#listen-stop").textContent = active ? "Stop" : "Clear";
  }
  /** The page of the earliest marked word, in mushaf order. */
  function firstMarkPage() {
    let best = null, at = Infinity;
    for (const k of listen.marks.keys()) {
      const [s, a, w] = k.split(":").map(Number), v = verseIndex.get(s + ":" + a);
      const pos = v ? v.i * 1000 + w : Infinity;
      if (pos < at) { at = pos; best = k; }
    }
    return best ? pageOfKey(best) : 0;
  }

  function micWords(err) {
    const r = err && err.reason, n = err && err.name;
    if (r === "denied" || n === "NotAllowedError") return "The microphone is blocked. Allow it for this site in your browser settings, then try again.";
    if (r === "insecure-context") return "The microphone only works on a secure (https) page.";
    if (r === "unavailable" || n === "NotFoundError") return "No microphone was found.";
    if (n === "TilawaLoadError" || n === "ModelIntegrityError") return "Could not download the listening model. Check your connection and try again.";
    if (n === "ModelBudgetError") return "This device does not have enough memory for the listening model.";
    return "Listening could not start on this device.";
  }

  function loadTilawa() {
    // "auto" is the engine's own choice: the small model on phones and tablets, the large one on computers.
    const tier = state.listenFull ? "full" : "auto";
    if (listen.tilawa && listen.tier === tier) return Promise.resolve(listen.tilawa);
    const old = listen.tilawa;
    listen.tilawa = null;
    return Promise.resolve(old && old.dispose()).catch(() => {}).then(() => import("./vendor/tilawa.js")).then((mod) => mod.createTilawa({
      tier,
      // The engine's files are served with the app: tilawa.dev removes old models when a new one is released.
      assetBase: new URL("engine/", document.baseURI).href,
      telemetry: false,     // no usage counts are sent: nothing leaves the device
      onProgress: (p) => {
        if (!listen.busy) return;
        if (p.stage === "warmup") listen.status = "Getting ready…";
        else if (!p.fromCache && p.total) listen.status = `Downloading the listening model… ${Math.round(p.fraction * 100)}%`;
        updateListenBar();
      },
    })).then((t) => { listen.tier = tier; return (listen.tilawa = t); });
  }

  /** Called straight from a tap: iOS only starts audio that was opened during the tap itself. */
  function startListen() {
    if (listen.on || listen.busy) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !AC || !window.AudioWorkletNode) {
      toast(window.isSecureContext === false ? micWords({ reason: "insecure-context" }) : "This browser can't listen. Try the latest Safari or Chrome.", 5000);
      return;
    }
    const context = new AC();
    context.resume().catch(() => {});
    const stream = navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    stream.catch(() => {});
    let released = false;
    const prepared = {
      context, stream,
      release() {
        if (released) return;
        released = true;
        stream.then((s) => s.getTracks().forEach((t) => t.stop()), () => {});
        context.close().catch(() => {});
      },
    };
    listen.prepared = prepared;
    listen.busy = true;
    listen.status = "Getting ready…";
    listen.far = null;
    listen.said.clear(); listen.runStart = listen.runEnd = ""; listen.firstAt = -1; listen.bleeped.clear(); listen.bleptAt.clear();
    resetHarakat();
    clearMarks();
    setNow(null);
    showChrome(false);
    updateListenBar();
    let session = null;
    // Ask for the microphone first, so a refusal is known before a large download starts.
    stream.then(loadTilawa).then((tilawa) => {
      if (listen.prepared !== prepared) throw { cancelled: true };   // stopped while loading
      // Telling the engine where the reciter is about to begin lets it follow from the first words
      // (about two seconds, against up to twenty when it must search the whole Quran) and report a
      // missed word as soon as it is passed. It still follows a reciter who goes anywhere else.
      // The word-follower marks wrong, missed, extra and skipped words. Its own check of sounds is
      // optional: it put marks on correctly recited words in testing. Vowels and letters are judged by
      // the ḥarakāt check at each stop.
      // A wrong word is confirmed as soon as the next word begins, not after a fixed wait.
      const policy = { pronunciation: state.listenPron, confirm: { after: "next-word" } };
      const passage = openPassage();
      logLine(`listening started on page ${state.page}` + (passage ? `, from ${passage.surah}:${passage.fromAyah}` : "") + `; word model ${tilawa.model.tier || tilawa.model.id}; ḥarakāt check ${state.listenHarakat ? state.harakatSet + (state.hkExtra.vowels || state.hkExtra.letters ? ` (tuned: vowels +${state.hkExtra.vowels}, letters +${state.hkExtra.letters})` : "") + `, ${Math.max(0, ...Object.values(state.hkVoice || {}).map((v) => v.length))} places heard of this voice` : "off"}`);
      try { session = passage ? tilawa.startMemorization(passage, policy) : tilawa.startFreeRecitation(policy); }
      catch (err) { if (!(err instanceof RangeError)) throw err; session = tilawa.startFreeRecitation(policy); }
      startHarakat(session);
      session.subscribe(onListenEvent);
      return tilawa.listen(session, { prepared, onError: (err) => { if (!err || err.name !== "SessionEndedError") stopListen(micWords(err)); } });
    }).then((mic) => {
      if (listen.prepared !== prepared) { mic.stop().catch(() => {}); return; }
      listen.session = session; listen.mic = mic;
      listen.busy = false; listen.on = true; listen.status = "";
      store.set("listenUsed", true);
      keepAwake(true);
      updateListenBar();
    }).catch((err) => {
      prepared.release();
      if (session) session.dispose();
      if (listen.prepared !== prepared) return;
      listen.prepared = null; listen.busy = false;
      updateListenBar();
      if (!err || !err.cancelled) { console.error(err); toast(micWords(err), 6000); }
    });
  }

  /** Stop listening. The marks stay on the page for review until they are cleared or a new recitation starts. */
  function stopListen(message) {
    if (!listen.on && !listen.busy) return;
    const { mic, session, prepared } = listen;
    listen.on = listen.busy = false;
    listen.mic = listen.session = listen.prepared = null;
    listen.far = null; listen.status = "";
    keepAwake(false);
    setNow(null);
    updateListenBar();
    logLine("listening stopped" + (message ? ": " + message : ""));
    if (message) toast(message, 6000);
    if (!mic) { if (prepared) prepared.release(); return; }
    // Ending the take settles every mistake still being weighed; those events arrive before this resolves.
    mic.stop().catch(() => {}).then(() => { endHarakat(); if (session) session.dispose(); updateListenBar(); });
  }

  // Keep the screen on while listening: a mushaf on a stand is not being touched.
  function keepAwake(on) {
    if (!on) { if (listen.wake) listen.wake.release().catch(() => {}); listen.wake = null; return; }
    if (!navigator.wakeLock || listen.wake) return;
    navigator.wakeLock.request("screen").then((w) => {
      if (!listen.on) { w.release().catch(() => {}); return; }
      listen.wake = w;
      w.addEventListener("release", () => { if (listen.wake === w) listen.wake = null; });
    }).catch(() => {});
  }
  document.addEventListener("visibilitychange", () => {
    // In the background the browser cuts the microphone, so stop cleanly; back in front, keep the screen on again.
    if (document.hidden) stopListen();
    else if (listen.on) keepAwake(true);
  });

  const listenIntro = $("#listen-intro");
  $("#btn-listen").addEventListener("click", () => {
    if (listen.on || listen.busy) { stopListen(); return; }
    if (store.get("listenUsed", false)) startListen();
    else listenIntro.showModal();
  });
  $("#listen-start").addEventListener("click", () => { listenIntro.close(); startListen(); });
  $("#listen-stop").addEventListener("click", () => {
    if (listen.on || listen.busy) stopListen();
    else { clearMarks(); updateListenBar(); }
  });
  $("#listen-go").addEventListener("click", () => {
    const p = listen.on && listen.far ? listen.far.p : firstMarkPage();
    if (!p) return;
    listen.far = null;
    goTo(p, false);
    updateListenBar();
  });

  // ---------- harakat: check each ayah after it is recited (Quran Lab's TajweedFormer) ----------
  // Tilawa follows the words live. This second listener hears the sounds: when the reciter pauses at
  // the end of an ayah, that ayah's audio is handed to Quran Lab's model on this device and the
  // documented feedback engine (feedback/engine.js) says where a vowel or letter was heard differently
  // from the ayah. A stretch is whatever was recited between two stops: a whole ayah, the part of an
  // ayah up to a waqf sign, or ayahs read on one into the next. It is judged once, whole, after the
  // reciter has stopped, never while it is being recited.
  const hk = {
    api: null, loading: null,   // the checker, and the promise of it while the model loads
    buf: [],                    // the last few seconds of microphone audio: [{ t (ms), pcm (16 kHz) }]
    words: [],                  // the words followed, in the order heard: [{ k, t (ms, when its sound began) }]
    taken: 0,                   // how many of `words` earlier stretches used
    take: null,                 // the stretch being heard now by Quran Lab's model
    jobs: 0, note: "",
    live: false,
    unplaced: false,            // a stop came before the follower had found the place, so that stretch was not checked
  };
  // This much silence after recitation is a stop: Quran Lab's model hears it, not the loudness of the
  // room, so a breath or background noise does not hide it.
  const STOP_MS = 500;
  const HK_TAIL_MS = 8000;      // audio kept in case a stretch has to begin a moment in the past
  // What was and was not checked, and why: shown in Display → Listening log, to copy and send when
  // something looks wrong.
  const listenLog = [];
  function logLine(text) {
    const d = new Date(), time = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
    listenLog.push(time + "  " + text);
    if (listenLog.length > 400) listenLog.splice(0, 100);
    console.debug("listen:", text);
  }
  const hkLog = (...a) => logLine("ḥarakāt: " + a.join(" "));
  function resetHarakat() {
    if (hk.take) hk.take.cancel();
    hk.buf = []; hk.words = []; hk.taken = 0; hk.take = null; hk.note = ""; hk.live = false; hk.unplaced = false;
  }
  function harakatKey() {
    // The web key is public by design and works only from this site's address. A local copy of the
    // app uses its own development key from a file that is never committed.
    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    const get = (f) => fetch(f, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((j) => j && j.key).catch(() => null);
    return (local ? get("quranlab.local.json") : Promise.resolve(null)).then((k) => k || get("quranlab.json"));
  }

  function loadHarakat() {
    if (hk.api) return Promise.resolve(hk.api);
    if (hk.loading) return hk.loading;
    hk.note = "preparing ḥarakāt check";
    hk.loading = harakatKey().then((key) => {
      if (!key) throw new Error("No Quran Lab key is set up for this site.");
      return import("./feedback/harakat.js").then((mod) => (hk.mod = mod).createHarakat({
        key,
        onProgress: (f) => { if (f < 1) { hk.note = `downloading ḥarakāt model ${Math.round(f * 100)}%`; updateListenBar(); } },
      }));
    }).then((api) => {
      hk.api = api; hk.loading = null; hk.note = api.canJudge ? "" : "ḥarakāt check unavailable";
      updateListenBar();
      return api;
    }).catch((err) => {
      console.error(err);
      hk.loading = null; hk.note = "ḥarakāt check unavailable";
      updateListenBar();
      toast(err && err.code === "needs_connection" ? "The ḥarakāt check needs a connection the first time." : "The ḥarakāt check could not start. Listening continues without it.", 5000);
      return null;
    });
    return hk.loading;
  }

  function startHarakat(session) {
    if (!state.listenHarakat) return;
    hk.live = true;
    // The same 16 kHz audio the word-follower hears, on the same clock as its events. It goes straight
    // into the take being heard, so that when the reciter stops only the judging is left to do.
    session.onAudio((pcm, startMs) => {
      const copy = pcm.slice();
      hk.buf.push({ t: startMs, pcm: copy });
      while (hk.buf.length > 1 && startMs - hk.buf[0].t > HK_TAIL_MS) hk.buf.shift();
      if (hk.take) hk.take.push(copy);
    });
    const ready = !!hk.api;
    loadHarakat().then((api) => {
      if (!api || !api.canJudge || !hk.live || hk.take) return;
      // A model that finished loading in the middle of a recitation joins it partway: that first stretch is not judged.
      beginTake(hk.buf.length ? hk.buf[0].t : 0, !ready && hk.words.length > 0);
    });
  }

  /** Begin hearing a stretch, from time `from` (ms on the session clock; the audio since then is kept). */
  function beginTake(from, partial, after = -1) {
    if (!hk.api || !hk.live) return;
    let take;
    try { take = hk.api.openTake({ stopMs: STOP_MS, onEnd: (reason) => endTake(take, reason) }); }
    catch (err) { console.error(err); hkLog("could not begin a stretch:", err && (err.code || err.message)); return; }
    take.partial = !!partial; take.start = -1; take.after = after;
    for (const c of hk.buf) {
      const end = c.t + c.pcm.length / 16;
      if (end <= from) continue;
      const cut = c.t >= from ? 0 : Math.round((from - c.t) * 16);
      if (take.start < 0) take.start = c.t + cut / 16;
      take.push(cut ? c.pcm.subarray(cut) : c.pcm);
    }
    if (take.start < 0) take.start = from;
    hk.take = take;
  }

  /** A stretch has ended: the reciter stopped (the model heard the silence), or listening was stopped. */
  function endTake(take, reason) {
    if (take.done) return;
    take.done = true;
    if (hk.take === take) hk.take = null;
    const heard = take.speechStart >= 0, stopped = take.speechEnd >= 0 ? take.start + take.speechEnd : take.start + take.pushed / 16;
    // The follower gives each word the time its sound began: this stretch is the words that began before the stop.
    const said = [];
    // On a slow device the follower can report a word after the stop that followed it. Its sound was in the
    // stretch before this one, so it is not expected in this one.
    while (hk.taken < hk.words.length && hk.words[hk.taken].t <= take.after) { hk.taken++; take.late = true; }
    if (heard) while (hk.taken < hk.words.length && hk.words[hk.taken].t <= stopped + 120) said.push(hk.words[hk.taken++]);
    // When listening ends, the follower can point at the first word of the next ayah without it being said.
    const tail = said[said.length - 1];
    if (said.length > 1 && tail.t > stopped - 100 && tail.k.endsWith(":1")) { said.pop(); hk.taken--; }
    if (heard && !said.length && !hk.words.length) hk.unplaced = true;
    const st = judgeable(take, said, heard, stopped);
    // The next stretch begins in the middle of the pause. Only one take can be open: finish this one first.
    const next = () => { if (hk.live && reason !== "stopped") beginTake(stopped + STOP_MS / 2, false, heard ? stopped + 120 : take.after); };
    if (!st) { take.cancel().then(next, next); return; }
    take.finish().then(() => { next(); checkStretch(st); }, (err) => { console.error(err); hkLog(st.name, "not checked:", err && (err.code || err.message)); next(); });
  }

  /** The stretch to check, or null with the reason logged. */
  function judgeable(take, said, heard, stopped) {
    if (!heard) return null;                               // silence, or a noise that was not recitation
    if (!said.length) { hkLog("a stop with no words followed before it"); return null; }
    const first = said[0], last = said[said.length - 1], name = first.k === last.k ? first.k : `${first.k} to ${last.k}`;
    const skip = (why) => { hkLog(name, "left unchecked:", why); return null; };
    if (take.partial) return skip("the ḥarakāt model finished loading partway through it");
    // The words must run forward with none unaccounted for, and the first must be the first sound heard.
    if (first.t - (take.start + take.speechStart) > (take.late || first.late ? 700 : 2500)) return skip("its first words were not followed");
    const keys = [first.k];
    for (let k = first.k, n = 0; k !== last.k; n++) {
      k = nextKey(k);
      if (!k || n > 160) return skip("the reciter moved to another place");
      keys.push(k);
    }
    // The follower sometimes reports every second or third word; a larger jump is the reciter moving. (The
    // first words of a recitation come before it has found the place, so that first step can be any size.)
    let at = 0;
    for (const [n, w] of said.entries()) {
      const i = keys.indexOf(w.k, at);
      if (i < 0 || (i - at > 3 && !(n === 1 && said[0].run))) return skip("the reciter went back or moved on");
      at = i;
    }
    if (keys.length < 2) return skip("a single word");
    if (stopped - take.start > 200000) return skip("too long");
    return { name, keys, take, at: performance.now() };
  }

  /** Called for every word the reciter is followed onto, with the time its sound began. */
  function trackWord(k, t, runStart) {
    if (!hk.live) return;
    const last = hk.words[hk.words.length - 1];
    if (last && last.k === k) return;
    // The first words of a recitation are heard before the follower has found the place: it then says
    // where the run it heard began, and that is where this stretch begins.
    // If the reciter had already stopped once by then, the run began in a stretch that is gone: begin with this word.
    const late = !hk.words.length && hk.unplaced;
    if (!late && !hk.words.length && runStart && runStart !== k) hk.words.push({ k: runStart, run: true, t: hk.take && hk.take.speechStart >= 0 ? hk.take.start + hk.take.speechStart : 0 });
    hk.words.push({ k, t, late });
    if (hk.words.length > 4000) { hk.words.splice(0, 2000); hk.taken = Math.max(0, hk.taken - 2000); }
  }

  /** When listening stops, what was recited since the last stop is checked too. */
  function endHarakat() {
    if (!hk.live) return;
    hk.live = false;
    const take = hk.take;
    if (take) endTake(take, "stopped");
  }

  /** Check one stretch: the words `keys`, in order, and the finished take that heard them. */
  function checkStretch(st, settled) {
    // A skipped passage or an extra word means the sounds will not line up, so the stretch is left
    // unchecked. A word marked wrong still lines up, and a word left out is simply left out of what is
    // expected. A mark still being weighed may be withdrawn in a moment: look once more.
    const ayahs = [];
    for (const k of st.keys) {
      const [s, a, w] = k.split(":").map(Number), m = listen.marks.get(k);
      let cur = ayahs[ayahs.length - 1];
      if (!cur || cur.surah !== s || cur.ayah !== a) ayahs.push(cur = { surah: s, ayah: a, n: verseIndex.get(s + ":" + a).wp.length, from: w, to: w, omit: [] });
      cur.to = w;
      if (!m || m.cls === "pron" || m.kind === "wrong_word" || m.kind === "unclear") continue;
      if (m.kind === "omitted_word" && settled) { cur.omit.push(w); continue; }
      if (m.kind === "suspected" && settled) continue;
      if (!settled) setTimeout(() => checkStretch(st, true), 4000);
      else hkLog(st.name, "left unchecked: it has a skipped passage or an extra word");
      return;
    }
    hk.jobs++;
    if (hk.api) { hk.note = "checking ḥarakāt"; updateListenBar(); }
    loadHarakat().then((api) => api && api.canJudge && api.check({ ayahs, take: st.take, level: state.harakatSet, extra: state.hkExtra, voice: state.hkVoice, madd: state.listenMadd, qalqalah: state.listenQalqalah })).then((r) => {
      hkLog(st.name, r && r.flags ? `checked ${r.checked} places, ${r.flags.length} marked${r.fitted ? " (bar fitted to this voice)" : ""}, ${((performance.now() - st.at) / 1000).toFixed(1)} s after the stop was heard` : r && r.skipped || "not checked");
      // What was heard of this reciter, for the careful level to fit itself to: kept on this device only.
      if (r && r.voice && hk.mod) { state.hkVoice = hk.mod.hearVoice(state.hkVoice, r.voice); store.set("hkVoice", state.hkVoice); showTuning(); }
      if (!r || !r.flags) return;
      const perWord = new Map();
      for (const f of r.flags) { const raw = `${f.surah}:${f.ayah}:${f.word}`, key = wordAlias.get(raw) || raw; perWord.set(key, [...(perWord.get(key) || []), f]); }
      for (const [key, fs] of perWord) {
        const had = listen.marks.get(key);
        if (had && had.cls !== "pron") {
          // The word-follower already marked this word. If one vowel is all that differed, say which.
          if (/^(wrong_word|unclear|suspected)$/.test(had.kind) && fs.length === 1 && /^(vowel_|short_to_long|long_to_short)/.test(fs[0].cls)) had.label = fs[0].label;
          continue;
        }
        addMark(`hk:${key}`, [key], "pron", fs.map((f) => f.label).join(" · "), "harakat");
        // Kept so that "I read it right" can raise the bar by just enough for this mark not to show again.
        listen.marks.get(key).tune = fs.filter((f) => f.group && f.beyond != null).map((f) => ({ group: f.group, beyond: f.beyond }));
      }
    }).catch((err) => console.error(err)).then(() => {
      if (--hk.jobs === 0 && hk.api) hk.note = "";
      updateListenBar();
    });
  }

  // ---------- install (Android: one-tap install; in-app browsers can't install, so send people to Chrome) ----------
  const ua = navigator.userAgent;
  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const inAppBrowser = /FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|TikTok|musical_ly|Telegram|WhatsApp|GSA\/|; wv\)/i.test(ua);
  const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  let installPrompt = null;
  const banner = $("#install-banner");

  function installHow() {
    if (installed) return "";
    if (inAppBrowser) return isIOS ? "Open this page in Safari first (share menu → Open in Safari), then Share → Add to Home Screen."
                                   : "Open this page in Chrome first (⋮ menu → Open in Chrome), then tap Install.";
    if (installPrompt) return "Adds the Quran app to your home screen and works offline.";
    if (isIOS) return "In Safari: Share → Add to Home Screen.";
    if (isAndroid) return "In Chrome: ⋮ menu → Install app (or Add to Home screen).";
    return "Use your browser's Install or Add to Home Screen option.";
  }
  function updateInstallUI() {
    const row = $("#install-row");
    row.hidden = installed;
    $("#install-how").textContent = installHow();
    $("#install-btn").hidden = !installPrompt;
  }
  function showBanner() {
    if (installed || store.get("installDismissed", false)) return;
    if (inAppBrowser) {
      $("#install-text").textContent = "To install the Quran app, open it in " + (isIOS ? "Safari." : "Chrome.");
      if (isAndroid) {
        const a = $("#install-open");
        a.href = "intent://" + location.host + location.pathname + "#Intent;scheme=https;package=com.android.chrome;end";
        a.hidden = false;
      }
      banner.hidden = false;
    } else if (installPrompt) {
      $("#install-text").textContent = "Install the Quran app on your phone — it works offline.";
      $("#install-go").hidden = false;
      banner.hidden = false;
    }
  }
  async function runInstall() {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    installPrompt = null;
    banner.hidden = true;
    updateInstallUI();
  }
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();          // show our own button instead of Chrome's mini bar
    installPrompt = e;
    updateInstallUI();
    showBanner();
  });
  addEventListener("appinstalled", () => { installPrompt = null; banner.hidden = true; store.set("installDismissed", true); });
  $("#install-go").addEventListener("click", runInstall);
  $("#install-btn").addEventListener("click", runInstall);
  $("#install-x").addEventListener("click", () => { banner.hidden = true; store.set("installDismissed", true); });
  updateInstallUI();
  showBanner();

  // ---------- start ----------
  applyTheme(state.theme);
  document.body.classList.toggle("ruled", state.ruled);
  document.body.classList.toggle("ink-hidden", !inkState.show);
  Promise.all([
    fetch("mushaf.json").then((r) => r.json()),
    loadInk(),
    document.fonts.load('24px "IndoPak"', "ب"),
    document.fonts.load('24px "SurahNames"', "surah001"),
  ]).then(([data]) => {
    M = data;
    indexAyahs();
    scrub.max = pageCount();
    $("#loading").remove();
    buildSlots();
  }).catch((err) => {
    $("#loading").textContent = "Could not load the mushaf. Check your connection and reopen.";
    console.error(err);
  });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("sw.js").then((r) => r.update()).catch(() => {}));
  }
})();
