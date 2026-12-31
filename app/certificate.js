"use strict";

window.CertificateStudio = (() => {
  const $ = id => document.getElementById(id);

  const CERT = {
    W: 3000,
    H: 2400,
    SIZE: 67.5,
    BOLD: 2.4,
    MAXW: 2150,
    PCX: 1460,
    PITCH: 80,
    CX: [1450.5, 1406.5, 1518.5],
    LY: [1120, 1200, 1280]
  };

  // Signature block layout on the 3000x2400 artwork (baselines in px)
  const SIG = {
    NAME_SIZE: 68,
    TITLE_SIZE: 58,
    MAX_NAME_W: 980,
    INK: '#0b0a09',
    slots: [
      { nx: 882, ny: 1790, tx: 865, ty: 1900 },
      { nx: 2234, ny: 1790, tx: 2247, ty: 1900 }
    ]
  };

  let bgImg = null;
  let fontLoaded = false;
  let previewCanvas = null;

  let certState = {
    name: "Mayruf Ahmed",
    uid: "2026D115",
    from: "July, 2026",
    to: "October, 2026",
    prog: "G",
    sig1: "Abdur Razzak Chowdhury",
    sig1Title: "General Manager",
    sig2: "Dipto Dhar",
    sig2Title: "HR Manager",
    pdfSize: 0,
    pdfFit: 0,
    customW: 297,
    customH: 210
  };

  function say(msg, type = 'info') {
    const el = $('cert-status');
    if (el) el.textContent = msg || '';
    if (msg && window.DocStudio && typeof window.DocStudio.toast === 'function') {
      window.DocStudio.toast(msg, type);
    }
  }

  function slug(str) {
    str = (str || '').trim();
    if (!str) str = 'certificate';
    return str.replace(/[\\/:"*?<>|]+/g, '_');
  }

  // Load background and font
  async function loadAssets() {
    if (!bgImg) {
      bgImg = new Image();
      bgImg.src = 'build/bg.jpg';
      await bgImg.decode().catch(err => {
        console.warn('Certificate bg.jpg load failed:', err);
      });
    }

    try {
      await document.fonts.load('67.5px MedievalSharp');
      fontLoaded = true;
    } catch (e) {
      console.warn('MedievalSharp font load failed, using fallback:', e);
    }
  }

  function measureText(ctx, text, size) {
    ctx.font = `${size}px ${fontLoaded ? 'MedievalSharp' : 'serif'}`;
    return ctx.measureText(text).width;
  }

  // Exact paragraph layout and binary-search reflow algorithm
  function layoutCertificate(ctx) {
    const { name, uid, from, to, prog } = certState;

    const segments = [
      [
        { t: "It is certified that ", b: false },
        { t: name, b: true },
        { t: " bearing UID No - " + uid, b: false }
      ],
      [
        { t: "has successfully completed their ", b: false },
        { t: "“Internship”", b: true },
        { t: " from " + from + " to", b: false }
      ],
      [
        { t: to + " under the ", b: false },
        { t: "“" + prog + "” program", b: true },
        { t: " of Staff UK.", b: false }
      ]
    ];

    const fixedLines = [];
    let maxW = 0;

    for (let i = 0; i < 3; i++) {
      let totalW = 0;
      segments[i].forEach(seg => {
        totalW += measureText(ctx, seg.t, CERT.SIZE);
      });

      fixedLines.push({
        runs: segments[i],
        cx: CERT.CX[i],
        y: CERT.LY[i],
        w: totalW
      });

      if (totalW > maxW) maxW = totalW;
    }

    if (maxW <= CERT.MAXW) return fixedLines;

    // Reflow paragraph into balanced lines if max width exceeded
    const allRuns = [];
    segments.forEach(seg => {
      allRuns.push(...seg);
      allRuns.push({ t: " ", b: false });
    });

    const words = [];
    let curWord = [];
    allRuns.forEach(run => {
      for (const ch of run.t) {
        if (ch === ' ') {
          if (curWord.length > 0) {
            words.push([...curWord]);
            curWord = [];
          }
        } else if (curWord.length > 0 && curWord[curWord.length - 1].b === run.b) {
          curWord[curWord.length - 1].t += ch;
        } else {
          curWord.push({ t: ch, b: run.b });
        }
      }
    });
    if (curWord.length > 0) words.push(curWord);

    const wordWidths = words.map(w => {
      let total = 0;
      w.forEach(r => total += measureText(ctx, r.t, CERT.SIZE));
      return total;
    });

    const spaceW = measureText(ctx, " ", CERT.SIZE);
    const widest = Math.max(...wordWidths);

    function wrap(m) {
      const rows = [];
      let row = [];
      let rowW = 0;

      for (let i = 0; i < words.length; i++) {
        const wordW = wordWidths[i];
        if (row.length > 0 && rowW + spaceW + wordW > m) {
          rows.push(row);
          row = [];
          rowW = 0;
        }
        rowW += (row.length > 0 ? spaceW : 0) + wordW;
        row.push(i);
      }
      if (row.length > 0) rows.push(row);
      return rows;
    }

    let hi = Math.max(CERT.MAXW, widest);
    let lo = widest;
    const targetLines = 3;

    for (let k = 0; k < 20; k++) {
      const mid = (lo + hi) / 2;
      if (wrap(mid).length <= targetLines) hi = mid;
      else lo = mid;
    }

    const rows = wrap(hi);
    const result = [];

    for (let i = 0; i < rows.length; i++) {
      const lineRuns = [];
      rows[i].forEach((wi, j) => {
        if (j > 0) lineRuns.push({ t: " ", b: false });
        lineRuns.push(...words[wi]);
      });

      let totalW = 0;
      lineRuns.forEach(r => totalW += measureText(ctx, r.t, CERT.SIZE));

      result.push({
        runs: lineRuns,
        cx: CERT.PCX,
        y: CERT.LY[0] + i * CERT.PITCH,
        w: totalW
      });
    }

    return result;
  }

  // Render certificate to canvas
  function render(canvas) {
    if (!canvas) return canvas;
    const ctx = canvas.getContext('2d');
    canvas.width = CERT.W;
    canvas.height = CERT.H;

    // Draw background
    if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
      ctx.drawImage(bgImg, 0, 0, CERT.W, CERT.H);
    } else {
      ctx.fillStyle = '#f5f5f5';
      ctx.fillRect(0, 0, CERT.W, CERT.H);
    }

    ctx.textBaseline = 'alphabetic';
    const lines = layoutCertificate(ctx);

    lines.forEach(line => {
      let size = CERT.SIZE;
      let totalW = line.w;

      if (totalW > CERT.MAXW) {
        size = CERT.SIZE * CERT.MAXW / totalW;
        totalW = CERT.MAXW;
      }

      let px = line.cx - totalW / 2;

      line.runs.forEach(run => {
        if (run.t.trim().length > 0) {
          ctx.font = `${size}px ${fontLoaded ? 'MedievalSharp' : 'serif'}`;
          ctx.fillStyle = '#000000';

          ctx.fillText(run.t, px, line.y);

          // Bold stroke outline
          if (run.b) {
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = CERT.BOLD * size / CERT.SIZE;
            ctx.lineJoin = 'round';
            ctx.strokeText(run.t, px, line.y);
          }
        }
        px += measureText(ctx, run.t, size);
      });
    });

    // Signatories (names + titles) drawn over the cleaned background
    const fam = fontLoaded ? 'MedievalSharp' : 'serif';
    const sigs = [
      { name: certState.sig1, title: certState.sig1Title },
      { name: certState.sig2, title: certState.sig2Title }
    ];
    ctx.textAlign = 'center';
    sigs.forEach((s, i) => {
      const slot = SIG.slots[i];
      const name = (s.name || '').trim();
      const title = (s.title || '').trim();
      if (name) {
        let size = SIG.NAME_SIZE;
        ctx.font = `${size}px ${fam}`;
        const text = `(${name})`;
        const w = ctx.measureText(text).width;
        if (w > SIG.MAX_NAME_W) {
          size = Math.max(36, Math.floor(size * SIG.MAX_NAME_W / w));
          ctx.font = `${size}px ${fam}`;
        }
        ctx.fillStyle = SIG.INK;
        ctx.fillText(text, slot.nx, slot.ny);
      }
      if (title) {
        ctx.font = `${SIG.TITLE_SIZE}px ${fam}`;
        ctx.fillStyle = SIG.INK;
        ctx.fillText(title, slot.tx, slot.ty);
      }
    });
    ctx.textAlign = 'left';

    return canvas;
  }

  function updatePreview() {
    if (!previewCanvas) previewCanvas = $('cert-canvas');
    if (!previewCanvas) return;

    certState.name = ($('cert-name')?.value || '').trim();
    certState.uid = ($('cert-uid')?.value || '').trim();
    certState.from = ($('cert-from')?.value || '').trim();
    certState.to = ($('cert-to')?.value || '').trim();
    certState.prog = ($('cert-prog')?.value || '').trim();
    certState.sig1 = ($('cert-sig1')?.value || '').trim();
    certState.sig1Title = ($('cert-sig1-title')?.value || '').trim();
    certState.sig2 = ($('cert-sig2')?.value || '').trim();
    certState.sig2Title = ($('cert-sig2-title')?.value || '').trim();

    render(previewCanvas);
  }

  function exportPNG() {
    try {
      const canvas = render(document.createElement('canvas'));
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `${slug(certState.name)}.png`;
      link.click();
      say(`Exported ${link.download}`, 'success');
    } catch (e) {
      say('PNG export failed: ' + e.message, 'error');
    }
  }

  function getPageDimensions() {
    const sizePt = [
      [720, 576],    // Original (10 x 8 in)
      [842, 595],    // A4 landscape
      [1191, 842],   // A3 landscape
      [792, 612],    // Letter landscape
      [1008, 612],   // Legal landscape
      null           // Custom
    ];

    let pw, ph;
    if (certState.pdfSize === 5) {
      pw = (certState.customW || 297) * 72 / 25.4;
      ph = (certState.customH || 210) * 72 / 25.4;
    } else {
      pw = sizePt[certState.pdfSize][0];
      ph = sizePt[certState.pdfSize][1];
    }
    return { pw, ph, fill: certState.pdfFit === 1 };
  }

  function exportPDF() {
    try {
      if (!window.jspdf || !window.jspdf.jsPDF) {
        alert('jsPDF library is not loaded.');
        return;
      }
      const { jsPDF } = window.jspdf;
      const { pw, ph, fill } = getPageDimensions();

      const k = fill ? Math.max(pw / CERT.W, ph / CERT.H) : Math.min(pw / CERT.W, ph / CERT.H);
      const iw = CERT.W * k;
      const ih = CERT.H * k;

      const doc = new jsPDF({
        orientation: pw > ph ? 'landscape' : 'portrait',
        unit: 'pt',
        format: [pw, ph]
      });

      const canvas = render(document.createElement('canvas'));
      const imgData = canvas.toDataURL('image/jpeg', 0.95);
      doc.addImage(imgData, 'JPEG', (pw - iw) / 2, (ph - ih) / 2, iw, ih);

      const filename = `${slug(certState.name)}.pdf`;
      doc.save(filename);
      say(`Exported ${filename}`, 'success');
    } catch (e) {
      say('PDF export failed: ' + e.message, 'error');
    }
  }

  function saveCSVTemplate() {
    const csv = 'name,uid,from,to,program,sig1,sig1title,sig2,sig2title\r\n"Mayruf Ahmed",2026D115,"July, 2026","October, 2026",G,"Abdur Razzak Chowdhury","General Manager","Dipto Dhar","HR Manager"\r\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'certificate_template.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    say('Downloaded certificate_template.csv', 'success');
  }

  function parseCSV(text) {
    const rows = [];
    let currentRow = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (inQuotes) {
        if (char === '"') {
          if (i + 1 < text.length && text[i + 1] === '"') {
            currentCell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          currentCell += char;
        }
      } else {
        if (char === '"') {
          inQuotes = true;
        } else if (char === ',') {
          currentRow.push(currentCell);
          currentCell = '';
        } else if (char === '\n' || char === '\r') {
          currentRow.push(currentCell);
          if (currentRow.some(cell => cell.trim())) rows.push(currentRow);
          currentRow = [];
          currentCell = '';
          if (char === '\r' && i + 1 < text.length && text[i + 1] === '\n') i++;
        } else {
          currentCell += char;
        }
      }
    }

    if (currentCell || currentRow.length > 0) {
      currentRow.push(currentCell);
      if (currentRow.some(cell => cell.trim())) rows.push(currentRow);
    }

    return rows;
  }

  async function batchExport() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv';
    input.style.display = 'none';
    document.body.appendChild(input);

    input.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) {
        input.remove();
        return;
      }

      try {
        say('Reading CSV file...');
        const text = await file.text();
        const rows = parseCSV(text);

        if (rows.length < 2) {
          alert('The CSV has no data rows.');
          input.remove();
          return;
        }

        const header = rows[0];
        const data = rows.slice(1);
        const keys = ['name', 'uid', 'from', 'to', 'program', 'sig1', 'sig1title', 'sig2', 'sig2title'];
        const indices = keys.map(key => header.findIndex(h => h.trim().toLowerCase() === key));

        if (indices.slice(0, 5).includes(-1)) {
          alert('CSV needs columns: name, uid, from, to, program');
          input.remove();
          return;
        }

        const { jsPDF } = window.jspdf;
        const { pw, ph, fill } = getPageDimensions();
        const k = fill ? Math.max(pw / CERT.W, ph / CERT.H) : Math.min(pw / CERT.W, ph / CERT.H);
        const iw = CERT.W * k;
        const ih = CERT.H * k;

        const doc = new jsPDF({
          orientation: pw > ph ? 'landscape' : 'portrait',
          unit: 'pt',
          format: [pw, ph]
        });

        const tempCanvas = document.createElement('canvas');
        const originalState = { ...certState };

        for (let i = 0; i < data.length; i++) {
          say(`Rendering certificate ${i + 1} of ${data.length}...`);
          const row = data[i];
          certState.name = row[indices[0]] || '';
          certState.uid = row[indices[1]] || '';
          certState.from = row[indices[2]] || '';
          certState.to = row[indices[3]] || '';
          certState.prog = row[indices[4]] || '';
          if (indices[5] !== -1) certState.sig1 = row[indices[5]] || '';
          if (indices[6] !== -1) certState.sig1Title = row[indices[6]] || '';
          if (indices[7] !== -1) certState.sig2 = row[indices[7]] || '';
          if (indices[8] !== -1) certState.sig2Title = row[indices[8]] || '';

          render(tempCanvas);
          const imgData = tempCanvas.toDataURL('image/jpeg', 0.95);

          if (i > 0) doc.addPage([pw, ph], pw > ph ? 'landscape' : 'portrait');
          doc.addImage(imgData, 'JPEG', (pw - iw) / 2, (ph - ih) / 2, iw, ih);
        }

        certState = originalState;
        doc.save('certificates_batch.pdf');
        say(`Saved ${data.length} certificates to certificates_batch.pdf`, 'success');
      } catch (err) {
        say('Batch export failed: ' + err.message, 'error');
      } finally {
        input.remove();
      }
    };

    input.click();
  }

  function init() {
    previewCanvas = $('cert-canvas');

    const inputs = ['name', 'uid', 'from', 'to', 'prog', 'sig1', 'sig1-title', 'sig2', 'sig2-title'];
    inputs.forEach(id => {
      const el = $(`cert-${id}`);
      if (el) el.addEventListener('input', updatePreview);
    });

    const sizeEl = $('cert-pdf-size');
    if (sizeEl) {
      sizeEl.addEventListener('change', e => {
        certState.pdfSize = parseInt(e.target.value, 10);
        const isCustom = certState.pdfSize === 5;
        const cw = $('cert-cw');
        const ch = $('cert-ch');
        if (cw) cw.disabled = !isCustom;
        if (ch) ch.disabled = !isCustom;
      });
    }

    const cwEl = $('cert-cw');
    if (cwEl) cwEl.addEventListener('input', e => certState.customW = parseFloat(e.target.value) || 297);
    const chEl = $('cert-ch');
    if (chEl) chEl.addEventListener('input', e => certState.customH = parseFloat(e.target.value) || 210);

    const fitEl = $('cert-pdf-fit');
    if (fitEl) fitEl.addEventListener('change', e => certState.pdfFit = parseInt(e.target.value, 10));

    $('cert-png')?.addEventListener('click', exportPNG);
    $('cert-pdf')?.addEventListener('click', exportPDF);
    $('cert-csv-template')?.addEventListener('click', saveCSVTemplate);
    $('cert-csv-batch')?.addEventListener('click', batchExport);

    loadAssets().then(() => {
      updatePreview();
    });
  }

  return {
    init,
    updatePreview,
    render
  };
})();
