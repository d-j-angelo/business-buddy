/* Business Buddy charts: print-style (black, grey, hatched) SVG figures like the AP exam's,
   plus PNG conversion for Word files.
   Spec: {type:'bar'|'hbar'|'stacked'|'line'|'pie', title, xLabel, yLabel, format:'number'|'dollars'|'percent',
          labels:[...], series:[{name, values:[...]}]} */
window.BBCharts = (() => {
  const TYPES = ['bar', 'hbar', 'stacked', 'line', 'pie'];
  const TYPE_NAMES = { bar: 'Bar chart', hbar: 'Horizontal bar chart', stacked: 'Stacked bar chart', line: 'Line graph', pie: 'Pie chart' };
  const FILLS = ['#2b2b2b', '#a6a6a6', 'url(#bbHatch)', '#e0e0e0', '#666666', 'url(#bbDots)', '#cccccc', 'url(#bbHatch2)'];
  const DASH = ['', '7 4', '2 3', '10 3 2 3'];
  const FONT = 'Arial, Helvetica, sans-serif';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toNum = v => { const n = parseFloat(String(v ?? '').replace(/[$,%\s]/g, '')); return isFinite(n) ? n : 0; };
  const num = v => (Math.round(v * 100) / 100).toLocaleString('en-US');
  const fmt = (v, f) => f === 'dollars' ? (v < 0 ? '-$' + num(-v) : '$' + num(v)) : f === 'percent' ? num(v) + '%' : num(v);

  function norm(c) {
    if (!c || typeof c !== 'object') return null;
    const type = TYPES.includes(c.type) ? c.type : 'bar';
    const labels = (Array.isArray(c.labels) ? c.labels : []).map(l => String(l ?? '').trim()).slice(0, 16);
    let series = (Array.isArray(c.series) ? c.series : []).filter(s => s && Array.isArray(s.values)).slice(0, 6)
      .map((s, i) => ({ name: String(s.name ?? (i ? 'Series ' + (i + 1) : '')).trim(), values: labels.map((_, j) => toNum(s.values[j])) }));
    if (type === 'pie') series = series.slice(0, 1);
    if (!labels.length || !series.length) return null;
    const format = ['dollars', 'percent'].includes(c.format) ? c.format : 'number';
    return { type, title: String(c.title ?? '').trim(), xLabel: String(c.xLabel ?? '').trim(), yLabel: String(c.yLabel ?? '').trim(), format, labels, series };
  }

  function nice(max) {
    if (max <= 0) return 1;
    const p = 10 ** Math.floor(Math.log10(max));
    for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= max) return m * p;
    return 10 * p;
  }
  function wrap(text, max) {
    const words = String(text).split(/\s+/); const lines = []; let cur = '';
    for (const w of words) { if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
    if (cur) lines.push(cur);
    return lines.slice(0, 3);
  }
  const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${o.size || 12}" ${o.bold ? 'font-weight="bold"' : ''} text-anchor="${o.anchor || 'middle'}" fill="#111" ${o.rotate ? `transform="rotate(${o.rotate} ${x} ${y})"` : ''}>${esc(s)}</text>`;
  const multiline = (x, y, lines, o = {}) => lines.map((l, i) => T(x, y + i * ((o.size || 12) + 2), l, o)).join('');
  const DEFS = `<defs>
    <pattern id="bbHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#fff"/><line x1="0" y1="0" x2="0" y2="6" stroke="#2b2b2b" stroke-width="2"/></pattern>
    <pattern id="bbHatch2" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="6" height="6" fill="#fff"/><line x1="0" y1="0" x2="0" y2="6" stroke="#2b2b2b" stroke-width="1.2"/></pattern>
    <pattern id="bbDots" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#fff"/><circle cx="3" cy="3" r="1.3" fill="#2b2b2b"/></pattern></defs>`;

  function legend(series, W, y, kind) {
    if (series.length < 2) return { h: 0, svg: '' };
    const items = series.map((s, i) => ({ name: s.name || `Series ${i + 1}`, i }));
    const widths = items.map(it => 34 + it.name.length * 6.6);
    let total = widths.reduce((a, b) => a + b, 0), x = Math.max(10, (W - total) / 2), out = '';
    items.forEach((it, k) => {
      out += kind === 'line'
        ? `<line x1="${x}" y1="${y}" x2="${x + 22}" y2="${y}" stroke="#111" stroke-width="2" stroke-dasharray="${DASH[it.i % DASH.length]}"/>`
        : `<rect x="${x}" y="${y - 7}" width="14" height="14" fill="${FILLS[it.i % FILLS.length]}" stroke="#111" stroke-width="0.8"/>`;
      out += T(x + (kind === 'line' ? 28 : 20), y + 4, it.name, { anchor: 'start', size: 12 });
      x += widths[k];
    });
    return { h: 26, svg: out };
  }

  function svg(spec) {
    const c = norm(spec); if (!c) return '';
    const W = 640;
    let top = 14, body = '', H;
    if (c.title) { const tl = wrap(c.title, 70); body += multiline(W / 2, top + 14, tl, { bold: true, size: 14 }); top += 18 * tl.length + 8; }
    const lg = legend(c.series, W, top + 8, c.type);
    if (c.type !== 'pie') { body += lg.svg; top += lg.h; }

    if (c.type === 'pie') {
      const s = c.series[0]; const total = s.values.reduce((a, b) => a + Math.max(0, b), 0) || 1;
      const r = 120, cx = W / 2, cy = top + r + 40; H = cy + r + 50;
      let a0 = -Math.PI / 2;
      const labels = [];
      s.values.forEach((v, i) => {
        const frac = Math.max(0, v) / total, a1 = a0 + frac * 2 * Math.PI;
        const large = a1 - a0 > Math.PI ? 1 : 0;
        const p = (a, rr) => [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
        const [x0, y0] = p(a0, r), [x1, y1] = p(a1, r);
        body += frac >= 0.9999 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${FILLS[i % FILLS.length]}" stroke="#111" stroke-width="1"/>`
          : `<path d="M${cx},${cy} L${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 ${large} 1 ${x1.toFixed(1)},${y1.toFixed(1)} Z" fill="${FILLS[i % FILLS.length]}" stroke="#111" stroke-width="1"/>`;
        const am = (a0 + a1) / 2, [lx, ly] = p(am, r), [ex, ey] = p(am, r + 18);
        const pct = c.format === 'percent' ? v : frac * 100;
        labels.push({ lx, ly, ex, ey, right: Math.cos(am) >= 0, text: `${c.labels[i]}: ${c.format === 'percent' ? num(pct) + '%' : fmt(v, c.format) + ` (${num(Math.round(pct))}%)`}` });
        a0 = a1;
      });
      // spread labels vertically on each side so they don't collide
      for (const side of [true, false]) {
        const L = labels.filter(l => l.right === side).sort((a, b) => a.ey - b.ey);
        for (let k = 1; k < L.length; k++) if (L[k].ey - L[k - 1].ey < 16) L[k].ey = L[k - 1].ey + 16;
      }
      for (const l of labels) {
        const tx = l.right ? Math.max(l.ex, cx + 40) + 6 : Math.min(l.ex, cx - 40) - 6;
        body += `<polyline points="${l.lx.toFixed(1)},${l.ly.toFixed(1)} ${l.ex.toFixed(1)},${l.ey.toFixed(1)} ${(l.right ? tx - 4 : tx + 4).toFixed(1)},${l.ey.toFixed(1)}" fill="none" stroke="#111" stroke-width="0.8"/>`;
        body += T(tx, l.ey + 4, l.text, { anchor: l.right ? 'start' : 'end', size: 12 });
      }
      H = Math.max(H, ...labels.map(l => l.ey + 20));
    } else if (c.type === 'hbar') {
      const labW = Math.min(190, 20 + Math.max(...c.labels.map(l => Math.min(l.length, 26))) * 6.8);
      const left = labW + 10, right = 70, plotW = W - left - right;
      const n = c.labels.length, k = c.series.length, rowH = Math.max(26, 12 + k * 16);
      const plotTop = top + 8, plotH = n * rowH;
      const max = nice(Math.max(...c.series.flatMap(s => s.values), 0));
      for (let t = 0; t <= 5; t++) { const x = left + plotW * t / 5; body += `<line x1="${x}" y1="${plotTop}" x2="${x}" y2="${plotTop + plotH}" stroke="#ddd"/>` + T(x, plotTop + plotH + 16, fmt(max * t / 5, c.format), { size: 11 }); }
      c.labels.forEach((lab, i) => {
        const y0 = plotTop + i * rowH; const bh = (rowH - 10) / k;
        body += multiline(left - 8, y0 + rowH / 2 + 4 - (wrap(lab, 26).length - 1) * 7, wrap(lab, 26), { anchor: 'end', size: 12 });
        c.series.forEach((s, j) => {
          const w = Math.max(0, s.values[i]) / max * plotW, y = y0 + 5 + j * bh;
          body += `<rect x="${left}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${(bh - 2).toFixed(1)}" fill="${FILLS[j % FILLS.length]}" stroke="#111" stroke-width="0.8"/>`;
          body += T(left + w + 5, y + bh / 2 + 3, fmt(s.values[i], c.format), { anchor: 'start', size: 11 });
        });
      });
      body += `<line x1="${left}" y1="${plotTop}" x2="${left}" y2="${plotTop + plotH}" stroke="#111"/>`;
      H = plotTop + plotH + 30;
      if (c.xLabel) { body += T(left + plotW / 2, H + 6, c.xLabel, { size: 12, bold: true }); H += 18; }
    } else {
      const left = 76, right = 20, plotTop = top + 10, plotH = 230, plotW = W - left - right;
      const stacked = c.type === 'stacked';
      const totals = c.labels.map((_, i) => c.series.reduce((a, s) => a + Math.max(0, s.values[i]), 0));
      const vals = c.series.flatMap(s => s.values);
      const max = nice(stacked ? Math.max(...totals) : Math.max(...vals, 0));
      const y = v => plotTop + plotH - Math.max(0, v) / max * plotH;
      for (let t = 0; t <= 5; t++) { const yy = plotTop + plotH * (1 - t / 5); body += `<line x1="${left}" y1="${yy}" x2="${left + plotW}" y2="${yy}" stroke="${t ? '#ddd' : '#111'}"/>` + T(left - 8, yy + 4, fmt(max * t / 5, c.format), { anchor: 'end', size: 11 }); }
      body += `<line x1="${left}" y1="${plotTop}" x2="${left}" y2="${plotTop + plotH}" stroke="#111"/>`;
      const n = c.labels.length, gw = plotW / n;
      const maxChars = Math.max(6, Math.floor(gw / 6.6));
      let labRows = 1;
      c.labels.forEach((lab, i) => { const L = wrap(lab, maxChars); labRows = Math.max(labRows, L.length); body += multiline(left + gw * (i + 0.5), plotTop + plotH + 16, L, { size: 12 }); });
      if (c.type === 'line') {
        c.series.forEach((s, j) => {
          const pts = s.values.map((v, i) => [left + gw * (i + 0.5), y(v)]);
          body += `<polyline points="${pts.map(p => p.map(z => z.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#111" stroke-width="2" stroke-dasharray="${DASH[j % DASH.length]}"/>`;
          pts.forEach(([px, py], i) => {
            body += j % 3 === 0 ? `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.5" fill="#111"/>` : j % 3 === 1 ? `<rect x="${(px - 3.5).toFixed(1)}" y="${(py - 3.5).toFixed(1)}" width="7" height="7" fill="#fff" stroke="#111" stroke-width="1.5"/>` : `<path d="M${px.toFixed(1)},${(py - 4.5).toFixed(1)} l4.5,8 h-9 Z" fill="#111"/>`;
            if (n * c.series.length <= 24) {
              const other = c.series.length > 1 ? c.series[j === 0 ? 1 : 0].values[i] : -Infinity;
              const below = c.series.length > 1 && s.values[i] < other;
              body += T(px, below ? py + 17 : py - 9, fmt(s.values[i], c.format), { size: 10.5 });
            }
          });
        });
      } else {
        const inner = gw * 0.72, k = stacked ? 1 : c.series.length, bw = inner / k;
        c.labels.forEach((_, i) => {
          let acc = 0;
          c.series.forEach((s, j) => {
            const v = Math.max(0, s.values[i]);
            const x = left + gw * i + (gw - inner) / 2 + (stacked ? 0 : j * bw);
            const yTop = stacked ? y(acc + v) : y(v), h = stacked ? y(acc) - y(acc + v) : plotTop + plotH - y(v);
            body += `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" fill="${FILLS[j % FILLS.length]}" stroke="#111" stroke-width="0.8"/>`;
            if (!stacked && n * k <= 18) body += T(x + bw / 2 - 1, yTop - 5, fmt(s.values[i], c.format), { size: 10.5 });
            acc += v;
          });
          if (stacked) body += T(left + gw * (i + 0.5), y(totals[i]) - 5, fmt(totals[i], c.format), { size: 10.5 });
        });
      }
      H = plotTop + plotH + 16 + labRows * 14 + 8;
      if (c.xLabel) { body += T(left + plotW / 2, H + 6, c.xLabel, { size: 12, bold: true }); H += 20; }
      if (c.yLabel) body += T(16, plotTop + plotH / 2, c.yLabel, { size: 12, bold: true, rotate: -90 });
    }
    H = Math.ceil(H + 10);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc((c.title || TYPE_NAMES[c.type]) + ': ' + c.labels.map((l, i) => l + ' ' + c.series.map(s => fmt(s.values[i], c.format)).join(' / ')).join('; '))}"><rect width="${W}" height="${H}" fill="#fff"/>${DEFS}${body}</svg>`;
  }

  async function png(spec, scale = 2) {
    const s = svg(spec); if (!s) return null;
    const m = s.match(/viewBox="0 0 (\d+) (\d+)"/); const W = +m[1], H = +m[2];
    const url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('chart image')); img.src = url; });
      const cv = document.createElement('canvas'); cv.width = W * scale; cv.height = H * scale;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      return { data: new Uint8Array(await blob.arrayBuffer()), width: W, height: H };
    } finally { URL.revokeObjectURL(url); }
  }

  /* text form used by the editor: first line "Label | Series A | Series B", then one row per label */
  function toText(c) {
    if (!c) return '';
    return [['Label', ...c.series.map(s => s.name || 'Value')].join(' | '), ...c.labels.map((l, i) => [l, ...c.series.map(s => s.values[i])].join(' | '))].join('\n');
  }
  function fromText(meta, text) {
    const rows = String(text).split('\n').map(l => l.trim()).filter(Boolean).map(l => l.split('|').map(x => x.trim()));
    if (rows.length < 2) return null;
    const names = rows[0].slice(1);
    return norm({ ...meta, labels: rows.slice(1).map(r => r[0]), series: (names.length ? names : ['Value']).map((name, j) => ({ name, values: rows.slice(1).map(r => r[j + 1]) })) });
  }

  return { norm, svg, png, toText, fromText, TYPES, TYPE_NAMES };
})();
