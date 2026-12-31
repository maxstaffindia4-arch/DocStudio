"use strict";

window.LetterStudio = (() => {
  const $ = id => document.getElementById(id);
  const W = 2480, H = 3508;
  const DEF = { scale: 99.75, x: -3, y: 30, wm: 40, blend: "darken" };
  let S = { ...DEF };
  try {
    Object.assign(S, JSON.parse(localStorage.getItem("padDefaults4") || "{}"));
  } catch (e) {}

  let initialized = false;
  const files = [];
  let cur = -1, page = 1, tok = 0, R = null, editOn = false, pop = null, foc = null, raf = 0;
  let cv = null, ctx = null;

  // Artwork
  const padImg = new Image(), wmImg = new Image();
  if (typeof PAD !== 'undefined') padImg.src = PAD;
  if (typeof WM !== 'undefined') wmImg.src = WM;
  const padReady = Promise.all([padImg, wmImg].map(i => i.decode().catch(() => {})));

  const FAM = '"Montserrat","Segoe UI",system-ui,sans-serif', WTS = [400, 500, 600, 700];
  const fontsReady = Promise.all(WTS.map(w => document.fonts.load(w + " 16px Montserrat").catch(() => {})));
  const mc = document.createElement("canvas").getContext("2d");
  const nat = (s, wt, z) => {
    mc.font = wt + " 100px " + FAM;
    return mc.measureText(s).width * z / 100;
  };
  const sp = s => s.split(" ").length - 1, blank = s => !s.trim(), med = a => a.sort((p, q) => p - q)[a.length >> 1] ?? 9;
  const UP = .84, DN = .27; // erase box above/below the baseline, in em

  function h(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  function icon(n) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("class", "i");
    s.innerHTML = '<use href="#i-' + n + '"/>';
    return s;
  }

  function say(t, type = "info") {
    const el = $("st");
    if (el) el.textContent = t || "";
    if (t && window.DocStudio && typeof window.DocStudio.toast === "function") {
      if (type === "success" || type === "error" || t.includes("Done") || t.includes("Saved") || t.includes("Exported") || t.includes("failed")) {
        window.DocStudio.toast(t, type);
      }
    }
  }

  /* ---------- OCR Fallback for Scanned / Image PDFs ---------- */
  let ocrWorkerPromise = null;
  let activeOcrProgress = null;

  function getOcrWorker() {
    if (!ocrWorkerPromise) {
      ocrWorkerPromise = (async () => {
        if (!window.Tesseract) {
          throw new Error("Tesseract.js library not loaded.");
        }
        const worker = await Tesseract.createWorker("eng", 1, {
          workerPath: "lib/tesseract/worker.min.js",
          corePath: "lib/tesseract",
          langPath: "lib/tesseract",
          gzip: true,
          logger: m => {
            if (activeOcrProgress && m.status === "recognizing text") {
              activeOcrProgress(Math.round((m.progress || 0) * 100));
            }
          }
        });
        return worker;
      })();
    }
    return ocrWorkerPromise;
  }

  async function ocrPage(pg, v, onProgress) {
    // 1.35 scale (~100 DPI) reduces processing by >4x while maintaining high text recognition accuracy
    const scale = 1.35;
    const ocrVp = pg.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = Math.round(ocrVp.width);
    c.height = Math.round(ocrVp.height);
    const g = c.getContext("2d");
    g.fillStyle = "#FFFFFF";
    g.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: g, viewport: ocrVp }).promise;

    const worker = await getOcrWorker();
    activeOcrProgress = onProgress || null;
    const res = await worker.recognize(c, {}, { blocks: true });
    activeOcrProgress = null;

    const items = [];
    for (const block of (res.data.blocks || [])) {
      for (const para of (block.paragraphs || [])) {
        for (const line of (para.lines || [])) {
          const baselineY_canvas = (line.baseline && line.baseline.y0) ? line.baseline.y0 : line.bbox.y1;
          const [dummyX, pdfBaselineY] = ocrVp.convertToPdfPoint(0, baselineY_canvas);
          const [bLeft, pdfTop] = ocrVp.convertToPdfPoint(line.bbox.x0, line.bbox.y0);
          const [bRight, pdfBottom] = ocrVp.convertToPdfPoint(line.bbox.x1, line.bbox.y1);
          const lineHeightPdf = Math.abs(pdfTop - pdfBottom);
          const fontSize = Math.max(8, lineHeightPdf * 0.75);

          for (const word of (line.words || [])) {
            const str = (word.text || "").trim();
            if (!str) continue;

            const [pX0, pdfTop] = ocrVp.convertToPdfPoint(word.bbox.x0, word.bbox.y0);
            const [pX1, pdfBottom] = ocrVp.convertToPdfPoint(word.bbox.x1, word.bbox.y1);
            const w = Math.max(1, pX1 - pX0);

            items.push({
              id: items.length,
              s: str,
              x: pX0,
              y: pdfBaselineY,
              size: fontSize,
              w: w,
              font: "OCR-Text",
              isOcr: true,
              bbox: {
                x0: pX0,
                x1: pX1,
                top: Math.max(pdfTop, pdfBottom),
                bottom: Math.min(pdfTop, pdfBottom)
              }
            });
          }
        }
      }
    }
    return items;
  }

  function createDataModel(pg, v, items) {
    const lines = [];
    for (const it of items) {
      let L = lines.find(l => Math.abs(l.y - it.y) < 1.2);
      if (!L) lines.push(L = { y: it.y, size: 0, items: [] });
      L.items.push(it);
      L.size = Math.max(L.size, it.size);
    }
    lines.forEach(L => L.items.sort((a, b) => a.x - b.x));
    const D = {
      pg,
      v,
      items,
      lines,
      right: Math.max(0, ...items.filter(i => i.w > 0 && !blank(i.s)).map(i => i.x + i.w)),
      wt: {}
    };
    classify(D);
    return D;
  }

  function updateDataModel(D, newItems) {
    D.items = newItems;
    const lines = [];
    for (const it of newItems) {
      let L = lines.find(l => Math.abs(l.y - it.y) < 1.2);
      if (!L) lines.push(L = { y: it.y, size: 0, items: [] });
      L.items.push(it);
      L.size = Math.max(L.size, it.size);
    }
    lines.forEach(L => L.items.sort((a, b) => a.x - b.x));
    D.lines = lines;
    D.right = Math.max(0, ...newItems.filter(i => i.w > 0 && !blank(i.s)).map(i => i.x + i.w));
    classify(D);
  }

  /* ---------- Page Text Model ---------- */
  async function pdata(f, p) {
    return f.pg[p] || (f.pg[p] = (async () => {
      const pg = await f.pdf.getPage(p);
      const tc = await pg.getTextContent();
      const v = pg.getViewport({ scale: 1 });
      const items = [];

      for (const t of tc.items) {
        if (t.str) {
          items.push({
            id: items.length,
            s: t.str,
            x: t.transform[4],
            y: t.transform[5],
            size: Math.hypot(t.transform[0], t.transform[1]),
            w: t.width,
            font: t.fontName
          });
        }
      }

      await fontsReady;
      const D = createDataModel(pg, v, items);

      // If no text layer found, run OCR in background without blocking initial preview render!
      if (items.length === 0 && window.Tesseract) {
        D.ocrPromise = (async () => {
          try {
            say("Scanning document for typos... 0%", "info");
            const ocrItems = await ocrPage(pg, v, pct => {
              say("Scanning document for typos... " + pct + "%", "info");
            });
            if (ocrItems.length > 0) {
              updateDataModel(D, ocrItems);
              say("OCR complete: " + ocrItems.length + " words scanned.", "success");
              // If viewing this page right now, update tokens and overlays immediately
              if (files[cur] === f && page === p && memo && memo.r) {
                memo.r.T = toks(D, f.ed[p] || {});
                overlays();
              }
            } else {
              say("No text found in scanned document.", "info");
            }
          } catch (err) {
            console.error("OCR error:", err);
            if (window.location.protocol === 'file:') {
              say("Note: Browsers block OCR on file:// URLs. Launch DocStudio.exe or run open-in-browser.bat.", "error");
            } else {
              say("OCR scanning failed: " + err.message, "error");
            }
          }
        })();
      }

      return D;
    })());
  }

  function classify(D) {
    const by = {}, all = {};
    for (const L of D.lines) {
      const l = L.items[L.items.length - 1];
      L.kind = L.items.some(i => blank(i.s) && i.w > 12) ? "flex" : (l && l.x + l.w >= D.right - .7 && L.items.reduce((n, i) => n + sp(i.s), 0) >= 2 ? "just" : "rag");
      for (const i of L.items) {
        if (blank(i.s) || i.w <= 0) continue;
        (all[i.font] || (all[i.font] = [])).push(i);
        if (L.kind !== "just") (by[i.font] || (by[i.font] = [])).push(i);
      }
    }
    D.wt = {};
    const has = hasMont(), rel = {};
    for (const k in all) {
      const g = by[k] || all[k];
      let best = 400, be = 9;
      for (const w of WTS) {
        const e = med(g.map(i => Math.abs(nat(i.s, w, i.size) - i.w) / i.w));
        if (e < be) { be = e; best = w; }
      }
      D.wt[k] = best;
      rel[k] = med(g.map(i => i.w / nat(i.s, 400, i.size)));
    }
    if (!has) {
      const lo = Math.min(...Object.values(rel));
      for (const k in rel) D.wt[k] = rel[k] < lo * 1.03 ? 400 : 700;
    }
  }

  function hasMont() {
    mc.font = "400 100px Montserrat,monospace";
    const a = mc.measureText("Hamburgefons").width;
    mc.font = "400 100px monospace";
    return a !== mc.measureText("Hamburgefons").width;
  }

  /* Where every piece of a line sits, after any edits */
  function place(D, L, ed) {
    const wt = i => D.wt[i.font] || 400;
    const o = L.items.map(i => ({ it: i, s: ed[i.id] ?? i.s, x: i.x, ws: 0, d: 0 }));
    const n = q => nat(q.s, wt(q.it), q.it.size);

    if (L.kind === "just") {
      o.forEach(q => {
        const k = sp(q.it.s);
        q.ws = k ? Math.max(0, (q.it.w - nat(q.it.s, wt(q.it), q.it.size)) / k) : 0;
      });
    }

    const c = o.findIndex(q => q.s !== q.it.s);
    if (c < 0) return { o, span: null };

    // For OCR documents: ONLY mark words that actually changed!
    // Never cascade changes across untouched adjacent scanned words.
    if (L.items.some(i => i.isOcr)) {
      for (const q of o) {
        if (q.s !== q.it.s) {
          q.d = 1;
        }
      }
      const dr = o.filter(q => q.d);
      return {
        o,
        tight: false,
        span: [
          Math.min(...dr.map(q => q.it.x)),
          Math.max(...dr.map(q => q.it.x + Math.max(q.it.w, n(q))))
        ]
      };
    }

    const N = o.reduce((a, q) => a + sp(q.s), 0);
    let tight = false;

    if (L.kind === "just" && N > 0) {
      const f = L.items[0], l = L.items[L.items.length - 1];
      const raw = (l.x + l.w - f.x - o.reduce((a, q) => a + n(q), 0)) / N;
      const ws = Math.max(0, raw);
      tight = raw < 0;
      let x = f.x;
      for (const q of o) {
        q.x = x;
        q.ws = ws;
        q.d = 1;
        x += n(q) + sp(q.s) * ws;
      }
    } else {
      let x = o[c].x;
      for (let k = c; k < o.length; k++) {
        const q = o[k];
        if (k > c) {
          const pv = o[k - 1].it;
          if (Math.abs(q.it.x - (pv.x + pv.w)) > .8 || (blank(q.it.s) && q.it.w > 12)) break;
          q.x = x;
        }
        q.d = 1;
        x += q.s !== q.it.s ? n(q) : q.it.w;
      }
    }

    const dr = o.filter(q => q.d);
    return {
      o,
      tight,
      span: [
        Math.min(...dr.map(q => Math.min(q.x, q.it.x))),
        Math.max(...dr.map(q => Math.max(q.x + n(q) + sp(q.s) * q.ws, q.it.x + q.it.w)))
      ]
    };
  }

  function toks(D, ed) {
    const out = [];
    for (const L of D.lines) {
      for (const q of place(D, L, ed).o) {
        const wt = D.wt[q.it.font] || 400, z = q.it.size;
        for (const m of q.s.matchAll(/\S+/g)) {
          const pre = q.s.slice(0, m.index);
          const x0 = q.x + nat(pre, wt, z) + sp(pre) * q.ws;
          out.push({
            id: q.it.id,
            a: m.index,
            t: m[0],
            x0,
            x1: x0 + nat(m[0], wt, z) + sp(m[0]) * q.ws,
            y: L.y,
            size: z,
            L,
            q,
            wt
          });
        }
      }
    }
    return out;
  }

  const core = t => {
    const m = /^([^\p{L}]*)(\p{L}[\p{L}'’]*\p{L}|\p{L})/u.exec(t);
    return m ? [m[1].length, m[1].length + m[2].length] : [0, t.length];
  };

  /* ---------- Drawing & Composition ---------- */
  function sample(g, vp, it) {
    let a, b;
    if (it.isOcr && it.bbox) {
      a = vp.convertToViewportPoint(it.bbox.x0, it.bbox.top);
      b = vp.convertToViewportPoint(it.bbox.x1, it.bbox.bottom);
    } else {
      a = vp.convertToViewportPoint(it.x, it.y + it.size * UP);
      b = vp.convertToViewportPoint(it.x + it.w, it.y - it.size * DN);
    }
    const x0 = Math.max(0, Math.min(a[0], b[0]) | 0);
    const y0 = Math.max(0, Math.min(a[1], b[1]) | 0);
    const w = Math.max(1, Math.abs(b[0] - a[0]) | 0);
    const h = Math.max(1, Math.abs(b[1] - a[1]) | 0);
    const d = g.getImageData(x0, y0, w, h).data;
    let m = 766, c = "#000000";
    for (let i = 0; i < d.length; i += 4) {
      const s = d[i] + d[i + 1] + d[i + 2];
      if (s < m) {
        m = s;
        c = "rgb(" + d[i] + "," + d[i + 1] + "," + d[i + 2] + ")";
      }
    }
    return c;
  }

  function paint(g, vp, D, ed) {
    for (const L of D.lines) {
      const r = place(D, L, ed);
      if (!r.span) continue;
      const dr = r.o.filter(q => q.d);

      for (const q of dr) {
        const col = sample(g, vp, q.it);
        if (q.it.isOcr && q.it.bbox) {
          // For OCR items, use inferred font weight and size that matches the actual bbox
          const ocrWt = D.wt[q.it.font] || 400;
          // Font size: use bbox height (more accurate than lineHeight*0.75 approximation)
          const bboxH = Math.abs(q.it.bbox.top - q.it.bbox.bottom);
          const ocrSize = bboxH > 0 ? bboxH * 0.82 : q.it.size;
          const newW = nat(q.s, ocrWt, ocrSize);
          const rightX = Math.max(q.it.bbox.x1, q.it.x + newW);

          // Erase original word bbox (plus padding), extended to cover any wider replacement
          const a = vp.convertToViewportPoint(q.it.bbox.x0, q.it.bbox.top);
          const b = vp.convertToViewportPoint(rightX, q.it.bbox.bottom);
          const ex = Math.floor(Math.min(a[0], b[0])) - 3;
          const ey = Math.floor(Math.min(a[1], b[1])) - 4;
          const ew = Math.ceil(Math.abs(b[0] - a[0])) + 6;
          const eh = Math.ceil(Math.abs(b[1] - a[1])) + 8;
          g.fillStyle = "#FFFFFF";
          g.fillRect(ex, ey, ew, eh);

          // Draw the clean replacement word at the original word's left edge baseline
          const p = vp.convertToViewportPoint(q.it.x, L.y);
          g.font = ocrWt + " " + (ocrSize * vp.scale) + "px " + FAM;
          g.fillStyle = col;
          g.fillText(q.s, p[0], p[1]);
        } else {
          // Native vector PDF text replacement
          const a = vp.convertToViewportPoint(r.span[0] - 1.5, L.y + L.size * UP);
          const b = vp.convertToViewportPoint(r.span[1] + 1.5, L.y - L.size * DN);
          g.fillStyle = "#FFFFFF";
          g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
          const p = vp.convertToViewportPoint(q.x, L.y);
          g.font = (D.wt[q.it.font] || 400) + " " + q.it.size * vp.scale + "px " + FAM;
          g.wordSpacing = q.ws * vp.scale + "px";
          g.fillStyle = col;
          g.fillText(q.s, p[0], p[1]);
          g.wordSpacing = "0px";
        }
      }
    }
  }

  async function letter(f, p, scale) {
    const D = await pdata(f, p);
    const vp = D.pg.getViewport({ scale: W * scale / 100 / D.v.width });
    const c = document.createElement("canvas");
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    const g = c.getContext("2d");
    g.fillStyle = "#FFFFFF";
    g.fillRect(0, 0, c.width, c.height);
    await D.pg.render({ canvasContext: g, viewport: vp }).promise;
    const ed = f.ed[p] || {};
    paint(g, vp, D, ed);
    return { c, vp, D, T: toks(D, ed) };
  }

  const off = c => [Math.round((W - c.width) / 2 + S.x), Math.round((H - c.height) / 2 + S.y)];

  function compose(g, c) {
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
    if (padImg.complete && padImg.naturalWidth > 0) {
      g.drawImage(padImg, 0, 0);
    }
    if (wmImg.complete && wmImg.naturalWidth > 0) {
      g.globalAlpha = Math.max(0, Math.min(1, S.wm / 100));
      g.drawImage(wmImg, 513, 1419);
      g.globalAlpha = 1;
    }
    g.globalCompositeOperation = S.blend;
    const o = off(c);
    g.drawImage(c, o[0], o[1]);
    g.globalCompositeOperation = "source-over";
  }

  async function pageCanvas(f, p, c) {
    const g = c.getContext("2d");
    await padReady;
    compose(g, (await letter(f, p, S.scale)).c);
    return c;
  }

  const blankPage = () => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    return c;
  };

  let memo = {};
  async function draw() {
    if (!cv || !ctx) {
      cv = $("cv");
      if (cv) ctx = cv.getContext("2d");
    }
    const f = files[cur];
    if (!f || !ctx) return;
    const t = ++tok;
    await padReady;
    const key = [f.id, page, S.scale, f.ver].join("|");
    if (memo.key !== key) memo = { key, r: await letter(f, page, S.scale) };
    if (t !== tok) return;
    R = memo.r;
    compose(ctx, R.c);
    overlays();
  }

  const req = () => {
    if (!raf) {
      raf = requestAnimationFrame(() => {
        raf = 0;
        draw();
      });
    }
  };

  /* ---------- Overlays & Editing ---------- */
  function box(t, lo, hi) {
    const pre = t.t.slice(0, lo), seg = t.t.slice(lo, hi);
    const x0 = t.x0 + nat(pre, t.wt, t.size) + sp(pre) * t.q.ws;
    const x1 = x0 + nat(seg, t.wt, t.size) + sp(seg) * t.q.ws;
    const a = R.vp.convertToViewportPoint(x0, t.y + t.size * UP);
    const b = R.vp.convertToViewportPoint(x1, t.y - t.size * DN);
    const o = off(R.c);
    return {
      left: (a[0] + o[0]) / W * 100 + "%",
      top: (a[1] + o[1]) / H * 100 + "%",
      width: (b[0] - a[0]) / W * 100 + "%",
      height: (b[1] - a[1]) / H * 100 + "%"
    };
  }

  function overlays() {
    const ov = $("ov");
    if (!ov) return;
    ov.replaceChildren();
    if (!R) return;
    const f = files[cur];
    for (const i of f.issues || []) {
      if (i.p !== page) continue;
      const t = R.T.find(t => t.id === i.id && t.a === i.ta);
      if (!t) continue;
      const d = h("div", "ul" + (foc === i ? " on" : ""));
      Object.assign(d.style, box(t, i.lo, i.hi));
      d.title = i.k === "dup" ? "Repeated word" : "Possible typo: " + i.word;
      d.onclick = () => openPop(i);
      ov.append(d);
    }
    if (pop) placePop();
  }

  const hit = e => {
    if (!cv || !R) return null;
    const b = cv.getBoundingClientRect();
    const o = off(R.c);
    const q = R.vp.convertToPdfPoint((e.clientX - b.left) / b.width * W - o[0], (e.clientY - b.top) / b.height * H - o[1]);
    return R.T.find(t => q[0] >= t.x0 - 1 && q[0] <= t.x1 + 1 && q[1] >= t.y - t.size * DN && q[1] <= t.y + t.size * UP);
  };

  function openPop(i) {
    const pEl = $("pop");
    if (pEl) pEl.hidden = true;
    pop = i;
    foc = i.k === "ed" ? null : i;
    if (i.p !== page) {
      page = i.p;
      ui();
      draw();
      return;
    }
    placePop();
    overlays();
  }

  function placePop() {
    const el = $("pop");
    if (!el || !R) return;
    const t = R.T.find(t => t.id === pop.id && t.a === pop.ta);
    if (!t) {
      closePop();
      return;
    }
    const first = el.hidden;
    el.hidden = false;
    const b = box(t, pop.lo, pop.hi);
    const cw = $("cw").getBoundingClientRect();
    el.style.left = Math.max(0, Math.min(parseFloat(b.left) / 100 * cw.width, cw.width - el.offsetWidth)) + "px";
    el.style.top = (parseFloat(b.top) + parseFloat(b.height)) / 100 * cw.height + 10 + "px";

    if (first) {
      $("pl").textContent = pop.k === "dup" ? "Remove the repeated word?" : "Replace “" + pop.word + "” with";
      $("pi").value = pop.k === "dup" ? "" : pop.word;
      $("pi").hidden = pop.k === "dup";
      const c = $("pc");
      c.replaceChildren();
      for (const s of pop.sug || []) {
        const btn = h("button", "sm", s);
        btn.type = "button";
        btn.onclick = () => apply(s);
        c.append(btn);
      }
      if (pop.k !== "dup") {
        $("pi").focus();
        $("pi").select();
      }
    }
  }

  function closePop() {
    pop = null;
    foc = null;
    const el = $("pop");
    if (el) el.hidden = true;
    overlays();
  }

  async function apply(rep) {
    const f = files[cur];
    const p = pop.p;
    const D = await pdata(f, p);
    const it = D.items[pop.id];
    const ed = f.ed[p] || (f.ed[p] = {});
    const s = ed[pop.id] ?? it.s;
    const a = pop.ta + pop.lo, b = pop.ta + pop.hi;
    const ns = rep === "" ? s.slice(0, a) + s.slice(b).replace(/^ /, "") : s.slice(0, a) + rep + s.slice(b);
    if (ns === s) {
      closePop();
      return;
    }
    f.hist.push(JSON.stringify(f.ed));
    if (ns === it.s) delete ed[pop.id];
    else ed[pop.id] = ns;
    closePop();
    await changed(f);
    say(D.lines.some(L => place(D, L, ed).tight) ? "That line is now tight. Check the spacing in the preview." : "");
  }

  async function changed(f) {
    f.ver++;
    ui();
    draw();
    scan(f);
  }

  /* ---------- Spell Check ---------- */
  const Spell = {
    st: "idle",
    w: null,
    cache: new Map(),
    wait: {},
    n: 0,
    init() {
      if (this.st === "ready" || this.st === "load") return;
      const startWorker = () => {
        try {
          if (!window.SPELL_SRC) { this.st = "off"; return; }
          this.w = new Worker(URL.createObjectURL(new Blob([window.SPELL_SRC], { type: "text/javascript" })));
          this.w.onmessage = e => {
            const r = this.wait[e.data.id];
            delete this.wait[e.data.id];
            if (r) r(e.data);
          };
          this.w.onerror = () => { this.st = "off"; };
          this.st = "ready";
        } catch (e) {
          this.st = "off";
        }
      };

      if (typeof window !== "undefined" && window.SPELL_SRC) {
        startWorker();
        return;
      }

      this.st = "load";
      const s = document.createElement("script");
      s.src = "lib/spell.js";
      s.onload = startWorker;
      s.onerror = () => { this.st = "off"; };
      document.head.append(s);
    },
    async check(words) {
      if (this.st === "load") {
        await new Promise(r => {
          const t = setInterval(() => {
            if (this.st !== "load") { clearInterval(t); r(); }
          }, 50);
        });
      }
      if (this.st !== "ready") return null;
      const todo = words.filter(w => !this.cache.has(w));
      if (todo.length) {
        const id = ++this.n;
        const r = await new Promise(res => {
          this.wait[id] = res;
          this.w.postMessage({ id, words: todo });
        });
        if (r.error) { this.st = "off"; return null; }
        for (const w of todo) this.cache.set(w, r.bad[w] || null);
      }
      return this.cache;
    }
  };

  const lev = (a, b) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
    }
    return d[a.length][b.length];
  };

  const mine = () => {
    try {
      return new Set(JSON.parse(localStorage.getItem("padWords") || "[]"));
    } catch (e) {
      return new Set();
    }
  };
  const ignored = new Set();

  async function scan(f) {
    const id = f.scanId = (f.scanId || 0) + 1;
    f.issues = null;
    renderReview();
    const cand = [], dups = [], skip = mine();

    for (let p = 1; p <= f.n; p++) {
      const D = await pdata(f, p);
      if (D.ocrPromise) await D.ocrPromise;
      if (id !== f.scanId) return;
      const T = toks(D, f.ed[p] || {});
      T.forEach((t, i) => {
        const nx = T[i + 1];
        if (nx && nx.L === t.L && !/[.,;:!?]$/.test(t.t)) {
          const a = t.t.toLowerCase().replace(/[^\p{L}]/gu, "");
          const b = nx.t.toLowerCase().replace(/[^\p{L}]/gu, "");
          if (a.length > 1 && a === b) {
            dups.push({ k: "dup", p, id: nx.id, ta: nx.a, lo: 0, hi: nx.t.length, word: nx.t, sug: [], y: t.y, x: nx.x0 });
          }
        }
        if (/[\d@/\\_#-]/.test(t.t)) return;
        const [l, r] = core(t.t);
        const w = t.t.slice(l, r).replace(/’/g, "'");
        if (w.length < 3 || (/^[A-Z]+$/.test(w) && w.length <= 4) || skip.has(w.toLowerCase()) || ignored.has(w.toLowerCase())) return;
        cand.push({ k: "sp", p, id: t.id, ta: t.a, lo: l, hi: r, word: w, y: t.y, x: t.x0 });
      });
    }

    const res = await Spell.check([...new Set(cand.map(c => c.word))]);
    if (id !== f.scanId) return;
    const out = [...dups];
    if (res) {
      for (const c of cand) {
        if (!res.has(c.word) || res.get(c.word) === null) continue;
        const sug = res.get(c.word);
        const d = sug.length ? lev(c.word.toLowerCase(), sug[0].toLowerCase()) : 9;
        if (/^[A-Z]/.test(c.word) && d > 1) continue; // likely proper name
        c.sug = sug;
        out.push(c);
      }
    }
    out.sort((a, b) => a.p - b.p || b.y - a.y || a.x - b.x);
    f.issues = out;
    f.spOff = !res;
    renderReview();
    overlays();
  }

  function renderReview() {
    const f = files[cur];
    const bx = $("rv");
    const rvc = $("rvc");
    if (rvc) rvc.hidden = !f;
    if (!f || !bx) return;
    bx.replaceChildren();
    const is = f.issues;
    const bd = $("rvbd");
    if (bd) {
      bd.hidden = !(is && is.length);
      bd.textContent = is ? is.length : "";
    }
    const note = (t, c) => {
      const m = h("div", "msg " + (c || ""));
      if (c) m.append(icon("ok"));
      m.append(h("span", 0, t));
      bx.append(m);
    };
    if (is === null || is === undefined) return note("Checking spelling…");
    if (!is.length) return note(f.spOff ? "Spell check isn’t available in this build." : "No typos found.", f.spOff ? "" : "ok");

    is.forEach(i => {
      const r = h("div", "iss" + (foc === i ? " on" : ""));
      const w = h("div", "iw");
      if (i.k === "dup") {
        w.append(h("b", 0, i.word), h("em", 0, "repeated word"));
      } else {
        w.append(h("b", 0, i.word));
        if (i.sug[0]) w.append(h("span", 0, "→"), h("em", 0, i.sug[0]));
      }
      w.append(h("small", 0, "Page " + i.p));
      w.onclick = () => {
        foc = i;
        if (i.p !== page) {
          page = i.p;
          ui();
          draw();
        } else {
          overlays();
        }
        renderReview();
      };
      const a = h("div", "ia");
      if (i.k === "dup" || i.sug[0]) {
        const b = h("button", "sm p", "Fix");
        b.onclick = () => {
          pop = i;
          apply(i.k === "dup" ? "" : i.sug[0]);
        };
        a.append(b);
      }
      if (i.k !== "dup") {
        const b = h("button", "sm", "Edit");
        b.onclick = () => openPop(i);
        a.append(b);
      }
      const ig = h("button", "lk", "Ignore");
      ig.onclick = () => {
        ignored.add(i.word.toLowerCase());
        scan(f);
      };
      a.append(ig);
      if (i.k !== "dup") {
        const ad = h("button", "lk", "Add to dictionary");
        ad.onclick = () => {
          const m = mine();
          m.add(i.word.toLowerCase());
          localStorage.setItem("padWords", JSON.stringify([...m]));
          scan(f);
        };
        a.append(ad);
      }
      r.append(w, a);
      bx.append(r);
    });
  }

  /* ---------- Files and UI Management ---------- */
  function sync() {
    for (const k of ["scale", "x", "y", "wm"]) {
      const input = $(k);
      const out = $("o_" + k);
      if (input) input.value = S[k];
      if (out) out.textContent = S[k] + (k === "scale" || k === "wm" ? "%" : "");
    }
    const blend = $("blend");
    if (blend) blend.value = S.blend;
  }

  async function updateThumbnails() {
    const f = files[cur];
    const bar = $("thumbs-bar");
    const list = $("thumbs-list");
    const cnt = $("thumbs-count");

    if (!bar || !list) return;

    if (!f || f.n <= 1) {
      bar.hidden = true;
      list.replaceChildren();
      return;
    }

    bar.hidden = false;
    if (cnt) cnt.textContent = `${f.n} pages`;

    if (list.dataset.fileId !== f.id || list.children.length !== f.n) {
      list.dataset.fileId = f.id;
      list.replaceChildren();

      for (let p = 1; p <= f.n; p++) {
        const item = h("div", "thumb-item" + (p === page ? " active" : ""));
        item.dataset.page = p;

        const frame = h("div", "thumb-frame");
        const cvThumb = document.createElement("canvas");
        cvThumb.width = 148;
        cvThumb.height = 209;
        frame.appendChild(cvThumb);

        const lbl = h("div", "thumb-label", "P. " + p);
        item.appendChild(frame);
        item.appendChild(lbl);

        item.onclick = () => {
          if (page === p) return;
          page = p;
          closePop();
          ui();
          draw();
        };

        list.appendChild(item);

        (async (pageNo, thumbCanvas) => {
          try {
            await padReady;
            const D = await pdata(f, pageNo);
            const scale = 148 / (W * S.scale / 100);
            const vp = D.pg.getViewport({ scale: scale * (W * S.scale / 100 / D.v.width) });
            const ctxT = thumbCanvas.getContext("2d");
            ctxT.fillStyle = "#FFFFFF";
            ctxT.fillRect(0, 0, thumbCanvas.width, thumbCanvas.height);
            if (padImg.complete && padImg.naturalWidth > 0) {
              ctxT.drawImage(padImg, 0, 0, thumbCanvas.width, thumbCanvas.height);
            }
            await D.pg.render({ canvasContext: ctxT, viewport: vp }).promise;
          } catch (e) {}
        })(p, cvThumb);
      }
    } else {
      Array.from(list.children).forEach((it, idx) => {
        const p = idx + 1;
        it.classList.toggle("active", p === page);
      });
    }
  }

  function ui() {
    const f = files[cur];
    const n = files.length;
    const empty = $("empty"), cw = $("cw"), bar = $("bar");
    if (empty) empty.hidden = n > 0;
    if (cw) cw.hidden = !n;
    if (bar) bar.hidden = !n;

    for (const b of ["dlpdf", "dlpng", "dlall", "print"]) {
      const btn = $(b);
      if (btn) btn.disabled = !n;
    }

    const pg = $("pg"), pgl = $("pgl");
    if (pg) pg.hidden = !(f && f.n > 1);
    if (pgl && f) pgl.textContent = "Page " + page + " of " + f.n;

    const ec = f ? Object.values(f.ed).reduce((a, o) => a + Object.keys(o).length, 0) : 0;
    const undo = $("undo"), revert = $("revert"), cnt = $("cnt");
    if (undo) undo.disabled = !(f && f.hist.length);
    if (revert) revert.hidden = !ec;
    if (cnt) cnt.textContent = ec ? ec + (ec > 1 ? " edits" : " edit") : "";

    const l = $("list");
    if (l) {
      l.replaceChildren();
      files.forEach((q, i) => {
        const d = h("div", "file" + (i === cur ? " on" : ""));
        d.append(icon("file"), h("span", 0, q.name), h("small", 0, q.n + (q.n > 1 ? " pp" : " p")));
        const x = h("button", "ib");
        x.append(icon("x"));
        x.setAttribute("aria-label", "Remove " + q.name);
        d.append(x);
        d.onclick = () => {
          cur = i;
          page = 1;
          closePop();
          ui();
          draw();
          renderReview();
        };
        x.onclick = e => {
          e.stopPropagation();
          files.splice(i, 1);
          cur = Math.min(cur, files.length - 1);
          page = 1;
          closePop();
          R = null;
          ui();
          draw();
          renderReview();
        };
        l.append(d);
      });
    }
    renderReview();
    updateThumbnails();
  }

  async function add(list) {
    if (!window.pdfjsLib) {
      say("pdf.js library is not loaded.");
      return;
    }
    for (const file of list) {
      if (!/\.pdf$/i.test(file.name) && !/pdf$/i.test(file.type)) continue;
      try {
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const f = {
          id: Math.random().toString(36).slice(2),
          name: file.name,
          pdf,
          n: pdf.numPages,
          pg: {},
          ed: {},
          hist: [],
          ver: 0,
          issues: null
        };
        files.push(f);
        cur = files.length - 1;
        page = 1;
        Spell.init();
        ui();
        draw();
        scan(f);
      } catch (e) {
        say("Couldn’t read " + file.name + ": " + e.message);
      }
    }
  }

  /* ---------- Export ---------- */
  async function buildPdf(f, prog) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      throw new Error("jsPDF is not loaded.");
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
    const c = blankPage();

    for (let p = 1; p <= f.n; p++) {
      if (prog) prog(p, f.n);
      await pageCanvas(f, p, c);
      if (p > 1) doc.addPage("a4", "portrait");
      doc.addImage(c.toDataURL("image/jpeg", .96), "JPEG", 0, 0, 210, 297);
    }
    doc.save(f.name.replace(/\.pdf$/i, "") + " - on pad.pdf");
    say("Exported " + f.name.replace(/\.pdf$/i, "") + " - on pad.pdf", "success");
  }

  const runExport = async fs => {
    try {
      for (const f of fs) {
        await buildPdf(f, (p, n) => say("Building " + f.name + " (" + p + "/" + n + ")…"));
      }
      say("Export completed successfully.", "success");
    } catch (e) {
      say("Export failed: " + e.message, "error");
    }
  };

  function printCurrent() {
    const f = files[cur];
    if (!f) return;
    (async () => {
      try {
        const imgs = [];
        const c = blankPage();
        for (let p = 1; p <= f.n; p++) {
          say("Preparing page " + p + "/" + f.n + "…");
          await pageCanvas(f, p, c);
          imgs.push(c.toDataURL("image/jpeg", .96));
        }
        const fr = document.createElement("iframe");
        fr.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
        document.body.append(fr);
        const d = fr.contentDocument;
        d.open();
        d.write("<!doctype html><title>" + f.name.replace(/</g, "&lt;") + "</title><style>@page{size:A4;margin:0}html,body{margin:0}img{display:block;width:210mm;height:297mm;page-break-after:always}img:last-child{page-break-after:auto}</style>" + imgs.map(s => '<img src="' + s + '">').join(""));
        d.close();
        await Promise.all([...d.images].map(i => i.decode().catch(() => {})));
        say("");
        fr.contentWindow.focus();
        fr.contentWindow.print();
        setTimeout(() => fr.remove(), 120000);
      } catch (e) {
        say("Print failed: " + e.message);
      }
    })();
  }

  function downloadPNG() {
    if (!cv || cur < 0 || !files[cur]) return;
    cv.toBlob(b => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = files[cur].name.replace(/\.pdf$/i, "") + " - on pad p" + page + ".png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      say("Exported " + a.download, "success");
    });
  }

  function init() {
    if (initialized) return;
    initialized = true;

    if (window.pdfjsLib) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = "lib/pdf.worker.min.js";
    }

    cv = $("cv");
    if (cv) ctx = cv.getContext("2d");

    sync();
    ui();

    // Pre-warm OCR worker so it is ready immediately when a document is opened
    if (window.location.protocol !== 'file:') {
      setTimeout(() => {
        if (window.Tesseract) getOcrWorker().catch(() => {});
      }, 1000);
    }

    // Event listeners
    $("print")?.addEventListener('click', printCurrent);
    $("dlpdf")?.addEventListener('click', () => runExport([files[cur]]));
    $("dlall")?.addEventListener('click', () => runExport(files));
    $("dlpng")?.addEventListener('click', downloadPNG);

    $("pok")?.addEventListener('click', () => apply($("pi").value.trim()));
    $("pcn")?.addEventListener('click', closePop);

    const pi = $("pi");
    if (pi) {
      pi.onkeydown = e => {
        if (e.key === "Enter") apply(pi.value.trim());
        if (e.key === "Escape") closePop();
      };
    }

    $("undo")?.addEventListener('click', () => {
      const f = files[cur];
      if (f && f.hist.length) {
        f.ed = JSON.parse(f.hist.pop());
        closePop();
        changed(f);
      }
    });

    $("revert")?.addEventListener('click', () => {
      const f = files[cur];
      if (f) {
        f.hist.push(JSON.stringify(f.ed));
        f.ed = {};
        closePop();
        changed(f);
      }
    });

    $("edbtn")?.addEventListener('click', () => {
      editOn = !editOn;
      $("edbtn")?.setAttribute("aria-pressed", editOn);
      $("cw")?.classList.toggle("edit", editOn);
      const hl = $("hl");
      if (hl) hl.hidden = true;
      say(editOn ? "Click any word in the preview to correct it." : "");
    });

    for (const k of ["scale", "x", "y", "wm"]) {
      const input = $(k);
      if (input) {
        input.oninput = e => {
          S[k] = +e.target.value;
          sync();
          req();
        };
      }
    }

    const blend = $("blend");
    if (blend) {
      blend.onchange = e => {
        S.blend = e.target.value;
        req();
      };
    }

    $("reset")?.addEventListener('click', () => {
      S = { ...DEF };
      sync();
      req();
    });

    $("save")?.addEventListener('click', () => {
      try {
        localStorage.setItem("padDefaults4", JSON.stringify(S));
        say("Saved as your default placement settings.", "success");
      } catch (e) {
        say("Couldn’t save default settings.", "error");
      }
    });

    $("prev")?.addEventListener('click', () => {
      if (page > 1) {
        page--;
        closePop();
        ui();
        draw();
      }
    });

    $("next")?.addEventListener('click', () => {
      if (files[cur] && page < files[cur].n) {
        page++;
        closePop();
        ui();
        draw();
      }
    });

    const dz = $("drop");
    const inp = $("inp");
    if (dz && inp) {
      dz.onclick = () => inp.click();
      dz.onkeydown = e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          inp.click();
        }
      };
      inp.onchange = e => {
        add([...e.target.files]);
        e.target.value = "";
      };
      dz.ondragover = e => {
        e.preventDefault();
        dz.classList.add("over");
      };
      dz.ondragleave = () => dz.classList.remove("over");
      dz.ondrop = e => {
        e.preventDefault();
        dz.classList.remove("over");
        add([...e.dataTransfer.files]);
      };
    }

    addEventListener("dragover", e => e.preventDefault());
    addEventListener("drop", e => {
      if (dz && !dz.contains(e.target)) {
        e.preventDefault();
        add([...e.dataTransfer.files]);
      }
    });

    $("setbtn")?.addEventListener('click', () => {
      const b = $("setbody");
      if (b) {
        const o = b.hidden;
        b.hidden = !o;
        $("setbtn")?.setAttribute("aria-expanded", o);
      }
    });

    addEventListener("keydown", e => {
      if (e.key === "Escape" && pop) closePop();
    });

    if (cv) {
      cv.onmousemove = e => {
        if (!editOn || !R) return;
        const t = hit(e), m = $("hl");
        if (m) {
          m.hidden = !t;
          if (t) {
            const [l, r] = core(t.t);
            Object.assign(m.style, box(t, l, r));
          }
        }
      };
      cv.onmouseleave = () => {
        const m = $("hl");
        if (m) m.hidden = true;
      };
      cv.onclick = e => {
        if (!editOn || !R) return;
        const t = hit(e);
        if (t) {
          const [l, r] = core(t.t);
          openPop({ k: "ed", p: page, id: t.id, ta: t.a, lo: l, hi: r, word: t.t.slice(l, r), sug: [] });
        }
      };
    }
  }

  function redraw() {
    if (files.length > 0 && cur >= 0) {
      draw();
    }
  }

  return {
    init,
    redraw,
    addFiles: add,
    getFiles: () => files
  };
})();
