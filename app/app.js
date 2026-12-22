/* Business Buddy: question bank, writer, importer, assessments, and project worksheets
   for AP Business with Personal Finance. Shared data lives in the artifact's db:
   questions/{id}, sets/{id}, assessments/{id}, worksheets/{id}. */
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LET = 'ABCDEFGH';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const str = v => (v == null ? '' : String(v)).trim();
const arr = v => Array.isArray(v) ? v : (v ? [v] : []);
const store = {
  get(k, d) { try { const v = localStorage.getItem('bb.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bb.' + k, JSON.stringify(v)); } catch {} }
};
const S = {
  fw: null, topic: {}, lo: {}, ek: {}, projects: null,
  db: null, sample: null, user: null, dl: null, me: null, canWrite: true, names: {},
  q: {}, sets: {}, asm: {}, ws: {}, ready: {},
  drafts: store.get('drafts', []), idrafts: store.get('idrafts', []), fdrafts: store.get('fdrafts', []), frq: {}, fsel: new Set(), frqUsedBy: {},
  wMode: store.get('wmode', 'mcq'), bMode: store.get('bmode', 'mcq'),
  bsel: new Set(), editing: null, revising: null, curAsm: null,
  pMode: 'w', pDoc: null, pSavedId: null, view: 'write'
};

/* ---------- small UI helpers ---------- */
let toastT;
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.remove('hide'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hide'), 3600); }
function note(m) { const n = $('offline'); n.textContent = m || ''; n.classList.toggle('hide', !m); }
function status(id, m, err) { const s = $(id); s.textContent = m || ''; s.classList.toggle('err', !!err); }
function fmtDate(ms) { if (!ms) return ''; const d = new Date(ms); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); }
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function nameOf(id) { if (!id) return 'Someone'; if (id === S.me) return 'You'; return S.names[id] || 'A colleague'; }

function thinking(where, label) {
  const ctl = new AbortController(), t0 = Date.now();
  const box = document.createElement('div');
  box.className = 'thinking';
  box.innerHTML = `<span class="dots" aria-hidden="true"></span><span class="tl"></span><span style="flex:1"></span><button type="button" class="link">Stop</button>`;
  const tl = box.querySelector('.tl');
  const tick = () => { tl.textContent = `${label} · ${Math.round((Date.now() - t0) / 1000)}s`; };
  tick();
  const iv = setInterval(tick, 1000);
  box.querySelector('button').onclick = () => ctl.abort();
  where.prepend(box);
  return { signal: ctl.signal, done() { clearInterval(iv); box.remove(); } };
}

function errMsg(e) {
  const c = e && e.code;
  return ({
    not_granted: 'Claude wasn’t allowed for this page. Reload the page and choose Allow when asked.',
    sampling_disabled: 'Claude isn’t available on this account.',
    rate_limited: 'You’ve reached your Claude usage limit for now. Try again in a little while.',
    invalid_json: 'Claude’s answer came back in an unexpected shape. Try again.',
    prompt_too_large: 'That’s too much text for one request. Try a shorter file or fewer sections.',
    refused: 'Claude declined this request. Try rewording it.',
    session_expired: 'Please sign in to Claude again, then reload.',
    empty_completion: 'Claude didn’t return anything. Try again, maybe asking for less.',
    images_unavailable: 'This view can’t send scanned pages to Claude. Try a PDF with selectable text, a Word file, or paste the questions.',
    no_sample: 'Claude features work when this page is open in Claude and you’re signed in.',
    cancelled: 'Stopped.'
  })[c] || 'Something went wrong talking to Claude. Try again.';
}

async function ask(prompt, { signal, tier, images } = {}) {
  if (!S.sample) throw { code: 'no_sample' };
  const opts = { cache: false };
  if (signal) opts.signal = signal;
  if (tier) opts.modelTier = tier;
  if (images && images.length) opts.images = images;
  return S.sample.json(prompt, opts);
}

const LIBS = {
  docx: 'https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js',
  pdf: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  pdfw: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  mammoth: 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js'
};
const libP = {};
function lib(k) {
  return libP[k] || (libP[k] = new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = LIBS[k]; s.onload = ok; s.onerror = () => { delete libP[k]; bad(new Error('Could not load ' + k)); };
    document.head.append(s);
  }));
}

async function download(filename, data) {
  if (!S.dl) { toast('Downloads aren’t available in this view.'); return; }
  try { await S.dl.save({ filename, data }); }
  catch (e) { if (e && e.code !== 'declined') toast('The download didn’t go through (' + (e.code || 'error') + ').'); }
}

/* ---------- course framework ---------- */
function indexFw() {
  for (const u of S.fw.units) for (const t of u.topics) {
    t.unit = u.id; S.topic[t.id] = t;
    for (const l of t.los) { l.topic = t.id; S.lo[l.code] = l; for (const e of l.eks) { e.lo = l.code; S.ek[e.code] = e; } }
  }
}
const unitLabel = u => `Unit ${u.id}: ${u.id === '3' ? 'Saving, Borrowing, Business Finance, and Accounting' : u.name}`;
function unitOptions(sel, any) {
  sel.innerHTML = (any ? `<option value="">${any}</option>` : '') + S.fw.units.map(u => `<option value="${u.id}">${esc(unitLabel(u))}</option>`).join('');
}
function topicOptions(sel, unit, any) {
  const ts = Object.values(S.topic).filter(t => !unit || t.unit === unit);
  sel.innerHTML = (any ? `<option value="">${any}</option>` : '') + ts.map(t => `<option value="${t.id}">${t.id} ${esc(t.name)}</option>`).join('');
}
function loCompact(withEk) {
  return Object.values(S.lo).map(l => `${l.code} ${l.text}` + (withEk ? '\n' + l.eks.map(e => `  ${e.code} ${e.text.length > 110 ? e.text.slice(0, 107) + '…' : e.text}`).join('\n') : '')).join('\n');
}
const codeOf = c => (String(c).match(/\d\.\d+\.[A-Z](\.\d+)?/) || [''])[0];

/* ---------- math check ---------- */
function evalExpr(src) {
  const s = String(src).replace(/[$,\s]/g, '').replace(/\*\*/g, '^').replace(/[×]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-');
  let i = 0;
  const pk = () => s[i];
  const E = () => { let v = T(); while (pk() === '+' || pk() === '-') { const o = s[i++]; const w = T(); v = o === '+' ? v + w : v - w; } return v; };
  const T = () => { let v = F(); while (pk() === '*' || pk() === '/') { const o = s[i++]; const w = F(); v = o === '*' ? v * w : v / w; } return v; };
  const F = () => { const b = U(); if (pk() === '^') { i++; return b ** F(); } return b; };
  const U = () => { if (pk() === '-') { i++; return -U(); } if (pk() === '+') { i++; return U(); } return P(); };
  const P = () => {
    if (pk() === '(') { i++; const v = E(); if (s[i++] !== ')') throw 0; return v; }
    const m = /^\d*\.?\d+/.exec(s.slice(i)); if (!m) throw 0; i += m[0].length;
    let v = +m[0]; if (pk() === '%') { i++; v /= 100; } return v;
  };
  const v = E(); if (i !== s.length || !isFinite(v)) throw 0; return v;
}
function nums(t) { return (String(t).match(/\d[\d,]*(\.\d+)?/g) || []).map(x => { const c = x.replace(/,/g, ''); return { v: +c, d: (c.split('.')[1] || '').length }; }); }
function near(v, n) { const r = Math.round(v * 10 ** n.d) / 10 ** n.d; return Math.abs(r - n.v) < 1e-9 || Math.abs(v - n.v) <= Math.abs(n.v) * 0.002; }
const fmtN = v => (Math.round(v * 100) / 100).toLocaleString();
function mathCheck(q) {
  if (!q.calc || !q.calc.expression) return null;
  let v; try { v = Math.abs(evalExpr(q.calc.expression)); } catch { return { s: 'warn', t: 'Couldn’t read the calculation' }; }
  const hit = i => nums(q.choices[i] || '').some(n => near(v, n) || near(v * 100, n));
  const others = q.choices.map((_, i) => i).filter(i => i !== q.answer && hit(i));
  if (hit(q.answer)) return others.length ? { s: 'warn', t: `Math matches the key, and also ${others.map(i => LET[i]).join(', ')}` } : { s: 'ok', t: `Math checked: ${fmtN(v)}` };
  return others.length ? { s: 'bad', t: `Math gives ${fmtN(v)}: that’s ${LET[others[0]]}, not the key` } : { s: 'bad', t: `Math gives ${fmtN(v)}; no choice matches` };
}

/* ---------- normalising Claude's questions ---------- */
function normTable(t) {
  if (!t || typeof t !== 'object') return null;
  const columns = arr(t.columns).map(str);
  const rows = arr(t.rows).map(r => arr(r).map(str));
  if (!columns.length || !rows.length) return null;
  return { title: str(t.title), columns, rows };
}
function normQ(q, fallbackTopic) {
  if (!q || !q.stem) return null;
  const choices = arr(q.choices).map(c => str(c).replace(/^\(?[A-Ha-h][).]\s+/, '')).filter(Boolean).slice(0, 5);
  if (choices.length < 2) return null;
  let ai = LET.indexOf(str(q.answer).toUpperCase().replace(/[^A-H]/g, '')[0]);
  const noKey = ai < 0 || ai >= choices.length;
  if (noKey) ai = 0;
  const lo = [...new Set(arr(q.lo).map(codeOf).filter(c => S.lo[c]))];
  const ek = [...new Set(arr(q.ek).map(codeOf).filter(c => S.ek[c]))];
  for (const e of ek) if (!lo.includes(S.ek[e].lo)) lo.push(S.ek[e].lo);
  const topic = (lo[0] && S.lo[lo[0]].topic) || fallbackTopic || '';
  const skill = (str(q.skill).match(/[1-5]\.[A-D]/) || [''])[0];
  return {
    key: uid(), stem: str(q.stem), choices, answer: ai, explanation: str(q.explanation), lo, ek, skill,
    calc: q.calc && q.calc.expression ? { expression: String(q.calc.expression) } : null,
    topic, unit: topic ? topic.split('.')[0] : '', sel: true,
    suggested: q.answer_marked === false || noKey, needsFigure: !!q.needs_figure
  };
}
function normGroups(r, fallbackTopic) {
  return arr(r && r.groups).map(g => {
    const s = g && g.set;
    const charts = arr(s && s.charts).map(BBCharts.norm).filter(Boolean).slice(0, 3);
    const set = s && (str(s.text) || normTable(s.table) || charts.length) ? { title: str(s.title), text: str(s.text), table: normTable(s.table), charts } : null;
    return { key: uid(), set, questions: arr(g && g.questions).map(q => normQ(q, fallbackTopic)).filter(Boolean) };
  }).filter(g => g.questions.length);
}
const plainGroup = g => ({ set: g.set, questions: g.questions.map(q => ({ stem: q.stem, choices: q.choices, answer: LET[q.answer], explanation: q.explanation, lo: q.lo, ek: q.ek, skill: q.skill, calc: q.calc })) });

const SCHEMA_RAW = `{"groups":[{"set":{"title":"short title","text":"scenario text","table":{"title":"Figure title","columns":["Column 1","Column 2"],"rows":[["a","b"]]} or null,"charts":[CHART] or []} or null,"questions":[{"stem":"Which of the following ...?","choices":["...","...","...","..."],"answer":"B","explanation":"...","lo":["2.5.A"],"ek":["2.5.A.6"],"skill":"1.B","calc":{"expression":"(140-90)/140*100"} or null}]}]}`;
const RULES = `RULES
- Exactly four choices per question, written without letters (no "(A)"). Choices are parallel in length and grammar and all plausible. Never "all of the above" or "none of the above".
- "answer" is the letter of the single best answer. Vary which letter is correct.
- Tag each question with 1–2 learning objective codes ("lo") and 1–3 essential knowledge codes ("ek") using ONLY codes given above, plus one skill code ("skill").
- Use fictional businesses and people, realistic U.S. numbers, and the CED's own vocabulary. Stay within the CED's content and exclusion statements.
- When a question needs arithmetic, set "calc" to {"expression": "..."} using only numbers, + - * / ^ and parentheses, evaluating to the number printed in the correct choice (for a choice of "26%" the expression evaluates to 26; for "$4,500" to 4500). Otherwise "calc": null. Check every calculation twice; build distractors from common student mistakes.
- "explanation": 1–3 sentences on why the answer is right and the mistake behind the most tempting distractor.
- A set's "table" (if any) holds data the questions refer to; keep it under 8 rows.
- A set's "charts" (0–2) are figures drawn from your numbers. Each CHART is {"type":"bar"|"hbar"|"stacked"|"line"|"pie","title":"FIGURE 1. ...","xLabel":"...","yLabel":"...","format":"number"|"dollars"|"percent","labels":["..."],"series":[{"name":"...","values":[numbers]}]}. Values are plain numbers (no $ or %), one per label. Use "bar" to compare categories (several series = grouped bars), "hbar" for long category names, "stacked" for parts of a whole across categories, "line" for change over time, "pie" for shares of one whole (one series; values add to 100 when format is "percent"). Up to 8 labels. Refer to them in the text and stems as Figure 1, Figure 2, and make sure every number a question uses can be read from the figure.`;
const CHART_EX = '{"type":"bar","title":"FIGURE 1. Monthly Subscription Fees","xLabel":"","yLabel":"Fee","format":"dollars","labels":["VistaFlix","OrbioTV"],"series":[{"name":"Basic","values":[7.99,9.99]},{"name":"Premium","values":[15.49,17.99]}]}';

const SCHEMA = SCHEMA_RAW.replace('[CHART]', CHART_EX);

/* ---------- question rendering (drafts, imports, bank) ---------- */
function tableHTML(t) {
  if (!t) return '';
  return `<div class="scroll"><table class="data">${t.title ? `<caption>${esc(t.title)}</caption>` : ''}<thead><tr>${t.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r => `<tr>${t.columns.map((_, i) => `<td>${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function chartHTML(c) { const s = BBCharts.svg(c); return s ? `<figure class="fig">${s}</figure>` : ''; }
function figsHTML(set) { return tableHTML(set.table) + (set.charts || []).map(chartHTML).join(''); }
function chipsHTML(q, ctx) {
  const c = [];
  for (const l of q.lo || []) c.push(`<span class="chip" title="${esc(S.lo[l] ? S.lo[l].text : '')}">${esc(l)}</span>`);
  for (const e of q.ek || []) c.push(`<span class="chip grey" title="${esc(S.ek[e] ? S.ek[e].text : '')}">${esc(e)}</span>`);
  if (q.skill) c.push(`<span class="chip grey" title="${esc((S.fw.skills.find(s => s[0] === q.skill) || ['', ''])[1])}">Skill ${esc(q.skill)}</span>`);
  if (!(q.lo || []).length) c.push(`<span class="chip warn">No learning objective yet</span>`);
  const m = mathCheck(q); if (m) c.push(`<span class="chip ${m.s}">${esc(m.t)}</span>`);
  if (q.suggested) c.push(`<span class="chip warn">Answer suggested by Claude: check it</span>`);
  if (q.needsFigure) c.push(`<span class="chip warn">Needs a figure from the original test</span>`);
  if (q.dupe) c.push(`<span class="chip warn">Already in the bank</span>`);
  if (ctx === 'bank') {
    const used = S.usedBy[q.id] || [];
    if (used.length) c.push(`<span class="chip ok">On ${used.map(a => esc(a.title)).join(', ')}</span>`);
    c.push(`<span class="chip grey">${esc(nameOf(q.by))}, ${esc(fmtDate(q.at))}</span>`);
  }
  return `<div class="chips">${c.join('')}</div>`;
}
function editorHTML(q, k) {
  return `<div class="edit" data-k="${esc(k)}">
    <label>Question<textarea id="e_stem">${esc(q.stem)}</textarea></label>
    ${[0, 1, 2, 3].map(i => `<div class="crow"><input type="radio" name="e_ans" value="${i}" ${q.answer === i ? 'checked' : ''} aria-label="Correct answer ${LET[i]}"><b>${LET[i]}</b><input type="text" id="e_c${i}" value="${esc(q.choices[i] || '')}"></div>`).join('')}
    <label>Explanation<textarea id="e_expl">${esc(q.explanation)}</textarea></label>
    <div class="row">
      <label>Learning objectives<input id="e_lo" value="${esc((q.lo || []).join(', '))}"></label>
      <label>Essential knowledge<input id="e_ek" value="${esc((q.ek || []).join(', '))}"></label>
      <label>Skill<input id="e_skill" value="${esc(q.skill || '')}"></label>
    </div>
    <label>Calculation check <span class="muted">(optional, e.g. (140-90)/140*100)</span><input id="e_calc" value="${esc(q.calc ? q.calc.expression : '')}"></label>
    <div class="row"><button type="button" class="pri fit" data-act="esave" data-k="${esc(k)}">Save changes</button><button type="button" class="fit" data-act="ecancel">Cancel</button></div>
  </div>`;
}
function readEditor(q) {
  const choices = [0, 1, 2, 3].map(i => str($('e_c' + i).value)).filter(Boolean);
  const pick = document.querySelector('input[name=e_ans]:checked');
  const codes = v => v.split(/[,\s]+/).map(codeOf).filter(Boolean);
  const lo = codes($('e_lo').value).filter(c => S.lo[c]);
  const ek = codes($('e_ek').value).filter(c => S.ek[c]);
  const topic = (lo[0] && S.lo[lo[0]].topic) || q.topic;
  return { ...q, stem: str($('e_stem').value), choices, answer: Math.min(pick ? +pick.value : q.answer, choices.length - 1), explanation: str($('e_expl').value), lo, ek, skill: str($('e_skill').value), calc: str($('e_calc').value) ? { expression: str($('e_calc').value) } : null, topic, unit: topic ? topic.split('.')[0] : q.unit, suggested: false };
}
function setEditorHTML(set, k) {
  return `<div class="edit" data-k="${esc(k)}">${scenFieldsHTML(set)}
    <div class="row"><button type="button" class="pri fit" data-act="ssave" data-k="${esc(k)}">Save scenario</button><button type="button" class="fit" data-act="ecancel">Cancel</button></div>
  </div>`;
}
function scenFieldsHTML(set) {
  const t = set.table;
  const tsv = t ? [t.columns.join(' | '), ...t.rows.map(r => r.join(' | '))].join('\n') : '';
  return `<label>Scenario title<input id="s_title" value="${esc(set.title)}"></label>
    <label>Scenario<textarea id="s_text" style="min-height:150px">${esc(set.text)}</textarea></label>
    <label>Table title<input id="s_ttitle" value="${esc(t ? t.title : '')}"></label>
    <label>Table <span class="muted">(first line = column headings; separate cells with | )</span><textarea id="s_table">${esc(tsv)}</textarea></label>
    ${[0, 1].map(i => chartEditorHTML((set.charts || [])[i], i)).join('')}`;
}
function chartEditorHTML(c, i) {
  const body = `<div class="row">
      <label>Chart type<select id="s_ct${i}">${BBCharts.TYPES.map(t => `<option value="${t}" ${c && c.type === t ? 'selected' : ''}>${BBCharts.TYPE_NAMES[t]}</option>`).join('')}</select></label>
      <label>Numbers are<select id="s_cf${i}">${[['number', 'Plain numbers'], ['dollars', 'Dollars'], ['percent', 'Percents']].map(([v, l]) => `<option value="${v}" ${c && c.format === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <label>Chart title<input id="s_cti${i}" value="${esc(c ? c.title : '')}" placeholder="FIGURE ${i + 1}. ..."></label>
    <div class="row"><label>Label under the categories<input id="s_cx${i}" value="${esc(c ? c.xLabel : '')}"></label><label>Label along the numbers<input id="s_cy${i}" value="${esc(c ? c.yLabel : '')}"></label></div>
    <label>Chart data <span class="muted">(first line: "Label | Series name | Series name"; then one line per category. A pie chart uses one series.)</span><textarea id="s_cd${i}" placeholder="Label | Sales\nJanuary | 1200\nFebruary | 1500">${esc(BBCharts.toText(c))}</textarea></label>`;
  return `<details class="cbox" ${c ? 'open' : ''}><summary>${c ? 'Chart ' + (i + 1) + ': ' + esc(c.title || BBCharts.TYPE_NAMES[c.type]) : 'Add ' + (i ? 'a second' : 'a') + ' chart'}</summary>${body}<p class="small muted" style="margin:0">Clear the data box to remove this chart.</p></details>`;
}
function readSetEditor() {
  const lines = $('s_table').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => l.split('|').map(c => c.trim()));
  const table = lines.length > 1 ? { title: str($('s_ttitle').value), columns: lines[0], rows: lines.slice(1) } : null;
  const charts = [0, 1].map(i => BBCharts.fromText({ type: $('s_ct' + i).value, format: $('s_cf' + i).value, title: $('s_cti' + i).value, xLabel: $('s_cx' + i).value, yLabel: $('s_cy' + i).value }, $('s_cd' + i).value)).filter(Boolean);
  return { title: str($('s_title').value), text: str($('s_text').value), table, charts };
}

function groupHTML(g, ctx, startNum) {
  let n = startNum || 1;
  const gk = g.key;
  const allSel = g.questions.every(q => isSel(q, ctx));
  let h = '<article class="group">';
  if (g.set) {
    if (S.editing === 'set:' + gk) h += setEditorHTML(g.set, gk);
    else h += `<div class="scen">
      <div class="qhead"><input type="checkbox" data-act="gsel" data-g="${esc(gk)}" ${allSel ? 'checked' : ''} aria-label="Select all questions in this set"><h3 style="flex:1">${esc(g.set.title || 'Scenario')}</h3>${ctx !== 'view' ? `<button type="button" class="link" data-act="sedit" data-g="${esc(gk)}">Edit scenario</button>` : ''}</div>
      <div class="muted small" style="margin:2px 0 8px">Questions ${n}–${n + g.questions.length - 1} refer to the following.</div>
      ${g.set.text ? `<div class="txt">${esc(g.set.text)}</div>` : ''}${figsHTML(g.set)}</div>`;
  }
  for (const q of g.questions) {
    const k = ctx === 'bank' ? q.id : q.key;
    if (S.editing === k) { h += editorHTML(q, k); n++; continue; }
    h += `<div class="q">
      <div class="qhead">${ctx !== 'view' ? `<input type="checkbox" data-act="qsel" data-k="${esc(k)}" ${isSel(q, ctx) ? 'checked' : ''} aria-label="Select question ${n}">` : ''}<span class="qnum">${n}.</span><div class="stem">${esc(q.stem)}</div></div>
      <ol class="ch">${q.choices.map((c, i) => `<li class="${i === q.answer ? 'ok' : ''}">(${LET[i]}) ${esc(c)}${i === q.answer ? ' ✓' : ''}</li>`).join('')}</ol>
      ${q.explanation ? `<div class="expl">${esc(q.explanation)}</div>` : ''}
      ${chipsHTML(q, ctx)}
      ${ctx !== 'view' ? `<div class="acts"><button type="button" class="link" data-act="edit" data-k="${esc(k)}">Edit</button>${ctx !== 'bank' ? `<button type="button" class="link" data-act="revise" data-k="${esc(k)}">Ask Claude to revise</button>` : ''}<button type="button" class="link danger" data-act="del" data-k="${esc(k)}">${ctx === 'bank' ? 'Delete' : 'Discard'}</button></div>` : ''}
      ${S.revising === k ? `<form class="edit" data-act="revform" data-k="${esc(k)}"><label>What should change?<textarea id="r_txt" placeholder="e.g. Make the distractors harder. Change the numbers. Assess 2.5.A.4 instead."></textarea></label><div class="row"><button class="pri fit" type="submit">Revise</button><button class="fit" type="button" data-act="ecancel">Cancel</button></div></form>` : ''}
    </div>`;
    n++;
  }
  return h + '</article>';
}
function isSel(q, ctx) { return ctx === 'bank' ? S.bsel.has(q.id) : !!q.sel; }

/* ---------- WRITE ---------- */
function wTopics() { topicOptions($('wTopic'), $('wUnit').value); wLos(); }
function wLos() {
  const t = S.topic[$('wTopic').value]; if (!t) return;
  $('wLos').innerHTML = t.los.map(l => `<label class="chk"><input type="checkbox" value="${l.code}" checked><span><b>${l.code}</b> ${esc(l.text)}</span></label>`).join('');
}
function saveWForm() { store.set('wform', { type: $('wType').value, fcount: $('wFCount').value, unit: $('wUnit').value, topic: $('wTopic').value, count: $('wCount').value, diff: $('wDiff').value, format: $('wFormat').value, data: $('wData').value, skill: $('wSkill').value, extra: $('wExtra').value }); }
function loadWForm() {
  const f = store.get('wform', null); if (!f) return wTopics();
  $('wUnit').value = f.unit || '1'; wTopics();
  if (f.topic && S.topic[f.topic] && S.topic[f.topic].unit === $('wUnit').value) { $('wTopic').value = f.topic; wLos(); }
  for (const [id, k] of [['wType', 'type'], ['wFCount', 'fcount'], ['wCount', 'count'], ['wDiff', 'diff'], ['wFormat', 'format'], ['wData', 'data'], ['wSkill', 'skill'], ['wExtra', 'extra']]) if (f[k] != null) $(id).value = f[k];
}
function writerPrompt() {
  const t = S.topic[$('wTopic').value];
  const los = [...$('wLos').querySelectorAll('input:checked')].map(i => i.value);
  const n = +$('wCount').value, fmt = $('wFormat').value, data = $('wData').value, skill = $('wSkill').value, extra = str($('wExtra').value);
  const existing = Object.values(S.q).filter(q => !q.deleted && q.topic === t.id).slice(0, 40).map(q => '- ' + q.stem.slice(0, 160)).join('\n');
  const dataTxt = { table: ', plus a data table the questions use', chart: ', plus one or two charts (bar, line, or pie; pick what fits the data) that the questions use', both: ', plus a chart and a data table that the questions use', text: ' (text only, no table or chart)' }[data] || ' (add a data table or chart if it makes the questions better)';
  return `You write multiple-choice questions for teachers of AP Business with Personal Finance (College Board).

COURSE: Unit ${t.unit}, Topic ${t.id} ${t.name}
LEARNING OBJECTIVES AND ESSENTIAL KNOWLEDGE TO ASSESS:
${los.map(c => { const l = S.lo[c]; return `${l.code} ${l.text}\n` + l.eks.map(e => `  ${e.code} ${e.text}`).join('\n'); }).join('\n')}

SKILLS (use these codes):
${S.fw.skills.map(s => s[0] + ' ' + s[1]).join('\n')}

OFFICIAL SAMPLE QUESTIONS FROM THE CED. Match this style: realistic fictional scenarios, "Which of the following…" stems, four parallel options, precise wording.
${S.fw.style}
${S.fw.style_key}

TASK: ${fmt === 'set'
    ? `Write ONE set: a shared scenario of about 120–220 words about a fictional business or household${dataTxt}, followed by ${n} questions that all refer to it. Return one group.`
    : `Write ${n} standalone questions, each its own group with "set": null; put any short scenario (1–3 sentences) in the stem.${['table', 'chart', 'both'].includes(data) ? ` One or two questions should use a small ${data === 'table' ? 'table' : 'chart'}: give each such question its own set holding the figure.` : ''}`}
Difficulty: ${$('wDiff').value}.${skill ? ' Focus on skill ' + skill + '.' : ''}
${extra ? 'TEACHER REQUEST: ' + extra : ''}
${existing ? 'Don’t repeat these questions already in the bank:\n' + existing : ''}

${RULES}

Reply with only JSON in this shape:
${SCHEMA}`;
}
async function writeGo(e) {
  e.preventDefault();
  saveWForm();
  if (S.wMode === 'frq') { saveScope(); return writeFrqGo(); }
  if (!$('wLos').querySelector('input:checked')) return status('wStatus', 'Check at least one learning objective.', true);
  const topic = $('wTopic').value;
  const busy = thinking($('wOut'), 'Claude is writing your questions');
  $('wGo').disabled = true; status('wStatus', '');
  try {
    const r = await ask(writerPrompt(), { signal: busy.signal, tier: $('wDeep').checked ? 'complex' : undefined });
    const groups = normGroups(r, topic);
    if (!groups.length) throw { code: 'invalid_json' };
    S.drafts = [...groups, ...S.drafts];
    persistDrafts();
    status('wStatus', `Drafted ${groups.reduce((a, g) => a + g.questions.length, 0)} questions. Check them, then save the ones you want.`);
  } catch (err) { status('wStatus', errMsg(err), err.code !== 'cancelled'); }
  finally { busy.done(); $('wGo').disabled = false; renderDrafts(); }
}
function persistDrafts() { store.set('drafts', S.drafts); store.set('idrafts', S.idrafts); store.set('fdrafts', S.fdrafts); }
function renderDrafts() {
  if (S.wMode === 'frq') return renderFDrafts();
  const out = $('wOut'); const busy = out.querySelector('.thinking');
  let n = 1;
  out.innerHTML = S.drafts.length ? S.drafts.map(g => { const h = groupHTML(g, 'draft', n); n += g.questions.length; return h; }).join('')
    : `<div class="empty"><h3>No drafts yet</h3><p>Choose a topic and select <b>Write questions</b>. A set of four takes Claude about a minute.</p></div>`;
  if (busy) out.prepend(busy);
  const all = S.drafts.flatMap(g => g.questions), sel = all.filter(q => q.sel).length;
  $('wInfo').textContent = all.length ? `${all.length} draft${all.length > 1 ? 's' : ''} · ${sel} selected` : 'Drafts appear here.';
  $('wSave').disabled = !sel || !S.db || !S.canWrite;
  $('wMore').classList.toggle('hide', !all.length);
}

async function reviseOne(list, k, request, rerender, statusId) {
  const g = list.find(g => g.questions.some(q => q.key === k)); if (!g) return;
  const q = g.questions.find(q => q.key === k);
  const prompt = `You revise one AP Business with Personal Finance multiple-choice question for a teacher.
${g.set ? 'It belongs to this set scenario (keep the scenario; the question must still fit it):\n' + JSON.stringify(g.set) + '\n' : ''}
QUESTION: ${JSON.stringify(plainGroup({ set: null, questions: [q] }).questions[0])}
LEARNING OBJECTIVES AVAILABLE (codes + text):
${(S.topic[q.topic] ? S.topic[q.topic].los : []).map(l => `${l.code} ${l.text}\n` + l.eks.map(e => `  ${e.code} ${e.text}`).join('\n')).join('\n')}
TEACHER'S REQUEST: ${request}

${RULES}

Reply with only JSON: {"question": {"stem":"...","choices":["...","...","...","..."],"answer":"C","explanation":"...","lo":["..."],"ek":["..."],"skill":"1.C","calc":null}}`;
  S.revising = null; rerender();
  const busy = thinking($(statusId === 'wStatus' ? 'wOut' : 'iOut'), 'Claude is revising question');
  try {
    const r = await ask(prompt, { signal: busy.signal });
    const nq = normQ(r && r.question, q.topic); if (!nq) throw { code: 'invalid_json' };
    nq.key = q.key;
    g.questions[g.questions.indexOf(q)] = nq;
    persistDrafts();
    status(statusId, 'Revised. The new version replaced the old one.');
  } catch (err) { status(statusId, errMsg(err), err.code !== 'cancelled'); }
  finally { busy.done(); rerender(); }
}
async function reviseBatch(e) {
  e.preventDefault();
  const request = str($('wMoreTxt').value); if (!request) return;
  if (S.wMode === 'frq') { $('wMoreTxt').value = ''; return reviseFrqs(request); }
  const busy = thinking($('wOut'), 'Claude is revising your drafts');
  $('wMoreGo').disabled = true;
  try {
    const prompt = `You revise AP Business with Personal Finance multiple-choice drafts for a teacher. Here are the current drafts, numbered in order:
${JSON.stringify({ groups: S.drafts.map(plainGroup) })}

LEARNING OBJECTIVES AVAILABLE:
${[...new Set(S.drafts.flatMap(g => g.questions.map(q => q.topic)))].filter(t => S.topic[t]).flatMap(t => S.topic[t].los).map(l => `${l.code} ${l.text}\n` + l.eks.map(e => `  ${e.code} ${e.text}`).join('\n')).join('\n')}

TEACHER'S REQUEST: ${request}
Apply the request and return ALL drafts (changed and unchanged) in the same order.

${RULES}

Reply with only JSON in this shape:
${SCHEMA}`;
    const r = await ask(prompt, { signal: busy.signal });
    const groups = normGroups(r, S.drafts[0] && S.drafts[0].questions[0].topic);
    if (!groups.length) throw { code: 'invalid_json' };
    S.drafts = groups; persistDrafts(); $('wMoreTxt').value = '';
    status('wStatus', 'Drafts revised.');
  } catch (err) { status('wStatus', errMsg(err), err.code !== 'cancelled'); }
  finally { busy.done(); $('wMoreGo').disabled = false; renderDrafts(); }
}

/* list handlers shared by drafts and imports */
function draftClicks(list, rerender, statusId) {
  return e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act, k = b.dataset.k, gk = b.dataset.g;
    const findQ = () => { for (const g of list()) for (const q of g.questions) if (q.key === k) return [g, q]; return []; };
    if (act === 'qsel') { const [, q] = findQ(); if (q) { q.sel = b.checked; persistDrafts(); rerender(); } }
    else if (act === 'gsel') { const g = list().find(g => g.key === gk); g.questions.forEach(q => q.sel = b.checked); persistDrafts(); rerender(); }
    else if (act === 'edit') { S.editing = k; S.revising = null; rerender(); }
    else if (act === 'sedit') { S.editing = 'set:' + gk; rerender(); }
    else if (act === 'ecancel') { S.editing = null; S.revising = null; rerender(); }
    else if (act === 'esave') { const [g, q] = findQ(); if (q) { g.questions[g.questions.indexOf(q)] = readEditor(q); S.editing = null; persistDrafts(); rerender(); } }
    else if (act === 'ssave') { const g = list().find(g => g.key === b.closest('.edit').dataset.k); if (g) { g.set = readSetEditor(); S.editing = null; persistDrafts(); rerender(); } }
    else if (act === 'revise') { S.revising = k; S.editing = null; rerender(); const t = $('r_txt'); if (t) t.focus(); }
    else if (act === 'del') {
      const [g, q] = findQ(); if (!q) return;
      g.questions.splice(g.questions.indexOf(q), 1);
      const L = list(); if (!g.questions.length) L.splice(L.indexOf(g), 1);
      persistDrafts(); rerender();
    }
  };
}

async function saveGroups(groups, source) {
  const ids = [];
  for (const g of groups) {
    const sel = g.questions.filter(q => q.sel); if (!sel.length) continue;
    let setId = null;
    if (g.set) {
      const ref = S.db.collection('sets').doc();
      await ref.set({ title: g.set.title || '', text: g.set.text || '', tableJson: g.set.table ? JSON.stringify(g.set.table) : '', chartsJson: (g.set.charts || []).length ? JSON.stringify(g.set.charts) : '', topic: sel[0].topic || '', by: S.me || '', at: Date.now() });
      setId = ref.id;
    }
    for (let i = 0; i < sel.length; i++) {
      const q = sel[i];
      const ref = S.db.collection('questions').doc();
      await ref.set({ stem: q.stem, choices: q.choices, answer: q.answer, explanation: q.explanation || '', lo: q.lo || [], ek: q.ek || [], skill: q.skill || '', calc: q.calc || null, topic: q.topic || '', unit: q.unit || '', setId, setOrder: i, source, needsFigure: !!q.needsFigure, by: S.me || '', at: Date.now(), updated: Date.now(), deleted: false });
      ids.push(ref.id);
    }
  }
  return ids;
}
async function saveDrafts(which) {
  const isImp = which === 'import';
  const list = isImp ? S.idrafts : S.drafts;
  const btn = $(isImp ? 'iSave' : 'wSave'); btn.disabled = true;
  try {
    const ids = await saveGroups(list, isImp ? 'import' : 'writer');
    let msg = `Saved ${ids.length} question${ids.length === 1 ? '' : 's'} to the bank.`;
    if (isImp && $('iAsm').checked && ids.length) {
      const title = str($('iAsmName').value) || 'Imported test';
      await S.db.collection('assessments').doc().set({ title, instructions: '', items: ids, perm: {}, orig: null, by: S.me || '', at: Date.now(), updated: Date.now() });
      msg += ` Made the assessment “${title}”.`;
    }
    for (const g of list) g.questions = g.questions.filter(q => !q.sel);
    const keep = list.filter(g => g.questions.length);
    if (isImp) S.idrafts = keep; else S.drafts = keep;
    persistDrafts(); toast(msg);
  } catch (err) {
    toast(err && err.code === 'quota_exceeded' ? 'The shared database is full. Delete old items, then try again.' : 'Couldn’t save: ' + ((err && (err.message || err.code)) || 'unknown error'));
  } finally { isImp ? renderImports() : renderDrafts(); }
}

/* ---------- BANK ---------- */
function bankGroups(filterFn) {
  const qs = Object.entries(S.q).map(([id, q]) => ({ ...q, id })).filter(q => !q.deleted);
  const groups = new Map();
  for (const q of qs) {
    const gk = q.setId || 'q:' + q.id;
    if (!groups.has(gk)) groups.set(gk, { key: gk, set: q.setId && S.sets[q.setId] ? setOut(S.sets[q.setId]) : null, questions: [] });
    groups.get(gk).questions.push(q);
  }
  const out = [...groups.values()];
  for (const g of out) g.questions.sort((a, b) => (a.setOrder || 0) - (b.setOrder || 0));
  return out.filter(filterFn).sort((a, b) => Math.max(...b.questions.map(q => q.at || 0)) - Math.max(...a.questions.map(q => q.at || 0)));
}
function setOut(s) { let table = null, charts = []; try { table = s.tableJson ? JSON.parse(s.tableJson) : null; } catch {} try { charts = s.chartsJson ? JSON.parse(s.chartsJson) : []; } catch {} return { title: s.title, text: s.text, table, charts }; }
function computeUsed() {
  S.usedBy = {}; S.frqUsedBy = {};
  for (const [id, a] of Object.entries(S.asm)) {
    for (const q of a.items || []) (S.usedBy[q] = S.usedBy[q] || []).push({ id, title: a.title });
    for (const f of a.frqs || []) (S.frqUsedBy[f] = S.frqUsedBy[f] || []).push({ id, title: a.title });
  }
}
function renderBank() {
  if (S.editing && document.activeElement && document.activeElement.closest('#bOut .edit')) return;
  if (S.bMode === 'frq') return renderBankF();
  computeUsed();
  const term = str($('bSearch').value).toLowerCase(), unit = $('bUnit').value, topic = $('bTopic').value, use = $('bUse').value, by = $('bBy').value;
  const match = q => (!unit || q.unit === unit) && (!topic || q.topic === topic) && (!by || q.by === by)
    && (!use || (use === 'used') === !!(S.usedBy[q.id] || []).length);
  const groups = bankGroups(g => {
    if (!g.questions.some(match)) return false;
    if (!term) return true;
    const hay = [g.set ? g.set.title + ' ' + g.set.text : '', ...g.questions.flatMap(q => [q.stem, ...q.choices, q.explanation, ...(q.lo || []), ...(q.ek || [])])].join(' ').toLowerCase();
    return hay.includes(term);
  });
  const total = Object.values(S.q).filter(q => !q.deleted).length;
  let n = 1;
  $('bOut').innerHTML = !S.ready.q && S.db ? '<div class="thinking"><span class="dots"></span>Loading the shared bank…</div>'
    : groups.length ? groups.map(g => { const h = groupHTML(g, 'bank', n); n += g.questions.length; return h; }).join('')
    : total ? '<div class="empty"><h3>No questions match</h3><p>Try clearing a filter.</p></div>'
    : '<div class="empty"><h3>The bank is empty</h3><p>Write questions on the <a href="#write">Write</a> tab or bring in an old test on <a href="#import">Import</a>. Everything saved here is shared with your colleagues.</p></div>';
  const shown = groups.reduce((a, g) => a + g.questions.length, 0);
  $('bInfo').textContent = `${shown} of ${total} question${total === 1 ? '' : 's'}${S.bsel.size ? ` · ${S.bsel.size} selected` : ''}`;
  $('bAdd').disabled = !S.bsel.size || !S.canWrite;
  bankSelects([...new Set(Object.values(S.q).map(q => q.by).filter(Boolean))]);
}
function bankSelects(ids) {
  const asms = Object.entries(S.asm).sort((a, b) => (b[1].updated || 0) - (a[1].updated || 0));
  const cur = $('bAsm').value;
  $('bAsm').innerHTML = asms.map(([id, a]) => `<option value="${esc(id)}">${esc(a.title)}</option>`).join('') + '<option value="__new">A new assessment</option>';
  if (cur && [...$('bAsm').options].some(o => o.value === cur)) $('bAsm').value = cur;
  const bcur = $('bBy').value;
  $('bBy').innerHTML = '<option value="">Anyone</option>' + ids.map(id => `<option value="${esc(id)}">${esc(nameOf(id))}</option>`).join('');
  $('bBy').value = bcur;
  loadNames(ids);
}
async function loadNames(ids) {
  if (!S.user || !S.user.profiles) return;
  const need = ids.filter(id => id && id !== S.me && !(id in S.names)); if (!need.length) return;
  need.forEach(id => S.names[id] = '');
  try { const ps = await S.user.profiles(need); for (const id of need) S.names[id] = (ps && ps[id] && ps[id].name) || ''; renderView(); } catch {}
}
async function bankClick(e) {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, k = b.dataset.k, gk = b.dataset.g;
  if (act === 'qsel') { b.checked ? S.bsel.add(k) : S.bsel.delete(k); renderBank(); }
  else if (act === 'gsel') { const g = bankGroups(g => g.key === gk)[0]; if (g) g.questions.forEach(q => b.checked ? S.bsel.add(q.id) : S.bsel.delete(q.id)); renderBank(); }
  else if (act === 'edit') { S.editing = k; renderBank(); }
  else if (act === 'sedit') { S.editing = 'set:' + gk; renderBank(); }
  else if (act === 'ecancel') { S.editing = null; renderBank(); }
  else if (act === 'esave') {
    const q = { ...S.q[k], id: k }; const n = readEditor(q);
    try { await S.db.doc('questions/' + k).update({ stem: n.stem, choices: n.choices, answer: n.answer, explanation: n.explanation, lo: n.lo, ek: n.ek, skill: n.skill, calc: n.calc, topic: n.topic || '', unit: n.unit || '', updated: Date.now() }); S.editing = null; toast('Question updated.'); }
    catch (err) { toast('Couldn’t save: ' + (err.code || 'error')); }
    renderBank();
  }
  else if (act === 'ssave') {
    const id = b.closest('.edit').dataset.k; const s = readSetEditor();
    try { await S.db.doc('sets/' + id).update({ title: s.title, text: s.text, tableJson: s.table ? JSON.stringify(s.table) : '', chartsJson: s.charts.length ? JSON.stringify(s.charts) : '', updated: Date.now() }); S.editing = null; toast('Scenario updated.'); }
    catch (err) { toast('Couldn’t save: ' + (err.code || 'error')); }
    renderBank();
  }
  else if (act === 'del') {
    try { await S.db.doc('questions/' + k).update({ deleted: true, deletedAt: Date.now() }); S.bsel.delete(k); toast('Deleted. Restore it from the Course tab if you change your mind.'); }
    catch (err) { toast('Couldn’t delete: ' + (err.code || 'error')); }
  }
}
async function bankAdd() {
  let id = $('bAsm').value;
  if (S.bMode === 'frq') {
    const chosen = Object.keys(S.frq).filter(f => S.fsel.has(f)).sort((a, b) => (S.frq[a].at || 0) - (S.frq[b].at || 0));
    try {
      if (id === '__new') { const ref = S.db.collection('assessments').doc(); await ref.set({ title: 'New assessment, ' + fmtDate(Date.now()), instructions: '', items: [], frqs: chosen, perm: {}, orig: null, by: S.me || '', at: Date.now(), updated: Date.now() }); id = ref.id; }
      else { const fr = [...arr(S.asm[id].frqs)]; for (const f of chosen) if (!fr.includes(f)) fr.push(f); await S.db.doc('assessments/' + id).update({ frqs: fr, updated: Date.now() }); }
      S.fsel.clear(); toast(`Added ${chosen.length} free-response question${chosen.length === 1 ? '' : 's'} to Section II.`);
      S.curAsm = id; location.hash = 'assessments';
    } catch (err) { toast('Couldn’t add: ' + (err.code || 'error')); }
    return;
  }
  const order = bankGroups(() => true).flatMap(g => g.questions.map(q => q.id)).reverse();
  const chosen = order.filter(q => S.bsel.has(q));
  // keep set questions together in their set order
  const sorted = [];
  for (const q of chosen) if (!sorted.includes(q)) {
    const sid = S.q[q].setId;
    if (sid) chosen.filter(x => S.q[x].setId === sid).sort((a, b) => S.q[a].setOrder - S.q[b].setOrder).forEach(x => sorted.push(x));
    else sorted.push(q);
  }
  try {
    if (id === '__new') {
      const ref = S.db.collection('assessments').doc();
      await ref.set({ title: 'New assessment, ' + fmtDate(Date.now()), instructions: '', items: sorted, perm: {}, orig: null, by: S.me || '', at: Date.now(), updated: Date.now() });
      id = ref.id;
    } else {
      const a = S.asm[id]; const items = [...(a.items || [])];
      for (const q of sorted) if (!items.includes(q)) items.push(q);
      await S.db.doc('assessments/' + id).update({ items, updated: Date.now() });
    }
    S.bsel.clear();
    toast(`Added ${sorted.length} question${sorted.length === 1 ? '' : 's'}.`);
    S.curAsm = id; location.hash = 'assessments';
  } catch (err) { toast('Couldn’t add: ' + (err.code || 'error')); }
}

/* ---------- IMPORT ---------- */
async function fileText(file, wantImages) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    await lib('pdf'); await lib('pdfw');
    const pdfjs = window.pdfjsLib; pdfjs.GlobalWorkerOptions.workerSrc = LIBS.pdfw;
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    let text = '';
    for (let p = 1; p <= pdf.numPages; p++) {
      const tc = await (await pdf.getPage(p)).getTextContent();
      text += `\n[Page ${p}]\n` + tc.items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join('');
    }
    if (text.replace(/\[Page \d+\]|\s/g, '').length > 80 * pdf.numPages || !wantImages) return { text };
    const images = [];
    const lim = (await S.sample.limits().catch(() => null)) || {};
    const max = lim.images ? Math.min(lim.images.maxCount, 10) : 0;
    for (let p = 1; p <= Math.min(pdf.numPages, max); p++) {
      const page = await pdf.getPage(p); const vp = page.getViewport({ scale: 1.6 });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      images.push(await new Promise(r => c.toBlob(r, 'image/png')));
    }
    return { text: '', images, pages: pdf.numPages };
  }
  if (name.endsWith('.docx')) {
    await lib('mammoth');
    const r = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return { text: r.value };
  }
  return { text: await file.text() };
}
async function importGo(e) {
  e.preventDefault();
  const f = $('iFile').files[0], pasted = str($('iPaste').value);
  if (!f && !pasted) return status('iStatus', 'Choose a file or paste some questions.', true);
  $('iGo').disabled = true; status('iStatus', '');
  const busy = thinking($('iOut'), f ? 'Reading your file' : 'Claude is finding questions');
  try {
    let src = { text: pasted };
    if (f) src = await fileText(f, true);
    if (!src.text && !(src.images && src.images.length)) throw { code: 'empty_file' };
    let text = src.text || '';
    let cut = false;
    if (text.length > 150000) { text = text.slice(0, 150000); cut = true; }
    busy.done();
    const busy2 = thinking($('iOut'), 'Claude is finding the questions');
    const prompt = `You help a teacher move an existing test into a question bank for AP Business with Personal Finance (College Board).
From the test ${src.images ? 'in the attached page images' : 'below'}, extract EVERY multiple-choice question.
- Keep each stem and choice word for word (fix only obvious spacing or scanning errors). Drop the choice letters.
- When several questions share a scenario, passage, or table, put it in that group's "set" (text word for word; tables as "table"). Standalone questions get "set": null.
- If the test marks the correct answer, use it and set "answer_marked": true. Otherwise choose the best answer and set "answer_marked": false.
- If a question uses a bar, line, or pie chart whose numbers you can read, rebuild it in the set's "charts" (same shape as below). If you can't read a picture or chart, describe it briefly in the set text as [Figure: ...] and set "needs_figure": true.
- CHART shape: {"type":"bar"|"hbar"|"stacked"|"line"|"pie","title":"...","xLabel":"...","yLabel":"...","format":"number"|"dollars"|"percent","labels":["..."],"series":[{"name":"...","values":[numbers]}]}
- Skip free-response questions; count them in "skipped_frq".
- Tag "lo", "ek", and "skill" using ONLY these codes:
${loCompact(true)}
SKILLS: ${S.fw.skills.map(s => s[0] + ' ' + s[1]).join(' | ')}
- "explanation": one sentence on why the answer is correct.
- "calc": for a calculation question, {"expression": ...} with only numbers, + - * / ^ and parentheses evaluating to the number in the correct choice; otherwise null.

Reply with only JSON: {"groups":[{"set":{"title":"...","text":"...","table":{"title":"...","columns":["..."],"rows":[["..."]]} or null,"charts":[]} or null,"questions":[{"stem":"...","choices":["...","...","...","..."],"answer":"B","answer_marked":true,"needs_figure":false,"explanation":"...","lo":["..."],"ek":["..."],"skill":"1.A","calc":null}]}],"skipped_frq":0}
${src.images ? '' : '\nTEST:\n"""\n' + text + '\n"""'}`;
    try {
      const r = await ask(prompt, { signal: busy2.signal, images: src.images });
      const groups = normGroups(r, '');
      const stems = new Set(Object.values(S.q).filter(q => !q.deleted).map(q => norm(q.stem)));
      for (const g of groups) for (const q of g.questions) if (stems.has(norm(q.stem))) { q.dupe = true; q.sel = false; }
      S.idrafts = [...groups, ...S.idrafts]; persistDrafts();
      const nq = groups.reduce((a, g) => a + g.questions.length, 0);
      const frq = +(r && r.skipped_frq) || 0;
      status('iStatus', `Found ${nq} multiple-choice question${nq === 1 ? '' : 's'}${frq ? `; skipped ${frq} free-response` : ''}.${cut ? ' The file was long, so only the first part was read.' : ''}${src.images && src.pages > src.images.length ? ` Scanned file: read the first ${src.images.length} of ${src.pages} pages.` : ''}`);
    } finally { busy2.done(); }
  } catch (err) {
    status('iStatus', err.code === 'empty_file' ? 'No text found in that file. If it’s a scan, try pasting the questions instead.' : err.code ? errMsg(err) : 'Couldn’t read that file: ' + (err.message || err), err.code !== 'cancelled');
    busy.done();
  } finally { $('iGo').disabled = false; renderImports(); }
}
const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function renderImports() {
  const out = $('iOut'); const busy = out.querySelector('.thinking');
  let n = 1;
  out.innerHTML = S.idrafts.length ? S.idrafts.map(g => { const h = groupHTML(g, 'idraft', n); n += g.questions.length; return h; }).join('')
    : `<div class="empty"><h3>Nothing imported yet</h3><p>Upload a blank copy of a test. PDFs with selectable text and Word files work best; scanned PDFs are read as pictures.</p></div>`;
  if (busy) out.prepend(busy);
  const all = S.idrafts.flatMap(g => g.questions), sel = all.filter(q => q.sel).length;
  $('iInfo').textContent = all.length ? `${all.length} found · ${sel} selected` : 'Questions found in your test appear here.';
  $('iSave').disabled = !sel || !S.db || !S.canWrite;
}

/* ---------- ASSESSMENTS ---------- */
function renderAsmList() {
  if (S.curAsm && S.asm[S.curAsm]) return renderAsm();
  S.curAsm = null;
  $('aList').classList.remove('hide'); $('aDetail').classList.add('hide');
  const asms = Object.entries(S.asm).sort((a, b) => (b[1].updated || 0) - (a[1].updated || 0));
  $('aItems').innerHTML = asms.length ? asms.map(([id, a]) => `<div class="item"><div class="grow"><b>${esc(a.title)}</b><div class="small muted">${(a.items || []).filter(q => S.q[q] && !S.q[q].deleted).length} multiple choice${asmFrqs(a).length ? ` · ${asmFrqs(a).length} free response` : ''} · ${esc(nameOf(a.by))} · updated ${esc(fmtDate(a.updated))}</div></div><button type="button" class="pri" data-open="${esc(id)}">Open</button></div>`).join('')
    : '<div class="empty"><h3>No assessments yet</h3><p>Create one above, or select questions in the <a href="#bank">Bank</a> and choose <b>Add selected to assessment</b>.</p></div>';
  loadNames(asms.map(([, a]) => a.by));
}
function asmGroups(a) {
  const items = (a.items || []).filter(id => S.q[id] && !S.q[id].deleted);
  const groups = [];
  for (const id of items) {
    const q = { ...S.q[id], id };
    const perm = (a.perm || {})[id];
    if (perm && perm.length === q.choices.length) { q.choices = perm.map(i => S.q[id].choices[i]); q.answer = perm.indexOf(S.q[id].answer); }
    const last = groups[groups.length - 1];
    if (q.setId && last && last.setId === q.setId) last.questions.push(q);
    else groups.push({ key: q.setId ? 'a:' + q.setId + ':' + id : 'a:' + id, setId: q.setId || null, set: q.setId && S.sets[q.setId] ? setOut(S.sets[q.setId]) : null, questions: [q] });
  }
  return groups;
}
function renderAsm() {
  const id = S.curAsm, a = S.asm[id];
  $('aList').classList.add('hide'); $('aDetail').classList.remove('hide');
  if (!a) { $('aDetail').innerHTML = '<div class="thinking"><span class="dots"></span>Opening the assessment…</div>'; return; }
  if (document.activeElement && ['aTitle', 'aInstr'].includes(document.activeElement.id)) { renderAsmBody(a); return; }
  $('aDetail').innerHTML = `
    <button type="button" class="link" id="aBack">← All assessments</button>
    <div class="panel" style="margin:10px 0 18px">
      <label>Title<input id="aTitle" value="${esc(a.title)}"></label>
      <label>Directions for students <span class="muted">(printed under the title)</span><textarea id="aInstr" placeholder="e.g. Choose the best answer for each question.">${esc(a.instructions || '')}</textarea></label>
      <div class="row">
        <button type="button" class="pri fit" data-x="student">Download student copy</button>
        <button type="button" class="fit" data-x="key">Download answer key</button>
        <button type="button" class="fit" data-x="both">Download both</button>
        <span style="flex:1"></span>
        <button type="button" class="fit" data-x="shuffle">Shuffle</button>
        <button type="button" class="fit" data-x="unshuffle" ${a.orig ? '' : 'disabled'}>Undo shuffle</button>
        <button type="button" class="fit" data-x="copy">Make a copy</button>
        <button type="button" class="fit danger" data-x="delete">Delete</button>
      </div>
      <p class="small muted" style="margin:0">Word files open in Word or Google Docs (upload to Drive, then Open with Google Docs) and print from there. Shuffle mixes the question order (sets stay together) and the answer choices.</p>
    </div>
    <div id="aBody" class="cards"></div>`;
  renderAsmBody(a);
}
function renderAsmBody(a) {
  const groups = asmGroups(a), frqs = asmFrqs(a);
  let n = 1;
  const secI = groups.map((g, gi) => {
    const start = n; n += g.questions.length;
    const qs = g.questions.map((q, qi) => `<div class="q"><div class="qhead"><span class="qnum">${start + qi}.</span><div class="stem">${esc(q.stem)}</div><button type="button" class="link danger" data-rm="${esc(q.id)}">Remove</button></div>
      <ol class="ch">${q.choices.map((c, i) => `<li class="${i === q.answer ? 'ok' : ''}">(${LET[i]}) ${esc(c)}${i === q.answer ? ' ✓' : ''}</li>`).join('')}</ol>${chipsHTML({ ...q, suggested: false }, 'asm')}</div>`).join('');
    const mv = `<div class="row" style="justify-content:flex-end;padding:8px 12px 0"><button type="button" class="link fit" data-mv="${gi}:-1" ${gi ? '' : 'disabled'}>Move up</button><button type="button" class="link fit" data-mv="${gi}:1" ${gi < groups.length - 1 ? '' : 'disabled'}>Move down</button></div>`;
    return `<article class="group">${mv}${g.set ? `<div class="scen"><h3>${esc(g.set.title || 'Scenario')}</h3><div class="muted small">Questions ${start}–${n - 1} refer to the following.</div><div class="txt">${esc(g.set.text)}</div>${figsHTML(g.set)}</div>` : ''}${qs}</article>`;
  }).join('');
  const secII = frqs.map((f, i) => frqHTML(f, 'asm', i + 1, { first: !i, last: i === frqs.length - 1 })).join('');
  $('aBody').innerHTML = !groups.length && !frqs.length ? '<div class="empty"><h3>No questions on this assessment yet</h3><p>Go to the <a href="#bank">Bank</a>, select multiple-choice or free-response questions, choose this assessment, and select <b>Add selected to assessment</b>.</p></div>'
    : (frqs.length && groups.length ? `<div class="sechead">Section I: Multiple Choice <span class="muted small" style="font-family:var(--sans);font-weight:400">${groups.reduce((x, g) => x + g.questions.length, 0)} questions</span></div>` : '') + secI
      + (frqs.length ? `<div class="sechead" style="margin-top:22px">Section II: Free Response <span class="muted small" style="font-family:var(--sans);font-weight:400">${frqs.length} question${frqs.length > 1 ? 's' : ''} · ${frqs.reduce((x, f) => x + frqPoints(f), 0)} points</span></div>` + secII : '');
}
const letterRef = /\b(both|neither|all|none)\b.*\b(above|[A-D])\b|\b[A-D] and [A-D]\b/i;
function shuffleArr(x) { for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; }
async function asmClick(e) {
  const t = e.target;
  const id = S.curAsm, a = S.asm[id]; if (!a && t.id !== 'aBack') return;
  if (t.id === 'aBack') { S.curAsm = null; renderAsmList(); return; }
  const ref = S.db.doc('assessments/' + id);
  try {
    if (t.dataset.rm) { await ref.update({ items: a.items.filter(x => x !== t.dataset.rm), updated: Date.now() }); }
    else if (t.dataset.frm) { await ref.update({ frqs: arr(a.frqs).filter(x => x !== t.dataset.frm), updated: Date.now() }); }
    else if (t.dataset.fmv) {
      const [fid, d] = t.dataset.fmv.split(':'); const fr = asmFrqs(a).map(f => f.id); const i = fr.indexOf(fid), j = i + +d;
      if (i >= 0 && j >= 0 && j < fr.length) { [fr[i], fr[j]] = [fr[j], fr[i]]; await ref.update({ frqs: fr, updated: Date.now() }); }
    }
    else if (t.dataset.mv) {
      const [gi, d] = t.dataset.mv.split(':').map(Number);
      const groups = asmGroups(a); const g = groups.splice(gi, 1)[0]; groups.splice(gi + d, 0, g);
      await ref.update({ items: groups.flatMap(g => g.questions.map(q => q.id)), updated: Date.now() });
    }
    else if (t.dataset.x === 'shuffle') {
      const groups = shuffleArr(asmGroups(a)); const perm = {};
      for (const g of groups) for (const q of g.questions) {
        const orig = S.q[q.id].choices;
        if (orig.some(c => letterRef.test(c))) continue;
        perm[q.id] = shuffleArr(orig.map((_, i) => i));
      }
      await ref.update({ items: groups.flatMap(g => g.questions.map(q => q.id)), perm, orig: a.orig || a.items, updated: Date.now() });
      toast('Shuffled. The answer key follows the new order.');
    }
    else if (t.dataset.x === 'unshuffle') { await ref.update({ items: a.orig.filter(x => a.items.includes(x)).concat(a.items.filter(x => !a.orig.includes(x))), perm: {}, orig: null, updated: Date.now() }); }
    else if (t.dataset.x === 'copy') {
      const r2 = S.db.collection('assessments').doc();
      await r2.set({ title: a.title + ' (copy)', instructions: a.instructions || '', items: a.items || [], frqs: a.frqs || [], perm: a.perm || {}, orig: null, by: S.me || '', at: Date.now(), updated: Date.now() });
      S.curAsm = r2.id; toast('Copied. Shuffle the copy to make a Form B.');
    }
    else if (t.dataset.x === 'delete') {
      if (t.dataset.sure) { await ref.delete(); S.curAsm = null; toast('Assessment deleted. Its questions stay in the bank.'); renderAsmList(); }
      else { t.dataset.sure = '1'; t.textContent = 'Select again to delete'; }
    }
    else if (['student', 'key', 'both'].includes(t.dataset.x)) {
      t.disabled = true;
      try { const blob = await asmDocx(a, t.dataset.x); await download(`${a.title.replace(/[\\/:*?"<>|]+/g, '')} - ${t.dataset.x === 'key' ? 'Answer key' : t.dataset.x === 'both' ? 'Student copy and key' : 'Student copy'}.docx`, blob); }
      catch (err) { toast('Couldn’t make the Word file: ' + (err.message || err.code || err)); }
      finally { t.disabled = false; }
    }
  } catch (err) { toast('Couldn’t save: ' + (err.code || err.message || 'error')); }
}

/* ---------- Word documents ---------- */
async function docxKit() {
  await lib('docx');
  const D = window.docx;
  const runs = (t, o = {}) => String(t).split('\n').flatMap((line, i) => [new D.TextRun({ text: line, bold: o.bold, italics: o.italic, size: o.size, break: i ? 1 : 0 })]);
  const P = (t, o = {}) => new D.Paragraph({
    children: runs(t, o), alignment: o.center ? D.AlignmentType.CENTER : undefined,
    spacing: { before: o.before || 0, after: o.after == null ? 120 : o.after }, keepNext: !!o.keep, keepLines: true,
    indent: o.indent ? { left: o.indent, hanging: o.hang || 0 } : undefined,
    pageBreakBefore: !!o.pageBreak,
    border: o.line ? { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: '888888', space: 1 } } : undefined
  });
  const cell = (t, head, w) => new D.TableCell({ children: [P(t || ' ', { bold: head, after: 40, size: 21 })], shading: head ? { fill: 'E6EEF7', type: D.ShadingType.CLEAR, color: 'auto' } : undefined, margins: { top: 60, bottom: 60, left: 100, right: 100 }, width: w ? { size: w, type: D.WidthType.PERCENTAGE } : undefined });
  const table = (cols, rows, minH) => new D.Table({ width: { size: 100, type: D.WidthType.PERCENTAGE },
    rows: [new D.TableRow({ tableHeader: true, children: cols.map(c => cell(c, true)) }), ...rows.map(r => new D.TableRow({ height: minH ? { value: minH, rule: D.HeightRule.ATLEAST } : undefined, children: cols.map((_, i) => cell(r[i] || '', false)) }))] });
  const doc = children => new D.Document({ styles: { default: { document: { run: { font: 'Times New Roman', size: 24 } } } }, sections: [{ properties: { page: { margin: { top: 1080, bottom: 1080, left: 1080, right: 1080 } } }, children }] });
  const chart = async (c, maxW = 480) => {
    const im = await BBCharts.png(c); if (!im) return null;
    const w = Math.min(maxW, im.width), h = Math.round(im.height * w / im.width);
    return new D.Paragraph({ alignment: D.AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 160 }, children: [new D.ImageRun({ data: im.data, transformation: { width: w, height: h } })] });
  };
  return { D, P, table, doc, chart, blob: d => D.Packer.toBlob(d) };
}
async function frqFigs(K, f, out) {
  let buf = [];
  const flush = () => { if (buf.length) out.push(K.P(buf.join('\n'), {})); buf = []; };
  for (const line of (f.text || '').split('\n')) {
    const h = line.match(/^# (.+)/);
    if (h) { flush(); out.push(K.P(h[1], { bold: true, before: 160, keep: true, after: 60 })); }
    else if (!line.trim()) flush();
    else buf.push(line.trim());
  }
  flush();
  for (const t of f.tables || []) { if (t.title) out.push(K.P(t.title, { bold: true, center: true, keep: true, after: 60, before: 120 })); out.push(K.table(t.columns, t.rows)); out.push(K.P('', { after: 120 })); }
  for (const c of f.charts || []) { const im = await K.chart(c); if (im) out.push(im); }
}
async function asmDocx(a, mode) {
  const K = await docxKit(); const { P, table } = K;
  const groups = asmGroups(a), frqs = asmFrqs(a); const out = [];
  if (mode !== 'key') {
    out.push(P(a.title, { bold: true, size: 30, center: true, after: 160 }));
    out.push(P('Name: ______________________________     Date: ____________     Block: ______', { after: 200 }));
    if (a.instructions) out.push(P(a.instructions, { italic: true, after: 240 }));
    if (frqs.length && groups.length) out.push(P('Section I: Multiple Choice', { bold: true, size: 26, after: 120 }));
    let n = 1;
    for (const g of groups) {
      if (g.set) {
        out.push(P(g.questions.length > 1 ? `Questions ${n} through ${n + g.questions.length - 1} refer to the following.` : `Question ${n} refers to the following.`, { bold: true, before: 200, keep: true }));
        if (g.set.text) for (const para of g.set.text.split(/\n\s*\n/)) out.push(P(para, { keep: true }));
        if (g.set.table) { if (g.set.table.title) out.push(P(g.set.table.title, { bold: true, center: true, keep: true, after: 60 })); out.push(table(g.set.table.columns, g.set.table.rows)); out.push(P('', { after: 120 })); }
        for (const c of g.set.charts || []) { const im = await K.chart(c); if (im) out.push(im); }
      }
      for (const q of g.questions) {
        out.push(P(`${n}.\t${q.stem}`, { indent: 440, hang: 440, before: 160, keep: true }));
        q.choices.forEach((c, i) => out.push(P(`(${LET[i]})\t${c}`, { indent: 1000, hang: 520, after: 40, keep: i < q.choices.length - 1 })));
        n++;
      }
    }
    if (frqs.length) {
      out.push(P('Section II: Free Response', { bold: true, size: 26, after: 80, pageBreak: groups.length > 0 }));
      out.push(P('Directions: Respond to all parts of each question. Use complete sentences, and use data from the scenario where a part asks for it.', { italic: true, after: 200 }));
      for (let i = 0; i < frqs.length; i++) {
        const f = frqs[i];
        const T = FRQ_TYPES[f.type] || FRQ_TYPES.q3;
        out.push(P(`Question ${i + 1}: ${T.name} (${ptsTxt(frqPoints(f))})`, { bold: true, before: i ? 360 : 120, keep: true, pageBreak: i > 0 }));
        out.push(P(`Suggested time: ${T.time}.`, { italic: true, size: 20, after: 120 }));
        if (f.leadin && f.type === 'q4') out.push(P(f.leadin, { italic: true }));
        await frqFigs(K, f, out);
        if (f.leadin && f.type !== 'q4') out.push(P(f.leadin, { before: 120 }));
        out.push(P(`Respond to parts ${partsList(f)}.`, { bold: true, keep: true, before: 120, pageBreak: f.type === 'q4' }));
        let last = '';
        for (const p of f.parts) {
          const L = letterOf(p), sub = subOf(p);
          if (sub && L !== last) out.push(P(`(${L})\t${p.intro || ''}`, { indent: 440, hang: 440, before: 200, keep: true }));
          last = L;
          out.push(sub ? P(`${sub}.\t${p.prompt}`, { indent: 1000, hang: 520, before: 120, keep: true }) : P(`(${L})\t${p.prompt}`, { indent: 440, hang: 440, before: 160, keep: true }));
          for (let l = 0; l < p.lines; l++) out.push(P('', { line: true, before: 300, after: 0, keep: l < p.lines - 1 }));
        }
      }
    }
  }
  if (mode !== 'student') {
    out.push(P(`${a.title}: Answer key`, { bold: true, size: 30, center: true, after: 200, pageBreak: mode === 'both' }));
    if (groups.length) {
    const rows = []; let n = 1;
    for (const g of groups) for (const q of g.questions) { rows.push([String(n), LET[q.answer], (q.lo || []).join(', '), (q.ek || []).join(', '), q.skill || '']); n++; }
    out.push(table(['#', 'Answer', 'Learning objective', 'Essential knowledge', 'Skill'], rows));
    out.push(P('Explanations', { bold: true, before: 280 }));
    n = 1;
    for (const g of groups) for (const q of g.questions) { if (q.explanation) out.push(P(`${n}. (${LET[q.answer]}) ${q.explanation}`, { indent: 440, hang: 440, after: 80 })); n++; }
    }
    for (let i = 0; i < frqs.length; i++) {
      const f = frqs[i];
      out.push(P(`Scoring Guidelines for Question ${i + 1}: ${(FRQ_TYPES[f.type] || FRQ_TYPES.q3).name} (${ptsTxt(frqPoints(f))})`, { bold: true, size: 26, before: 200, pageBreak: i > 0 || groups.length > 0 }));
      const codes = [...f.lo, ...f.skills.map(s => 'Skill ' + s)].join(', ');
      if (codes) out.push(P(codes, { italic: true, size: 20, after: 160 }));
      const guide = (g, pts) => {
        if (g.examples.length) { out.push(P(`Examples that earn ${pts > 1 ? pts + ' points' : 'this point'} include the following:`, { keep: true, after: 60 })); for (const x of g.examples) out.push(P('•\t' + x, { indent: 720, hang: 360, after: 60 })); }
        if (g.nonexamples.length) { out.push(P(`Examples that do not earn ${pts > 1 ? 'full credit' : 'this point'}:`, { before: 80, keep: true, after: 60 })); for (const x of g.nonexamples) out.push(P('•\t' + x, { indent: 720, hang: 360, after: 60 })); }
        if (g.notes) out.push(P('Scoring notes: ' + g.notes, { before: 80, italic: true }));
      };
      for (const p of f.parts) {
        out.push(P(`${partName(p)}: ${p.prompt}`, { bold: true, before: 200, keep: true }));
        out.push(P(ptsTxt(partPts(p)), { italic: true, keep: true, after: 80 }));
        if (p.rows) for (const r of p.rows) { out.push(P(`${r.name} (${ptsTxt(r.points)})`, { bold: true, before: 120, keep: true, after: 60 })); guide(r, r.points); }
        else guide(p, 1);
      }
    }
  }
  return K.blob(K.doc(out));
}

/* ---------- PROJECTS ---------- */
function pMode(m) {
  S.pMode = m;
  $('pModeW').setAttribute('aria-pressed', m === 'w'); $('pModeI').setAttribute('aria-pressed', m === 'i');
  $('pWOpts').classList.toggle('hide', m !== 'w'); $('pIOpts').classList.toggle('hide', m !== 'i'); $('pKeyL').classList.toggle('hide', m !== 'w');
  $('pGo').textContent = m === 'w' ? 'Make worksheet' : 'Brainstorm ideas';
}
function pSrc() {
  const v = $('pSrc').value, p = S.projects && S.projects.find(p => p.id === v);
  $('pFileL').classList.toggle('hide', v !== 'upload'); $('pSecWrap').classList.toggle('hide', !p);
  if (p) $('pSecs').innerHTML = p.sections.map((s, i) => `<label class="chk"><input type="checkbox" value="${s.id}" ${i === 0 ? 'checked' : ''}><span><b>${esc(s.title)}</b> <span class="muted small">CED pp. ${esc(s.pages)}</span></span></label>`).join('');
}
async function projectSource() {
  const v = $('pSrc').value;
  if (v === 'upload') {
    const f = $('pFile').files[0]; if (!f) throw { msg: 'Choose your project file.' };
    const r = await fileText(f, false); if (!r.text.trim()) throw { msg: 'No text found in that file.' };
    return { name: f.name, text: r.text.slice(0, 120000), group: 'upload' };
  }
  const p = S.projects.find(p => p.id === v);
  const secs = [...$('pSecs').querySelectorAll('input:checked')].map(i => p.sections.find(s => s.id === i.value));
  if (!secs.length) throw { msg: 'Check at least one section.' };
  return { name: `${p.name} (CED): ${secs.map(s => s.title).join('; ')}`, text: secs.map(s => `## ${s.title}\n${s.text}`).join('\n\n').slice(0, 120000), group: p.id };
}
const WS_SHAPE = `{"title":"...","subtitle":"...","purpose":"2–3 student-facing sentences","los":["1.1.A"],"skills":["2.A"],"time":"about 2 class periods","sections":[{"heading":"...","intro":"short directions","tasks":[{"prompt":"...","chart":null,"response":{"type":"lines","lines":4}}]}],"teacher_key":[{"task":"3","answer":"sample answer or look-fors"}]}
"response" is one of {"type":"lines","lines":2-10}, {"type":"table","columns":["..."],"rows":[["given or blank cell", ""]]} (blank cells for students to fill), or {"type":"none"}. A task may include "chart" (data students read or interpret): ${CHART_EX} with type bar, hbar, stacked, line, or pie; otherwise null. Number tasks 1, 2, 3… straight through the worksheet; "task" in teacher_key uses those numbers.`;
async function projectGo(e) {
  e.preventDefault(); status('pStatus', '');
  let src; try { src = await projectSource(); } catch (err) { return status('pStatus', err.msg || 'Couldn’t read that file.', true); }
  await runWorksheet(src, S.pMode);
}
async function runWorksheet(src, mode, revise) {
  const extra = str($('pExtra').value);
  const los = Object.values(S.lo).map(l => `${l.code} ${l.text}`).join('\n');
  let prompt;
  if (mode === 'w') {
    const scaf = $('pScaf').value;
    prompt = `You design classroom materials for teachers of AP Business with Personal Finance (College Board).
${revise ? `Here is the current worksheet:\n${JSON.stringify(S.pDoc)}\nTEACHER'S CHANGE REQUEST: ${revise}\nApply the request and return the whole revised worksheet.` : `Using the project material below, make a guided STUDENT WORKSHEET that walks students through it.
Support level: ${scaf}${scaf === 'Extra scaffolding' ? ' (sentence starters, worked example, smaller steps, checklists)' : scaf.startsWith('Challenge') ? ' (fewer hints, deeper analysis, an extension task)' : ''}. Length when printed: ${$('pLen').value}.
${extra ? 'TEACHER REQUEST: ' + extra : ''}
The worksheet opens with a short purpose and the learning objectives it builds, then 2–5 sections with clear headings. Every task is a specific prompt students act on (analyze, calculate, decide, draft, justify). Include any data students need as tables, with realistic fictional numbers if the source gives none. Give answer space as lines or a table. End with a short reflection or exit question.
${$('pKey').checked ? 'Include a teacher key with a sample answer or look-fors for every task.' : 'Leave "teacher_key" empty.'}`}

LEARNING OBJECTIVES (use these codes):
${los}

Reply with only JSON in this shape:
${WS_SHAPE}
${revise ? '' : `\nPROJECT MATERIAL (${src.name}):\n"""\n${src.text}\n"""`}`;
  } else {
    prompt = `You design projects for teachers of AP Business with Personal Finance (College Board).
Using the project material below as the model for rigor, authenticity, and alignment, brainstorm ${$('pN').value} NEW project ideas, different from the source and from each other. Each takes about ${$('pDays').value}.
${extra ? 'TEACHER REQUEST: ' + extra : ''}
LEARNING OBJECTIVES (use these codes):
${los}
SKILLS: ${S.fw.skills.map(s => s[0] + ' ' + s[1]).join(' | ')}

Reply with only JSON: {"ideas":[{"title":"...","hook":"one student-facing sentence","summary":"2–3 sentences","los":["..."],"skills":["..."],"time":"...","grouping":"individual, pairs, or teams of up to 3","deliverables":["..."],"steps":["..."],"assessment":"how the teacher could assess it"}]}

PROJECT MATERIAL (${src.name}):
"""
${src.text}
"""`;
  }
  $('pGo').disabled = true;
  const busy = thinking($('pOut'), mode === 'w' ? (revise ? 'Claude is revising the worksheet' : 'Claude is building the worksheet') : 'Claude is brainstorming');
  try {
    const r = await ask(prompt, { signal: busy.signal });
    if (mode === 'w') { if (!r || !Array.isArray(r.sections)) throw { code: 'invalid_json' }; S.pDoc = { ...r, kind: 'worksheet', source: src.name, group: revise ? S.pDoc.group : src.group }; if (!revise) S.pSavedId = null; }
    else { if (!r || !Array.isArray(r.ideas)) throw { code: 'invalid_json' }; S.pDoc = { kind: 'ideas', source: src.name, group: src.group, title: 'Project ideas from ' + src.name.split(':')[0], ideas: r.ideas }; S.pSavedId = null; }
    store.set('pdoc', S.pDoc);
    status('pStatus', '');
  } catch (err) { status('pStatus', errMsg(err), err.code !== 'cancelled'); }
  finally { busy.done(); $('pGo').disabled = false; renderPDoc(); }
}
const codesChips = (los, skills) => `<div class="chips" style="padding:0">${arr(los).map(c => `<span class="chip" title="${esc(S.lo[codeOf(c)] ? S.lo[codeOf(c)].text : '')}">${esc(c)}</span>`).join('')}${arr(skills).map(s => `<span class="chip grey">Skill ${esc(s)}</span>`).join('')}</div>`;
function renderPDoc() {
  const d = S.pDoc, out = $('pOut'); const busy = out.querySelector('.thinking');
  if (!d) { out.innerHTML = `<div class="empty"><h3>Nothing yet</h3><p>Choose a source and a section. The Business Canvas and Financial Advisor projects come straight from the CED.</p></div>`; if (busy) out.prepend(busy); return; }
  const canSave = S.db && S.canWrite;
  const isIdeas = d.kind !== 'worksheet', fromLib = S.pSavedId && S.ws[S.pSavedId];
  const unsaved = isIdeas ? arr(d.ideas).filter(it => !it._saved).length : 0;
  const tools = `<div class="row" style="margin-bottom:12px">${isIdeas
      ? (fromLib ? '<span class="small muted fit">In the Library</span>' : `<button type="button" class="pri fit" data-p="saveall" ${canSave && unsaved ? '' : 'disabled'}>${unsaved ? `Save ${unsaved > 1 ? 'all ' + unsaved + ' ideas' : 'idea'} to Library` : 'All saved to Library'}</button>`)
      : `<button type="button" class="pri fit" data-p="save" ${canSave ? '' : 'disabled'}>${fromLib ? 'Save changes' : 'Save to Library'}</button><button type="button" class="fit" data-p="word">Download Word</button>`}
    <button type="button" class="fit" data-p="lib">Open Library</button><button type="button" class="fit" data-p="close">Close</button></div>`;
  if (isIdeas) {
    out.innerHTML = tools + `<div class="cards">${arr(d.ideas).map((it, i) => `<div class="idea"><h3>${esc(it.title)}</h3><p style="font-style:italic">${esc(it.hook)}</p><p>${esc(it.summary)}</p>${codesChips(it.los, it.skills)}
      <div class="small"><b>Time:</b> ${esc(it.time)} · <b>Grouping:</b> ${esc(it.grouping)}</div>
      <details><summary>Deliverables, steps, and assessment</summary><ul>${arr(it.deliverables).map(x => `<li>${esc(x)}</li>`).join('')}</ul><ol>${arr(it.steps).map(x => `<li>${esc(x)}</li>`).join('')}</ol><p><b>Assessment:</b> ${esc(it.assessment)}</p></details>
      <div class="row"><button type="button" class="pri fit" data-p="idea" data-i="${i}">Make a worksheet from this idea</button>${fromLib ? '' : `<button type="button" class="fit" data-p="saveidea" data-i="${i}" ${canSave && !it._saved ? '' : 'disabled'}>${it._saved ? 'Saved ✓' : 'Save idea'}</button>`}</div></div>`).join('')}</div>`;
  } else {
    let n = 0;
    out.innerHTML = tools + `<div class="ws"><h2>${esc(d.title)}</h2>${d.subtitle ? `<div class="muted">${esc(d.subtitle)}</div>` : ''}
      <div class="small muted">${esc(d.time || '')} · Source: ${esc(d.source || '')}</div>${codesChips(d.los, d.skills)}
      <p>${esc(d.purpose)}</p>
      ${arr(d.sections).map(s => `<div class="sec"><h3>${esc(s.heading)}</h3>${s.intro ? `<p class="muted">${esc(s.intro)}</p>` : ''}${arr(s.tasks).map(t => { n++; const r = t.response || {}; return `<div class="task" data-n="${n}."><div style="white-space:pre-wrap">${esc(t.prompt)}</div>${t.chart ? chartHTML(t.chart) : ''}${r.type === 'table' ? tableHTML(normTable({ columns: r.columns, rows: r.rows }) || null) : r.type === 'lines' ? '<div class="lines"></div>'.repeat(Math.min(+r.lines || 3, 4)) : ''}</div>`; }).join('')}</div>`).join('')}
      ${arr(d.teacher_key).length ? `<div class="key"><h3>Teacher key</h3>${arr(d.teacher_key).map(k => `<p><b>${esc(k.task)}.</b> ${esc(k.answer)}</p>`).join('')}</div>` : ''}
    </div>
    <form class="panel" id="pRev" style="margin-top:14px"><label>Ask for changes<textarea id="pRevTxt" placeholder="e.g. Add a table for students to compare two suppliers. Make section 2 shorter."></textarea></label><button class="pri fit" type="submit" style="justify-self:start">Revise worksheet</button></form>`;
    $('pRev').onsubmit = e => { e.preventDefault(); const t = str($('pRevTxt').value); if (t) runWorksheet({ name: d.source }, 'w', t); };
  }
  if (busy) out.prepend(busy);
}
async function pClick(e) {
  const b = e.target.closest('[data-p]'); if (!b) return;
  const d = S.pDoc;
  if (b.dataset.p === 'close') { S.pDoc = null; S.pSavedId = null; store.set('pdoc', null); renderPDoc(); }
  else if (b.dataset.p === 'idea') { const it = { ...d.ideas[+b.dataset.i] }; delete it._saved; pMode('w'); runWorksheet({ name: 'Project idea: ' + it.title, text: JSON.stringify(it, null, 1), group: 'idea' }, 'w'); }
  else if (b.dataset.p === 'lib') pSub('lib');
  else if (b.dataset.p === 'saveidea' || b.dataset.p === 'saveall') {
    const idx = b.dataset.p === 'saveidea' ? [+b.dataset.i] : d.ideas.map((_, i) => i).filter(i => !d.ideas[i]._saved);
    b.disabled = true;
    try {
      for (const i of idx) { const it = { ...d.ideas[i] }; delete it._saved; await saveLib({ kind: 'idea', title: it.title || 'Project idea', source: d.source, group: d.group, ideas: [it] }); d.ideas[i]._saved = true; }
      store.set('pdoc', d); toast(idx.length > 1 ? `Saved ${idx.length} ideas to the Library.` : 'Saved to the Library.');
    } catch (err) { toast('Couldn’t save: ' + (err.code || 'error')); }
    renderPDoc();
  }
  else if (b.dataset.p === 'word') { b.disabled = true; try { await download(`${d.title.replace(/[\\/:*?"<>|]+/g, '')}.docx`, await wsDocx(d)); } catch (err) { toast('Couldn’t make the Word file: ' + (err.message || err)); } b.disabled = false; }
  else if (b.dataset.p === 'save') {
    try {
      S.pSavedId = await saveLib(d, S.pSavedId);
      toast('Saved to the Library. Your colleagues can open it too.'); renderPDoc();
    } catch (err) { toast('Couldn’t save: ' + (err.code || 'error')); }
  }
}
/* ---------- PROJECTS LIBRARY ---------- */
const LGROUPS = { canvas: 'Business Canvas Project', advisor: 'Financial Advisor Project', upload: 'Your uploaded projects', idea: 'Built from project ideas' };
function groupOf(w) { if (w.group && LGROUPS[w.group]) return w.group; const s = w.source || ''; return /Business Canvas/.test(s) ? 'canvas' : /Financial Advisor/.test(s) ? 'advisor' : /^Project idea/.test(s) ? 'idea' : 'upload'; }
const kindOf = w => w.kind === 'worksheet' ? 'worksheet' : 'idea';
async function saveLib(d, existingId) {
  const los = [...new Set(arr(d.kind === 'worksheet' ? d.los : arr(d.ideas).flatMap(i => arr(i.los))).map(codeOf).filter(c => S.lo[c]))];
  const body = { title: d.title || 'Untitled', kind: kindOf(d), group: groupOf(d), source: d.source || '', los, units: [...new Set(los.map(c => c[0]))], docJson: JSON.stringify(d), updated: Date.now() };
  if (existingId && S.ws[existingId]) { await S.db.doc('worksheets/' + existingId).update(body); return existingId; }
  const ref = S.db.collection('worksheets').doc(); await ref.set({ ...body, pinned: false, by: S.me || '', at: Date.now() }); return ref.id;
}
function pSub(v) {
  S.pSub = v; store.set('psub', v);
  $('pTabC').setAttribute('aria-pressed', v !== 'lib'); $('pTabL').setAttribute('aria-pressed', v === 'lib');
  $('pCreate').classList.toggle('hide', v === 'lib'); $('pLib').classList.toggle('hide', v !== 'lib');
  if (v === 'lib') renderLib(); else renderPDoc();
}
function libItems() {
  return Object.entries(S.ws).map(([id, w]) => {
    let los = arr(w.los);
    if (!los.length) { try { const d = JSON.parse(w.docJson); los = [...new Set(arr(d.kind === 'worksheet' ? d.los : arr(d.ideas).flatMap(i => arr(i.los))).map(codeOf).filter(c => S.lo[c]))]; } catch {} }
    let count = 1; if (kindOf(w) === 'idea') { try { count = arr(JSON.parse(w.docJson).ideas).length || 1; } catch {} }
    return { id, ...w, kind: kindOf(w), group: groupOf(w), los, units: [...new Set(los.map(c => c[0]))], count };
  });
}
function renderLib() {
  const items = libItems();
  $('pTabL').textContent = `Library (${items.length})`;
  if (S.pSub !== 'lib') return;
  if (S.lRename && document.activeElement && document.activeElement.id === 'lRename') return;
  const term = str($('lSearch').value).toLowerCase(), type = $('lType').value, unit = $('lUnit').value, pinned = $('lPinned').checked, by = $('lGroup').value;
  const shown = items.filter(w => (!type || w.kind === type) && (!unit || w.units.includes(unit)) && (!pinned || w.pinned)
    && (!term || [w.title, w.source, ...w.los].join(' ').toLowerCase().includes(term)))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updated || 0) - (a.updated || 0));
  const keyFns = {
    source: w => [w.group, LGROUPS[w.group]],
    unit: w => w.units.length ? [w.units[0], unitLabel(S.fw.units.find(u => u.id === w.units[0]))] : ['z', 'No unit tagged'],
    type: w => w.kind === 'worksheet' ? ['a', 'Worksheets'] : ['b', 'Project ideas'],
    none: () => ['', '']
  };
  const groups = new Map();
  for (const w of shown) { const [k, label] = keyFns[by](w); if (!groups.has(k)) groups.set(k, { label, items: [] }); groups.get(k).items.push(w); }
  const order = by === 'source' ? Object.keys(LGROUPS) : [...groups.keys()].sort();
  const card = w => `<div class="lcard ${w.pinned ? 'pin' : ''}">
      <span class="badge ${w.kind === 'worksheet' ? 'ws' : 'idea'}">${w.kind === 'worksheet' ? 'Worksheet' : w.count > 1 ? w.count + ' project ideas' : 'Project idea'}${w.pinned ? ' · Pinned' : ''}</span>
      ${S.lRename === w.id ? `<form class="row" data-l="rensave" data-id="${esc(w.id)}"><input id="lRename" value="${esc(w.title)}" aria-label="New title"><button class="pri fit" type="submit">Save</button><button class="fit" type="button" data-l="rencancel">Cancel</button></form>` : `<h3>${esc(w.title)}</h3>`}
      <div class="small muted">${by !== 'source' ? esc(LGROUPS[w.group]) + ' · ' : ''}${esc(nameOf(w.by))} · ${esc(fmtDate(w.updated))}</div>
      ${w.los.length ? `<div class="chips">${w.los.slice(0, 6).map(c => `<span class="chip" title="${esc(S.lo[c] ? S.lo[c].text : '')}">${esc(c)}</span>`).join('')}${w.los.length > 6 ? `<span class="chip grey">+${w.los.length - 6}</span>` : ''}</div>` : ''}
      <div class="acts"><button type="button" class="pri" data-l="open" data-id="${esc(w.id)}">Open</button><button type="button" class="link" data-l="pin" data-id="${esc(w.id)}">${w.pinned ? 'Unpin' : 'Pin'}</button><button type="button" class="link" data-l="ren" data-id="${esc(w.id)}">Rename</button><button type="button" class="link danger" data-l="del" data-id="${esc(w.id)}">Delete</button></div>
    </div>`;
  $('lOut').innerHTML = !items.length ? '<div class="empty" style="margin-top:18px"><h3>The Library is empty</h3><p>Make a worksheet or brainstorm ideas on <b>Create</b>, then save it. Everything saved is shared with your colleagues.</p></div>'
    : !shown.length ? '<div class="empty" style="margin-top:18px"><h3>Nothing matches</h3><p>Try clearing a filter.</p></div>'
    : order.filter(k => groups.has(k)).map(k => { const g = groups.get(k); return `<div class="lgroup">${g.label ? `<h3>${esc(g.label)} <small>${g.items.length}</small></h3>` : ''}<div class="lgrid">${g.items.map(card).join('')}</div></div>`; }).join('');
  loadNames(items.map(w => w.by));
}
async function libClick(e) {
  const b = e.target.closest('[data-l]'); if (!b || b.tagName === 'FORM') return;
  const id = b.dataset.id, w = S.ws[id];
  if (b.dataset.l === 'open') {
    try { S.pDoc = JSON.parse(w.docJson); if (S.pDoc.kind !== 'worksheet') S.pDoc.ideas = arr(S.pDoc.ideas).map(it => ({ ...it, _saved: true })); S.pSavedId = id; store.set('pdoc', S.pDoc); pSub('create'); $('pCreate').scrollIntoView({ behavior: 'smooth' }); }
    catch { toast('That item couldn’t be opened.'); }
  }
  else if (b.dataset.l === 'pin') await S.db.doc('worksheets/' + id).update({ pinned: !w.pinned }).catch(() => toast('Couldn’t pin.'));
  else if (b.dataset.l === 'ren') { S.lRename = id; renderLib(); const r = $('lRename'); if (r) { r.focus(); r.select(); } }
  else if (b.dataset.l === 'rencancel') { S.lRename = null; renderLib(); }
  else if (b.dataset.l === 'del') {
    if (b.dataset.sure) { await S.db.doc('worksheets/' + id).delete().catch(() => toast('Couldn’t delete.')); if (S.pSavedId === id) S.pSavedId = null; }
    else { b.dataset.sure = '1'; b.textContent = 'Select again to delete'; }
  }
}
async function libRename(e) {
  const f = e.target.closest('[data-l=rensave]'); if (!f) return; e.preventDefault();
  const t = str($('lRename').value), id = f.dataset.id; S.lRename = null;
  if (t) {
    try { const d = JSON.parse(S.ws[id].docJson); d.title = t; if (arr(d.ideas).length === 1) d.ideas[0].title = t; await S.db.doc('worksheets/' + id).update({ title: t, docJson: JSON.stringify(d), updated: Date.now() }); if (S.pSavedId === id && S.pDoc) S.pDoc.title = t; }
    catch { toast('Couldn’t rename.'); }
  }
  renderLib();
}
async function wsDocx(d) {
  const K = await docxKit(); const { P, table } = K; const out = [];
  out.push(P(d.title, { bold: true, size: 32, center: true, after: 60 }));
  if (d.subtitle) out.push(P(d.subtitle, { italic: true, center: true, after: 160 }));
  out.push(P('Name: ______________________________     Date: ____________     Block: ______', { after: 200 }));
  if (d.purpose) out.push(P(d.purpose, { after: 120 }));
  if (arr(d.los).length) out.push(P('Learning objectives: ' + arr(d.los).map(c => { const l = S.lo[codeOf(c)]; return l ? `${l.code} ${l.text}` : c; }).join('  '), { size: 20, italic: true, after: 200 }));
  let n = 0;
  for (const s of arr(d.sections)) {
    out.push(P(s.heading, { bold: true, size: 26, before: 240, keep: true }));
    if (s.intro) out.push(P(s.intro, { italic: true, keep: true }));
    for (const t of arr(s.tasks)) {
      n++; const r = t.response || {};
      out.push(P(`${n}.\t${t.prompt}`, { indent: 440, hang: 440, before: 120, keep: r.type !== 'none' || !!t.chart }));
      if (t.chart) { const im = await K.chart(t.chart, 440); if (im) out.push(im); }
      if (r.type === 'lines') for (let i = 0; i < Math.min(+r.lines || 3, 12); i++) out.push(P('', { line: true, before: 280, after: 0 }));
      if (r.type === 'table') { const tb = normTable({ columns: r.columns, rows: r.rows }); if (tb) { out.push(table(tb.columns, tb.rows, 480)); out.push(P('', { after: 60 })); } }
    }
  }
  if (arr(d.teacher_key).length) {
    out.push(P(`${d.title}: Teacher key`, { bold: true, size: 30, center: true, pageBreak: true, after: 200 }));
    for (const k of d.teacher_key) out.push(P(`${k.task}. ${k.answer}`, { indent: 440, hang: 440, after: 100 }));
  }
  return K.blob(K.doc(out));
}

/* ---------- FREE RESPONSE ---------- */
const FRQ_TYPES = {
  q2: { name: 'Personal Finance', num: 2, sample: 'frq_q2', time: 'about 12–13 minutes', los: '3.1.A, 3.1.B, 3.1.C, 3.7.C, 4.1.D',
    desc: `Question 2: Personal Finance (3 points; about 12–13 minutes). A scenario describes a fictional individual's or household's financial situation, including quantitative data (for example assets and liabilities, income, expenses, debts, or savings, shown in a table or chart) and their goals. It assesses students' ability to interpret the data and explain how the individual or household could achieve their financial goals. Skill categories 1 and 3. Typical parts: (A) identify something from the data, often requiring a calculation such as a difference, total, or net worth; (B) describe a financial challenge or opportunity shown in the scenario; (C) explain how a specific action could help achieve one of their goals. A lead-in casts the student as a financial advisor.` },
  q3: { name: 'Business Concept Application', num: 3, sample: 'frq_q3', time: 'about 12–13 minutes', los: '1.2.B, 1.7.D, 2.3.B, 2.3.D, 2.4.A, 2.5.A',
    desc: `Question 3: Business Concept Application (3 points; about 12–13 minutes). A scenario describes a fictional business that is gathering evidence to inform strategic planning, usually with one or two figures (charts or tables). It assesses students' ability to interpret business data and explain how the business could achieve its goals. Skill category 1. Typical parts: (A) describe a concept, method, or factor shown in the scenario; (B) describe a finding revealed by the data; (C) explain how the business could use a finding to achieve a business goal.` },
  q4: { name: 'Business Decision', num: 4, sample: 'frq_q4', time: 'about 40 minutes, including a 15-minute reading period', los: '4.3.B, 4.4.C, 4.4.D (skills-focused: other LOs match the scenario content)',
    desc: `Question 4: Business Decision (8 points; about 40 minutes including a 15-minute reading period). A scenario describes a fictional business facing an opportunity or problem. The business must choose between two alternative courses of action, which the scenario defines in terms of their financial and nonfinancial implications. The question assesses students' ability to establish decision-making criteria, use them to compare the two courses of action, and make and support a recommendation using reasoning and evidence from the scenario. Skill category 3. It is skills-focused: its LOs and EKs are whatever content the scenario presents.
Structure (follow it exactly, with the business's name filled in):
(A) intro: "[Business] is a [description] that has a decision to make. Like all businesses, [Business] is affected by internal, market, and external factors that have an impact on its ability to achieve its goals."
  A(i) Describe an internal, a market, or an external factor indicated in the scenario that affects [Business]. (1 point)
  A(ii) Explain how the factor you selected in part A (i) creates an opportunity or a problem for [Business]. (1 point)
(B) intro: "There are several financial and nonfinancial criteria that can be used to compare the [Option 1] and [Option 2]."
  B(i) Using [one specific financial criterion from the figures, e.g. projected annual return on investment] as a criterion, describe a difference or similarity between the two courses of action. Include specific evidence related to each course of action in your response. (1 point)
  B(ii) Using one additional financial criterion relevant to the decision, describe a difference or similarity between the two courses of action. Include specific evidence related to each course of action in your response. (1 point)
  B(iii) Using one nonfinancial criterion relevant to the decision, describe a difference or similarity between the two courses of action. Include specific evidence related to each course of action in your response. (1 point)
(C) Recommend a course of action for [Business]. In your response you should do the following: • Recommend one of the two courses of action in the scenario. • Explain why you recommend that course of action. • Support your recommendation using any three specific criteria, which may include the specific financial and nonfinancial criteria from part B or other specific financial and nonfinancial criteria. Include evidence from the scenario related to each criterion you use.
  Part C is ONE response scored with two rows: "Recommendation" (1 point: recommends one of the two courses of action and explains why) and "Evidence" (2 points: 2 = three specific criteria with evidence from the scenario for each; 1 = two criteria with evidence; 0 = one or none).
The scenario is 700–1,000 words in paragraphs under headings, each heading on its own line starting with "# ": "# Background" (history, the opportunity or problem, internal/market/external factors), one heading per course of action (e.g. "# Whittsville Proposal—New Facility in Whittsville"), and "# Financial Analysis" (refers to Figures 1 and 2; one-time costs, available cash, how the rest would be financed). Both options must be defensible: each should win on some criteria. Include nonfinancial trade-offs (employees, community, risk, timeline, supply chain, brand, ethics).
Figures 1 and 2 are tables, one financial summary per course of action, with the same rows in both (e.g. one-time costs, projected annual revenue, cost of goods sold, gross profit, operating expenses, net profit before interest and taxes, ROI). Lead-in: "You have been retained as a consultant to help the business described in the scenario decide between two alternative courses of action."` }
};
const VERB_LINES = { identify: 4, calculate: 5, describe: 6, compare: 8, explain: 8, recommend: 18, pitch: 8 };
function linesFor(prompt, verb, type) {
  const v = (str(verb) || str(prompt).replace(/^using[^,]*,\s*/i, '').split(/\s+/)[0] || '').toLowerCase().replace(/[^a-z]/g, '');
  return type === 'q4' && v === 'describe' ? 7 : (VERB_LINES[v] || 6);
}
const LABEL_RE = /^\(?([A-H])\)?\s*(?:\(?\s*(i{1,3}|iv|v)\s*\)?)?\.?$/i;
function normLabel(l, i) { const m = str(l).match(LABEL_RE); return m ? m[1].toUpperCase() + (m[2] ? `(${m[2].toLowerCase()})` : '') : LET[i]; }
const letterOf = p => p.label[0];
const subOf = p => (p.label.match(/\((\w+)\)/) || [])[1] || '';
const partName = p => subOf(p) ? `Part ${letterOf(p)} (${subOf(p)})` : `Part ${letterOf(p)}`;
const partPts = p => p.rows && p.rows.length ? p.rows.reduce((a, r) => a + r.points, 0) : (p.points || 1);
const frqPoints = f => f.parts.reduce((a, p) => a + partPts(p), 0);
const partsList = f => { const ls = [...new Set(f.parts.map(letterOf))]; return ls.length > 2 ? ls.slice(0, -1).join(', ') + ', and ' + ls[ls.length - 1] : ls.join(' and '); };
const ptsTxt = n => `${n} point${n > 1 ? 's' : ''}`;
function normGuide(g) { return { examples: arr(g.examples).map(str).filter(Boolean), nonexamples: arr(g.nonexamples).map(str).filter(Boolean), notes: str(g.notes) }; }
function normFrq(f, fallbackTopic, type) {
  if (!f) return null;
  const ty = FRQ_TYPES[f.type] ? f.type : (type || 'q3');
  const parts = arr(f.parts).map((p, i) => {
    if (!p || !str(p.prompt)) return null;
    let rows = arr(p.rows).filter(r => r && (str(r.name) || arr(r.examples).length)).map(r => ({ name: str(r.name) || 'Point', points: Math.max(1, Math.min(4, parseInt(r.points) || 1)), ...normGuide(r) }));
    const base = normGuide(p);
    if (rows.length === 1) { Object.assign(base, { examples: rows[0].examples, nonexamples: rows[0].nonexamples, notes: rows[0].notes }); p.points = rows[0].points; rows = []; }
    return {
      label: normLabel(p.label, i), intro: str(p.intro), prompt: str(p.prompt).replace(/^\(?[A-H]\)\s*/, '').replace(/^\(?(i{1,3}|iv|v)[.)]\s*/i, ''), verb: str(p.verb),
      points: Math.max(1, Math.min(4, parseInt(p.points) || 1)), rows: rows.length ? rows : null,
      lines: Math.max(1, Math.min(30, parseInt(p.lines) || linesFor(p.prompt, p.verb, ty))),
      ...base, calc: p.calc && p.calc.expression ? { expression: String(p.calc.expression) } : null
    };
  }).filter(Boolean);
  if (!parts.length) return null;
  const lo = [...new Set(arr(f.lo).map(codeOf).filter(c => S.lo[c]))];
  const ek = [...new Set(arr(f.ek).map(codeOf).filter(c => S.ek[c]))];
  for (const e of ek) if (!lo.includes(S.ek[e].lo)) lo.push(S.ek[e].lo);
  const topic = (lo[0] && S.lo[lo[0]].topic) || fallbackTopic || '';
  const tables = (Array.isArray(f.tables) ? f.tables : [f.table]).map(normTable).filter(Boolean).slice(0, 2);
  return {
    key: uid(), type: ty, title: str(f.title), text: str(f.text), tables,
    charts: arr(f.charts).map(BBCharts.norm).filter(Boolean).slice(0, 3), leadin: str(f.leadin), parts, lo, ek,
    skills: [...new Set(arr(f.skills).map(s => (str(s).match(/[1-5]\.[A-D]/) || [''])[0]).filter(Boolean))],
    topic, unit: topic ? topic.split('.')[0] : '', sel: true
  };
}
function partCheck(p) {
  if (!p.calc) return null;
  let v; try { v = Math.abs(evalExpr(p.calc.expression)); } catch { return { s: 'warn', t: 'Couldn’t read the calculation' }; }
  const ex = [...p.examples, ...(p.rows || []).flatMap(r => r.examples)];
  const ok = ex.some(x => nums(x).some(n => near(v, n) || near(v * 100, n)));
  return ok ? { s: 'ok', t: `Math checked: ${fmtN(v)}` } : { s: 'bad', t: `Math gives ${fmtN(v)}, which isn’t in the scoring examples` };
}
function frqFromDb(id, d) {
  let tables = [], charts = [];
  try { const t = d.tableJson ? JSON.parse(d.tableJson) : null; tables = Array.isArray(t) ? t : t ? [t] : []; } catch {}
  try { charts = d.chartsJson ? JSON.parse(d.chartsJson) : []; } catch {}
  let parts = arr(d.parts);
  if (d.partsJson) try { parts = JSON.parse(d.partsJson); } catch {}
  return { ...d, id, key: id, tables, charts, parts: parts.map(p => ({ ...p, intro: p.intro || '', rows: p.rows || null, examples: arr(p.examples), nonexamples: arr(p.nonexamples) })), lo: arr(d.lo), ek: arr(d.ek), skills: arr(d.skills) };
}
function frqToDb(f) {
  const parts = f.parts.map(p => ({ label: p.label, intro: p.intro || '', prompt: p.prompt, verb: p.verb || '', points: p.points || 1, lines: p.lines || 6, examples: p.examples || [], nonexamples: p.nonexamples || [], notes: p.notes || '', calc: p.calc || null, rows: p.rows || null }));
  // Rows are arrays inside an array, which the database can't hold, so parts are stored as text.
  return { type: f.type, title: f.title || '', text: f.text || '', tableJson: (f.tables || []).length ? JSON.stringify(f.tables) : '', chartsJson: (f.charts || []).length ? JSON.stringify(f.charts) : '', leadin: f.leadin || '',
    parts: [], partsJson: JSON.stringify(parts), lo: f.lo || [], ek: f.ek || [], skills: f.skills || [], topic: f.topic || '', unit: f.unit || '' };
}
const plainFrq = f => ({ type: f.type, title: f.title, text: f.text, tables: f.tables, charts: f.charts, leadin: f.leadin, parts: f.parts.map(p => ({ label: p.label, intro: p.intro || undefined, verb: p.verb, prompt: p.prompt, points: p.points, examples: p.examples, nonexamples: p.nonexamples, notes: p.notes, calc: p.calc, rows: p.rows || undefined })), lo: f.lo, ek: f.ek, skills: f.skills });
const frqTopics = f => [...new Set([f.topic, ...(f.lo || []).map(l => S.lo[l] && S.lo[l].topic)].filter(Boolean))];
const scenTextHTML = t => esc(t).replace(/^# (.+)\n?/gm, '<b class="sh">$1</b>');
const frqFigsHTML = f => (f.tables || []).map(tableHTML).join('') + (f.charts || []).map(chartHTML).join('');

function frqChips(f, ctx) {
  const c = [];
  for (const l of f.lo || []) c.push(`<span class="chip" title="${esc(S.lo[l] ? S.lo[l].text : '')}">${esc(l)}</span>`);
  for (const e of f.ek || []) c.push(`<span class="chip grey" title="${esc(S.ek[e] ? S.ek[e].text : '')}">${esc(e)}</span>`);
  for (const s of f.skills || []) c.push(`<span class="chip grey">Skill ${esc(s)}</span>`);
  if (ctx === 'bank') {
    const used = S.frqUsedBy[f.id] || [];
    if (used.length) c.push(`<span class="chip ok">On ${used.map(a => esc(a.title)).join(', ')}</span>`);
    c.push(`<span class="chip grey">${esc(nameOf(f.by))}, ${esc(fmtDate(f.at))}</span>`);
  }
  return `<div class="chips" style="padding:0">${c.join('')}</div>`;
}
function guideHTML(g) {
  return `${g.examples.length ? `<div class="small muted">Examples that earn ${g.points > 1 ? `${g.points} points` : 'this point'} include the following:</div><ul class="ok">${g.examples.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${g.nonexamples.length ? `<div class="small muted">Examples that do not earn ${g.points > 1 ? 'full credit' : 'this point'}:</div><ul class="no">${g.nonexamples.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${g.notes ? `<div class="small"><b>Scoring notes:</b> ${esc(g.notes)}</div>` : ''}`;
}
function partsHTML(f) {
  let last = '';
  return f.parts.map(p => {
    const m = partCheck(p), L = letterOf(p), sub = subOf(p);
    const head = sub && L !== last ? `<div class="qhead"><span class="qnum">(${L})</span><div class="stem">${esc(p.intro || '')}</div></div>` : '';
    last = L;
    return `${head}<div class="fpart${sub ? ' sub' : ''}"><div class="qhead"><span class="qnum">${sub ? sub + '.' : `(${L})`}</span><div class="stem">${esc(p.prompt)}</div></div><div class="chips"><span class="chip grey">${ptsTxt(partPts(p))} · ${p.lines} answer lines</span>${m ? `<span class="chip ${m.s}">${esc(m.t)}</span>` : ''}</div></div>`;
  }).join('');
}
function frqHTML(f, ctx, num, pos) {
  const k = f.key, T = FRQ_TYPES[f.type] || FRQ_TYPES.q3;
  if (S.editing === 'f:' + k) return `<article class="group">${frqEditorHTML(f, k)}</article>`;
  const sel = ctx === 'bank' ? S.fsel.has(f.id) : !!f.sel;
  const pts = frqPoints(f);
  return `<article class="group"><div class="scen">
    <div class="qhead">${ctx !== 'asm' ? `<input type="checkbox" data-act="fsel" data-k="${esc(k)}" ${sel ? 'checked' : ''} aria-label="Select this free-response question">` : ''}<h3 style="flex:1">Question ${num || T.num}: ${esc(T.name)} <span class="muted small" style="font-family:var(--sans);font-weight:400">${ptsTxt(pts)}${f.title ? ' · ' + esc(f.title) : ''}</span></h3>
    ${ctx === 'asm' ? `<button type="button" class="link fit" data-fmv="${esc(f.id)}:-1" ${pos && pos.first ? 'disabled' : ''}>Move up</button><button type="button" class="link fit" data-fmv="${esc(f.id)}:1" ${pos && pos.last ? 'disabled' : ''}>Move down</button><button type="button" class="link danger fit" data-frm="${esc(f.id)}">Remove</button>` : ''}</div>
    ${f.leadin && f.type === 'q4' ? `<div class="stem"><i>${esc(f.leadin)}</i></div>` : ''}
    ${f.text ? `<div class="txt">${scenTextHTML(f.text)}</div>` : ''}${frqFigsHTML(f)}</div>
    <div class="q">${f.leadin && f.type !== 'q4' ? `<div class="stem">${esc(f.leadin)}</div>` : ''}
      <div><b>Respond to parts ${esc(partsList(f))}.</b></div>
      ${partsHTML(f)}
      <details class="guide"><summary>Scoring guidelines</summary>${f.parts.map(p => `<div class="gpart"><div><b>${esc(partName(p))}:</b> ${esc(p.prompt)} <span class="muted small">${ptsTxt(partPts(p))}</span></div>
        ${p.rows ? p.rows.map(r => `<div style="padding-left:12px;display:grid;gap:4px"><div><b>${esc(r.name)}</b> <span class="muted small">${ptsTxt(r.points)}</span></div>${guideHTML(r)}</div>`).join('') : guideHTML({ ...p, points: 1 })}</div>`).join('')}</details>
      ${frqChips(f, ctx)}
      ${ctx !== 'asm' ? `<div class="acts" style="padding:0"><button type="button" class="link" data-act="fedit" data-k="${esc(k)}">Edit</button>${ctx === 'draft' ? `<button type="button" class="link" data-act="frev" data-k="${esc(k)}">Ask Claude to revise</button>` : ''}<button type="button" class="link danger" data-act="fdel" data-k="${esc(k)}">${ctx === 'bank' ? 'Delete' : 'Discard'}</button></div>` : ''}
      ${S.revising === 'f:' + k ? `<form class="edit" data-act="frevform" data-k="${esc(k)}"><label>What should change?<textarea id="r_txt" placeholder="e.g. Make part (A) require a calculation. Make the second option more profitable. Add more examples for part (C)."></textarea></label><div class="row"><button class="pri fit" type="submit">Revise</button><button class="fit" type="button" data-act="fcancel">Cancel</button></div></form>` : ''}
    </div></article>`;
}
const linesOf = a => (a || []).join('\n');
function guideFields(id, g) {
  return `<label>Examples that earn credit <span class="muted">(one per line)</span><textarea id="${id}_ex">${esc(linesOf(g.examples))}</textarea></label>
      <label>Examples that don’t <span class="muted">(one per line)</span><textarea id="${id}_nx">${esc(linesOf(g.nonexamples))}</textarea></label>
      <label>Scoring notes<textarea id="${id}_nt" style="min-height:60px">${esc(g.notes)}</textarea></label>`;
}
function tableFields(t, i) {
  const tsv = t ? [t.columns.join(' | '), ...t.rows.map(r => r.join(' | '))].join('\n') : '';
  return `<details class="cbox" ${t ? 'open' : ''}><summary>${t ? 'Second table: ' + esc(t.title || '') : 'Add a second table'}</summary>
    <label>Table title<input id="s_ttitle${i}" value="${esc(t ? t.title : '')}"></label>
    <label>Table <span class="muted">(first line = column headings; separate cells with | )</span><textarea id="s_table${i}">${esc(tsv)}</textarea></label></details>`;
}
function frqEditorHTML(f, k) {
  return `<div class="edit" data-k="${esc(k)}">${scenFieldsHTML({ ...f, table: f.tables[0] })}${tableFields(f.tables[1], 2)}
    <p class="small muted" style="margin:0">In the scenario, a line starting with “# ” is printed as a heading.</p>
    <label>Lead-in <span class="muted">(e.g. "Audrey has come to you, a financial advisor, for guidance.")</span><textarea id="f_lead" style="min-height:60px">${esc(f.leadin)}</textarea></label>
    ${f.parts.map((p, i) => `<details class="cbox" open><summary>${esc(partName(p))}</summary>
      <div class="row"><label>Label <span class="muted">(A, or A(i) for a sub-part)</span><input id="f_lb${i}" value="${esc(p.label)}"></label><label>Answer lines<input id="f_ln${i}" type="number" min="1" max="30" value="${p.lines}"></label>${p.rows ? '' : `<label>Points<input id="f_pts${i}" type="number" min="1" max="4" value="${p.points}"></label>`}</div>
      ${subOf(p) ? `<label>Introduction for part ${letterOf(p)} <span class="muted">(printed once, before its first sub-part)</span><textarea id="f_in${i}" style="min-height:50px">${esc(p.intro || '')}</textarea></label>` : ''}
      <label>Prompt<textarea id="f_p${i}" style="min-height:60px">${esc(p.prompt)}</textarea></label>
      <label>Calculation check<input id="f_calc${i}" value="${esc(p.calc ? p.calc.expression : '')}" placeholder="optional, e.g. 87500-39300"></label>
      ${p.rows ? p.rows.map((r, j) => `<div class="cbox" style="display:grid;gap:8px"><div class="row"><label>Scoring row<input id="f_r${i}_${j}_nm" value="${esc(r.name)}"></label><label>Points<input id="f_r${i}_${j}_pts" type="number" min="1" max="4" value="${r.points}"></label></div>${guideFields(`f_r${i}_${j}`, r)}</div>`).join('') : guideFields('f_g' + i, p)}
      <p class="small muted" style="margin:0">Clear the prompt to remove this part.</p></details>`).join('')}
    <div class="row"><label>Learning objectives<input id="e_lo" value="${esc((f.lo || []).join(', '))}"></label><label>Essential knowledge<input id="e_ek" value="${esc((f.ek || []).join(', '))}"></label><label>Skills<input id="f_sk" value="${esc((f.skills || []).join(', '))}"></label></div>
    <div class="row"><button type="button" class="pri fit" data-act="fsave" data-k="${esc(k)}">Save changes</button><button type="button" class="fit" data-act="fcancel">Cancel</button></div>
  </div>`;
}
function readFrqEditor(f) {
  const sc = readSetEditor();
  const lines = v => v.split('\n').map(x => x.trim()).filter(Boolean);
  const guide = id => ({ examples: lines($(id + '_ex').value), nonexamples: lines($(id + '_nx').value), notes: str($(id + '_nt').value) });
  const t2 = $('s_table2').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => l.split('|').map(c => c.trim()));
  const table2 = t2.length > 1 ? { title: str($('s_ttitle2').value), columns: t2[0], rows: t2.slice(1) } : null;
  const parts = f.parts.map((p, i) => ({ ...p, label: normLabel($('f_lb' + i).value, i), intro: $('f_in' + i) ? str($('f_in' + i).value) : p.intro, prompt: str($('f_p' + i).value),
    points: p.rows ? p.points : Math.max(1, Math.min(4, +$('f_pts' + i).value || 1)), lines: Math.max(1, Math.min(30, +$('f_ln' + i).value || 6)),
    calc: str($('f_calc' + i).value) ? { expression: str($('f_calc' + i).value) } : null,
    ...(p.rows ? { rows: p.rows.map((r, j) => ({ name: str($(`f_r${i}_${j}_nm`).value) || r.name, points: Math.max(1, Math.min(4, +$(`f_r${i}_${j}_pts`).value || 1)), ...guide(`f_r${i}_${j}`) })) } : guide('f_g' + i)) }))
    .filter(p => p.prompt);
  const codes = v => v.split(/[,\s]+/).map(codeOf).filter(Boolean);
  const lo = codes($('e_lo').value).filter(c => S.lo[c]), ek = codes($('e_ek').value).filter(c => S.ek[c]);
  const topic = (lo[0] && S.lo[lo[0]].topic) || f.topic;
  return { ...f, title: sc.title, text: sc.text, tables: [sc.table, table2].filter(Boolean), charts: sc.charts, leadin: str($('f_lead').value), parts: parts.length ? parts : f.parts, lo, ek,
    skills: ($('f_sk').value.match(/[1-5]\.[A-D]/g) || []), topic, unit: topic ? topic.split('.')[0] : f.unit };
}

const GUIDE_EX = `"examples":["..."],"nonexamples":["... — why it does not earn the point"],"notes":"..."`;
function frqShape(type) {
  const part = type === 'q4'
    ? `{"label":"A(i)","intro":"[Business] is a ... that has a decision to make. Like all businesses, ...","verb":"Describe","prompt":"Describe an internal, a market, or an external factor ...","points":1,${GUIDE_EX},"calc":null},{"label":"A(ii)","intro":"","verb":"Explain",...},{"label":"B(i)","intro":"There are several financial and nonfinancial criteria ...",...},{"label":"B(ii)",...},{"label":"B(iii)",...},{"label":"C","verb":"Recommend","prompt":"Recommend a course of action for [Business].\\nIn your response you should do the following:\\n• Recommend ...\\n• Explain ...\\n• Support ...","rows":[{"name":"Recommendation","points":1,${GUIDE_EX}},{"name":"Evidence","points":2,${GUIDE_EX}}],"calc":null}`
    : `{"label":"A","verb":"Identify","prompt":"Using data from the scenario, identify ...","points":1,${GUIDE_EX},"calc":{"expression":"87500-39300"} or null}`;
  return `{"frqs":[{"type":"${type}","title":"short title","text":"scenario${type === 'q4' ? ' with \\"# Heading\\" lines' : ''}","tables":[{"title":"${type === 'q4' ? 'FIGURE 1. ...' : '...'}","columns":["..."],"rows":[["..."]]}] or [],"charts":[CHART] or [],"leadin":"${type === 'q4' ? 'You have been retained as a consultant to help the business described in the scenario decide between two alternative courses of action.' : 'Audrey has come to you, a financial advisor, for guidance regarding her financial situation.'}","parts":[${part}],"lo":["..."],"ek":[],"skills":["..."]}]}`.replace('[CHART]', CHART_EX);
}
function frqRules(type) {
  return `RULES
- ${type === 'q4' ? 'Follow the Question 4 structure above exactly: parts A(i), A(ii), B(i), B(ii), B(iii), and C, 8 points in all. Put each letter’s introduction in "intro" on its first sub-part. Part C has "rows" instead of its own examples.' : 'Each FRQ has exactly three parts, "label" A, B, and C, each worth 1 point, using the CED task verbs. Parts build from (A) to (C).'} Every part must be answerable from the scenario plus course content.
- Scoring guidelines follow the official sample: for each part (or each row of part C), "examples" are 3–5 different responses that earn the credit, written the way real students would (some brief, some fuller); "nonexamples" are 2–3 plausible responses that do NOT earn it, each ending with " — " and the reason; "notes" says what a response must include (for example, that it must use evidence from the scenario${type === 'q4' ? ' for each course of action' : ''}).
- If a part needs arithmetic, set its "calc" to {"expression": "..."} using only numbers, + - * / ^ and parentheses, evaluating to the correct number, and include that number in at least one example. Otherwise "calc": null. Check every number twice${type === 'q4' ? ', and make sure the figures’ totals, profits, and ROIs are consistent' : ''}.
- Use fictional people and businesses, realistic U.S. numbers, and the CED's vocabulary. Tag "lo" with the CED learning objective codes the FRQ actually assesses (usually 2–6, from the list given; it may span units), "ek" only with essential knowledge codes listed in full above (otherwise []), and "skills" with skill codes.
- "tables": 0–2 tables, each {"title","columns","rows"} with all cells as strings; for money use "$1,250". "charts": follow the chart format; use [] when no chart is needed.`;
}
function frqScope() {
  const units = [...$('wFUnits').querySelectorAll('input:checked')].map(i => i.value);
  return { units, focus: $('wFTopic').value };
}
function scopeText(units, focus) {
  const us = S.fw.units.filter(u => units.includes(u.id));
  const lo = us.map(u => `${unitLabel(u)}\n` + u.topics.map(t => `  Topic ${t.id} ${t.name}: ` + t.los.map(l => `${l.code} ${l.text}`).join(' | ')).join('\n')).join('\n');
  const ft = S.topic[focus];
  return `COURSE CONTENT STUDENTS HAVE LEARNED (${us.length === S.fw.units.length ? 'all units' : 'Units ' + units.join(', ')}). Draw on any of it; like the real exam, an FRQ may combine several units. Don't assess content from other units.
${lo}
${ft ? `\nFOCUS TOPIC (this FRQ must assess it): ${ft.id} ${ft.name}\n` + ft.los.map(l => `${l.code} ${l.text}\n` + l.eks.map(e => `  ${e.code} ${e.text}`).join('\n')).join('\n') : ''}`;
}
function frqPrompt() {
  const type = $('wType').value, T = FRQ_TYPES[type], { units, focus } = frqScope();
  const n = type === 'q4' ? 1 : +$('wFCount').value, data = $('wData').value, extra = str($('wExtra').value);
  const dataTxt = type === 'q4'
    ? ' and Figures 1 and 2 (one financial summary table per course of action, in "tables")' + (data === 'chart' || data === 'both' ? ', plus one chart that helps compare the options' : '')
    : { table: ' and a data table', chart: ' and one or two charts (bar, line, or pie; whatever fits the data)', both: ' and a chart plus a data table', text: ' (text only; put any numbers in the text)' }[data] || ' and the data it needs as a table or chart';
  const existing = Object.values(S.frq).filter(f => !f.deleted && f.type === type).slice(-20).map(f => '- ' + (f.title || '') + ': ' + str(f.text).replace(/^# .*$/gm, '').trim().slice(0, 120)).join('\n');
  return `You write free-response questions (FRQs) for teachers of AP Business with Personal Finance (College Board).

FRQ TYPE: ${T.desc}
On the official exam this type was aligned to: ${T.los}.

${scopeText(units, focus)}

SKILLS: ${S.fw.skills.map(s => s[0] + ' ' + s[1]).join(' | ')}

${S.fw.frq_verbs}

OFFICIAL SAMPLE OF THIS TYPE WITH ITS SCORING GUIDELINES (its figures were images and are missing here):
${S.fw[T.sample]}

TASK: Write ${n} NEW FRQ${n > 1 ? 's' : ''} of this type ("type": "${type}"). ${type === 'q4' ? 'The scenario is 700–1,000 words with "# " headings' : 'Each has a scenario of 150–280 words'}${dataTxt}, a one-sentence lead-in, and the parts. Difficulty: ${$('wDiff').value}.
${extra ? 'TEACHER REQUEST: ' + extra : ''}
${existing ? 'Don’t repeat these FRQs already in the bank:\n' + existing : ''}

${frqRules(type)}

Reply with only JSON in this shape:
${frqShape(type)}`;
}
async function writeFrqGo() {
  const type = $('wType').value, { units, focus } = frqScope();
  if (!units.length) return status('wStatus', 'Check at least one unit.', true);
  const busy = thinking($('wOut'), type === 'q4' ? 'Claude is writing your business decision case (this one takes a few minutes)' : 'Claude is writing your free-response question');
  $('wGo').disabled = true; status('wStatus', '');
  try {
    const r = await ask(frqPrompt(), { signal: busy.signal, tier: $('wDeep').checked || type === 'q4' ? 'complex' : undefined });
    const items = arr(r && r.frqs).map(f => normFrq(f, focus || (S.fw.units.find(u => u.id === units[0]) || {}).topics?.[0]?.id, type)).filter(Boolean);
    if (!items.length) throw { code: 'invalid_json' };
    S.fdrafts = [...items, ...S.fdrafts]; persistDrafts();
    status('wStatus', `Drafted ${items.length} free-response question${items.length > 1 ? 's' : ''}. Open “Scoring guidelines” to check the examples.`);
  } catch (err) { status('wStatus', errMsg(err), err.code !== 'cancelled'); }
  finally { busy.done(); $('wGo').disabled = false; renderDrafts(); }
}
function renderFDrafts() {
  const out = $('wOut'); const busy = out.querySelector('.thinking');
  out.innerHTML = S.fdrafts.length ? S.fdrafts.map(f => frqHTML(f, 'draft')).join('')
    : `<div class="empty"><h3>No free-response drafts yet</h3><p>Choose an FRQ type and the units your students have learned, then select <b>Write free-response question</b>. Each one comes with scoring guidelines in the College Board format.</p></div>`;
  if (busy) out.prepend(busy);
  const sel = S.fdrafts.filter(f => f.sel).length;
  $('wInfo').textContent = S.fdrafts.length ? `${S.fdrafts.length} FRQ draft${S.fdrafts.length > 1 ? 's' : ''} · ${sel} selected` : 'Drafts appear here.';
  $('wSave').disabled = !sel || !S.db || !S.canWrite;
  $('wMore').classList.toggle('hide', !S.fdrafts.length);
}
async function reviseFrqs(request, onlyKey) {
  const list = onlyKey ? S.fdrafts.filter(f => f.key === onlyKey) : S.fdrafts;
  const types = [...new Set(list.map(f => f.type))];
  const prompt = `You revise AP Business with Personal Finance free-response questions (FRQs) for a teacher. Current FRQ${list.length > 1 ? 's, in order' : ''}:
${JSON.stringify({ frqs: list.map(plainFrq) })}

FRQ TYPES: ${types.map(t => FRQ_TYPES[t].desc).join('\n')}

${scopeText(S.fw.units.map(u => u.id), '')}

TEACHER'S REQUEST: ${request}
Apply the request and return ${list.length > 1 ? 'ALL the FRQs (changed and unchanged) in the same order' : 'the whole revised FRQ'}.

${frqRules(types.length === 1 ? types[0] : 'q3')}

Reply with only JSON in this shape:
${frqShape(types[0])}`;
  S.revising = null; renderDrafts();
  const busy = thinking($('wOut'), 'Claude is revising');
  try {
    const r = await ask(prompt, { signal: busy.signal, tier: types.includes('q4') ? 'complex' : undefined });
    const items = arr(r && r.frqs).map((f, i) => normFrq(f, list[i] ? list[i].topic : '', list[i] ? list[i].type : 'q3')).filter(Boolean);
    if (!items.length) throw { code: 'invalid_json' };
    if (onlyKey) { const i = S.fdrafts.findIndex(f => f.key === onlyKey); items[0].key = onlyKey; S.fdrafts[i] = items[0]; }
    else S.fdrafts = items;
    persistDrafts(); status('wStatus', 'Revised.');
  } catch (err) { status('wStatus', errMsg(err), err.code !== 'cancelled'); }
  finally { busy.done(); renderDrafts(); }
}
async function saveFrqs() {
  $('wSave').disabled = true;
  try {
    const sel = S.fdrafts.filter(f => f.sel);
    for (const f of sel) await S.db.collection('frqs').doc().set({ ...frqToDb(f), by: S.me || '', at: Date.now(), updated: Date.now(), deleted: false });
    S.fdrafts = S.fdrafts.filter(f => !f.sel); persistDrafts();
    toast(`Saved ${sel.length} free-response question${sel.length === 1 ? '' : 's'} to the bank.`);
  } catch (err) { toast(err && err.code === 'quota_exceeded' ? 'The shared database is full. Delete old items, then try again.' : 'Couldn’t save: ' + ((err && (err.message || err.code)) || 'unknown error')); }
  finally { renderDrafts(); }
}
function frqClicks(ctx) {
  return async e => {
    const b = e.target.closest('[data-act]'); if (!b || !/^f/.test(b.dataset.act) || b.tagName === 'FORM') return;
    const act = b.dataset.act, k = b.dataset.k;
    const get = () => ctx === 'draft' ? S.fdrafts.find(f => f.key === k) : (S.frq[k] && frqFromDb(k, S.frq[k]));
    const rer = () => ctx === 'draft' ? renderDrafts() : renderBank();
    if (act === 'fsel') { if (ctx === 'draft') { const f = get(); if (f) f.sel = b.checked; persistDrafts(); } else b.checked ? S.fsel.add(k) : S.fsel.delete(k); rer(); }
    else if (act === 'fedit') { S.editing = 'f:' + k; S.revising = null; rer(); }
    else if (act === 'fcancel') { S.editing = null; S.revising = null; rer(); }
    else if (act === 'fsave') {
      const f = get(); if (!f) return; const n = readFrqEditor(f);
      if (ctx === 'draft') { S.fdrafts[S.fdrafts.indexOf(f)] = n; persistDrafts(); }
      else { try { await S.db.doc('frqs/' + k).update({ ...frqToDb(n), updated: Date.now() }); toast('Saved.'); } catch (err) { toast('Couldn’t save: ' + (err.code || 'error')); return; } }
      S.editing = null; rer();
    }
    else if (act === 'frev') { S.revising = 'f:' + k; S.editing = null; rer(); const t = $('r_txt'); if (t) t.focus(); }
    else if (act === 'fdel') {
      if (ctx === 'draft') { const f = get(); S.fdrafts.splice(S.fdrafts.indexOf(f), 1); persistDrafts(); rer(); }
      else { try { await S.db.doc('frqs/' + k).update({ deleted: true, deletedAt: Date.now() }); S.fsel.delete(k); toast('Deleted. Restore it from the Course tab if you change your mind.'); } catch (err) { toast('Couldn’t delete: ' + (err.code || 'error')); } }
    }
  };
}
function renderBankF() {
  computeUsed();
  const term = str($('bSearch').value).toLowerCase(), unit = $('bUnit').value, topic = $('bTopic').value, use = $('bUse').value, by = $('bBy').value, ty = $('bFType').value;
  const all = Object.entries(S.frq).filter(([, f]) => !f.deleted).map(([id, f]) => frqFromDb(id, f));
  const list = all.filter(f => (!ty || f.type === ty) && (!unit || frqTopics(f).some(t => t.split('.')[0] === unit)) && (!topic || frqTopics(f).includes(topic)) && (!by || f.by === by)
    && (!use || (use === 'used') === !!(S.frqUsedBy[f.id] || []).length)
    && (!term || [f.title, f.text, f.leadin, ...f.parts.flatMap(p => [p.prompt, ...p.examples, ...(p.rows || []).flatMap(r => r.examples)]), ...f.lo, ...f.ek].join(' ').toLowerCase().includes(term)))
    .sort((a, b) => (b.at || 0) - (a.at || 0));
  $('bOut').innerHTML = !S.ready.frq && S.db ? '<div class="thinking"><span class="dots"></span>Loading the shared bank…</div>'
    : list.length ? list.map(f => frqHTML(f, 'bank')).join('')
    : all.length ? '<div class="empty"><h3>No free-response questions match</h3><p>Try clearing a filter.</p></div>'
    : '<div class="empty"><h3>No free-response questions yet</h3><p>On the <a href="#write">Write</a> tab, choose <b>Free response</b>.</p></div>';
  $('bInfo').textContent = `${list.length} of ${all.length} free-response question${all.length === 1 ? '' : 's'}${S.fsel.size ? ` · ${S.fsel.size} selected` : ''}`;
  $('bAdd').disabled = !S.fsel.size || !S.canWrite;
  bankSelects([...new Set(all.map(f => f.by).filter(Boolean))]);
}
function bMode(m) {
  S.bMode = m; store.set('bmode', m); S.editing = null;
  $('bModeM').setAttribute('aria-pressed', m !== 'frq'); $('bModeF').setAttribute('aria-pressed', m === 'frq');
  $('bFTypeL').classList.toggle('hide', m !== 'frq');
  renderBank();
}
function wMode(m) {
  S.wMode = m; store.set('wmode', m); S.editing = null; S.revising = null;
  $('wModeM').setAttribute('aria-pressed', m !== 'frq'); $('wModeF').setAttribute('aria-pressed', m === 'frq');
  document.querySelectorAll('#wForm .mcq').forEach(e => e.classList.toggle('hide', m === 'frq'));
  document.querySelectorAll('#wForm .frq').forEach(e => e.classList.toggle('hide', m !== 'frq'));
  $('wGo').textContent = m === 'frq' ? 'Write free-response question' : 'Write questions';
  $('wMoreTxt').placeholder = m === 'frq' ? 'e.g. Make part (C) harder. Use a pie chart instead of the table. Add a nonexample for part (B).' : 'e.g. Make choice D in question 2 more plausible. Replace question 3 with one about penetration pricing.';
  wTypeHint(); renderDrafts();
}
function wTypeHint() {
  const ty = $('wType').value;
  $('wFCount').closest('label').classList.toggle('hide', S.wMode !== 'frq' || ty === 'q4');
  $('wTypeHint').textContent = { q2: 'Three 1-point parts about an individual’s or household’s finances, with data. About 12–13 minutes.', q3: 'Three 1-point parts about a business using data to plan. About 12–13 minutes.', q4: 'An 8-point case: compare two courses of action and recommend one. About 40 minutes with a 15-minute reading period. Mostly uses Unit 4 decision-making skills, so it fits best late in the year. Takes Claude a few minutes.' }[ty];
}
function wScope() {
  const f = store.get('fscope', null);
  $('wFUnits').innerHTML = S.fw.units.map(u => `<label class="chk"><input type="checkbox" value="${u.id}" ${!f || f.units.includes(u.id) ? 'checked' : ''}><span>${esc(unitLabel(u))}</span></label>`).join('');
  wFocus(f && f.focus);
}
function wFocus(keep) {
  const units = [...$('wFUnits').querySelectorAll('input:checked')].map(i => i.value), cur = keep || $('wFTopic').value;
  $('wFTopic').innerHTML = '<option value="">No focus: Claude chooses from these units</option>' + Object.values(S.topic).filter(t => units.includes(t.unit)).map(t => `<option value="${t.id}">${t.id} ${esc(t.name)}</option>`).join('');
  if (cur && S.topic[cur] && units.includes(S.topic[cur].unit)) $('wFTopic').value = cur;
}
const saveScope = () => store.set('fscope', frqScope());
function asmFrqs(a) { return arr(a.frqs).filter(id => S.frq[id] && !S.frq[id].deleted).map(id => frqFromDb(id, S.frq[id])); }

/* ---------- COURSE ---------- */
function renderCourse() {
  const live = Object.values(S.q).filter(q => !q.deleted);
  const byT = {}, loHit = {}, frT = {};
  for (const q of live) { byT[q.topic] = (byT[q.topic] || 0) + 1; for (const l of q.lo || []) loHit[l] = 1; }
  for (const f of Object.values(S.frq).filter(f => !f.deleted)) { for (const t of frqTopics(f)) frT[t] = (frT[t] || 0) + 1; for (const l of f.lo || []) loHit[l] = 1; }
  const max = Math.max(5, ...Object.values(byT));
  $('cTitle').textContent = live.length ? `${live.length} question${live.length === 1 ? '' : 's'} across ${Object.keys(byT).filter(t => S.topic[t]).length} of ${Object.keys(S.topic).length} topics` : 'Bank coverage by topic';
  $('cOut').innerHTML = S.fw.units.map(u => `<div class="unit"><h3>${esc(unitLabel(u))} <small>AP exam weight: ${esc(S.fw.weights[u.id])}</small></h3>
    ${u.topics.map(t => { const c = byT[t.id] || 0, lc = t.los.filter(l => loHit[l.code]).length; return `<div class="trow"><span class="tn">${t.id}</span><span>${esc(t.name)}</span><span class="meter"><i style="width:${Math.round(c / max * 100)}%"></i></span><span class="row" style="flex-wrap:nowrap;gap:6px"><span class="cnt">${c} MC${frT[t.id] ? ' · ' + frT[t.id] + ' FRQ' : ''} · ${lc}/${t.los.length} LO</span><button type="button" class="link fit" data-wt="${t.id}">Write</button></span></div>`; }).join('')}</div>`).join('');
  const del = [...Object.entries(S.q).filter(([, q]) => q.deleted).map(([id, q]) => ({ id, col: 'questions', at: q.deletedAt, text: q.stem })),
    ...Object.entries(S.frq).filter(([, f]) => f.deleted).map(([id, f]) => ({ id, col: 'frqs', at: f.deletedAt, text: 'Free response: ' + (f.title || str(f.text)) }))]
    .sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 25);
  $('cDeleted').innerHTML = del.length ? '<h3 style="margin-top:8px">Recently deleted</h3>' + del.map(d => `<div class="item"><div class="grow small">${esc(d.text.slice(0, 140))}${d.text.length > 140 ? '…' : ''}<div class="muted">Deleted ${esc(fmtDate(d.at))}</div></div><button type="button" data-restore="${esc(d.id)}" data-col="${d.col}">Restore</button></div>`).join('') : '';
}
async function courseClick(e) {
  const t = e.target;
  if (t.dataset.wt) { const tp = S.topic[t.dataset.wt]; $('wUnit').value = tp.unit; wTopics(); $('wTopic').value = tp.id; wLos(); saveWForm(); location.hash = 'write'; window.scrollTo(0, 0); }
  if (t.dataset.restore) { await S.db.doc((t.dataset.col || 'questions') + '/' + t.dataset.restore).update({ deleted: false, deletedAt: null, updated: Date.now() }).then(() => toast('Restored to the bank.'), () => toast('Couldn’t restore.')); }
  if (t.id === 'cBackup') {
    await download(`business-buddy-backup-${today()}.json`, bankFile());
  }
  if (t.id === 'mShare') {
    if (!bankLoaded()) { toast('The bank is still loading. Try again in a moment.'); return; }
    const who = str($('who').textContent).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    await download(`bank-${who || 'shared'}.json`, bankFile());
  }
  if (t.id === 'mGo') await mergeSave();
  if (t.id === 'mCancel') { S.merge = null; renderMerge(); }
}
const bankFile = () => JSON.stringify({ app: 'Business Buddy', exported: new Date().toString(), questions: S.q, sets: S.sets, frqs: S.frq, assessments: S.asm, worksheets: S.ws }, null, 1);
const bankLoaded = () => S.db && ['q', 'sets', 'asm', 'ws', 'frq'].every(k => S.ready[k]);

/* ---------- merging a colleague's bank file ---------- */
const mergePlan = file => BBMerge.plan({ questions: S.q, sets: S.sets, frqs: S.frq, assessments: S.asm, worksheets: S.ws }, file, { lo: S.lo, ek: S.ek, topic: S.topic });
async function mergePick() {
  const f = $('mFile').files[0]; S.merge = null; renderMerge(); if (!f) return;
  if (!bankLoaded()) { status('mStatus', 'Your bank is still loading. Choose the file again in a moment.', true); $('mFile').value = ''; return; }
  if (!S.canWrite) { status('mStatus', 'Merging needs edit access to this copy of Business Buddy.', true); return; }
  try {
    const file = JSON.parse(await f.text());
    S.merge = { file, name: f.name, plan: mergePlan(file) };
    status('mStatus', '');
  } catch { status('mStatus', 'That isn’t a Business Buddy bank file. Choose a .json file made with “Download my bank to share”.', true); }
  $('mFile').value = ''; renderMerge();
}
function renderMerge() {
  const m = S.merge, box = $('mOut'); if (!m) { box.innerHTML = ''; return; }
  const p = m.plan, ls = BBMerge.lines(p.count);
  const extra = [p.same ? `${p.same} matching question${p.same === 1 ? '' : 's'} you already have will be left out.` : '', p.skipped ? `${p.skipped} item${p.skipped === 1 ? '' : 's'} couldn’t be read and will be left out.` : ''].filter(Boolean);
  box.innerHTML = `<div class="item"><div class="grow"><b>${esc(m.name)}</b>${p.writes.length ? (ls.length ? ls : ['Update the list of deleted questions']).map(l => `<div>${esc(l)}</div>`).join('') : '<div>Nothing new. Your bank already has everything in this file.</div>'}${extra.map(l => `<div class="small muted">${esc(l)}</div>`).join('')}</div>
    ${p.writes.length ? '<button type="button" class="pri" id="mGo">Merge into my bank</button>' : ''}<button type="button" id="mCancel">${p.writes.length ? 'Cancel' : 'Close'}</button></div>`;
}
async function mergeSave() {
  if (!S.merge || S.merging) return;
  S.merging = true; $('mGo').disabled = true; $('mCancel').disabled = true;
  let done = 0, total = 0;
  try {
    const p = mergePlan(S.merge.file); total = p.writes.length; // the bank may have changed since the preview
    // Scenarios go first so that no question appears without its scenario.
    for (const part of [p.writes.filter(w => w.path.startsWith('sets/')), p.writes.filter(w => !w.path.startsWith('sets/'))])
      for (let i = 0; i < part.length; i += 5) {
        await Promise.all(part.slice(i, i + 5).map(w => S.db.doc(w.path).set(w.data).then(() => { done++; })));
        status('mStatus', `Merging: ${done} of ${total}`);
      }
    S.merge = null; status('mStatus', 'Merged. Your bank is up to date with that file.');
  } catch (err) {
    status('mStatus', (err && err.code === 'quota_exceeded' ? 'The bank is full.' : 'The merge stopped partway.') + ` ${done} of ${total} items were saved. It’s safe to choose the same file again.`, true); S.merge = null;
  } finally { S.merging = false; renderMerge(); }
}

/* ---------- routing and data ---------- */
const VIEWS = ['write', 'bank', 'import', 'assessments', 'projects', 'course'];
function renderView() {
  const v = S.view;
  if (v === 'write') renderDrafts();
  else if (v === 'bank') renderBank();
  else if (v === 'import') renderImports();
  else if (v === 'assessments') S.curAsm ? renderAsm() : renderAsmList();
  else if (v === 'projects') { renderLib(); if (S.pSub !== 'lib') renderPDoc(); }
  else if (v === 'course') renderCourse();
}
function route() {
  let v = location.hash.slice(1); if (!VIEWS.includes(v)) v = 'write';
  if (v !== S.view) { S.editing = null; S.revising = null; }
  S.view = v;
  document.querySelectorAll('section[data-view]').forEach(s => s.classList.toggle('on', s.dataset.view === v));
  document.querySelectorAll('#nav a').forEach(a => { if (a.getAttribute('href') === '#' + v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  renderView();
}
function subscribe(col, key) {
  const timer = setTimeout(() => { if (!S.ready[key]) note('Can’t reach the shared bank yet. What you see may be out of date.'); }, 10000);
  S.db.collection(col).onSnapshot(snap => {
    const m = {}; snap.docs.forEach(d => { m[d.id] = d.data(); }); S[key] = m;
    if (!snap.metadata.fromCache) { clearTimeout(timer); if (!S.ready[key]) { S.ready[key] = true; if (Object.keys(S.ready).length >= 5) note(''); } }
    if (key === 'asm' && S.curAsm && !S.asm[S.curAsm]) S.curAsm = null;
    renderView();
  }, err => { clearTimeout(timer); note('The shared bank isn’t available right now (' + (err.code || 'error') + '). Reload the page to try again.'); });
}

async function init() {
  window.addEventListener('hashchange', route);
  try {
    const [fw, pr] = await Promise.all([fetch('data/framework.json').then(r => r.json()), fetch('data/projects.json').then(r => r.json())]);
    S.fw = fw; S.projects = pr; indexFw();
  } catch { note('The course data didn’t load. Reload the page.'); return; }
  unitOptions($('wUnit')); unitOptions($('bUnit'), 'All units'); topicOptions($('bTopic'), '', 'All topics');
  $('wSkill').innerHTML = '<option value="">Any skill</option>' + S.fw.skills.map(s => `<option value="${s[0]}">${s[0]} ${esc(s[1].length > 70 ? s[1].slice(0, 68) + '…' : s[1])}</option>`).join('');
  loadWForm();
  $('pSrc').innerHTML = S.projects.map(p => `<option value="${p.id}">${esc(p.name)} (CED)</option>`).join('') + '<option value="upload">Upload my own project</option>';
  pSrc(); pMode('w');
  S.pDoc = store.get('pdoc', null);

  $('wUnit').onchange = () => { wTopics(); saveWForm(); };
  $('wTopic').onchange = () => { wLos(); saveWForm(); };
  for (const id of ['wCount', 'wDiff', 'wFormat', 'wData', 'wSkill']) $(id).onchange = saveWForm;
  $('wExtra').oninput = saveWForm;
  $('wForm').onsubmit = writeGo;
  $('wMore').onsubmit = reviseBatch;
  $('wClear').onclick = () => { S.drafts = []; persistDrafts(); renderDrafts(); };
  $('wSave').onclick = () => S.wMode === 'frq' ? saveFrqs() : saveDrafts('write');
  $('wAll').onclick = () => { if (S.wMode === 'frq') { const v = !S.fdrafts.every(f => f.sel); S.fdrafts.forEach(f => f.sel = v); persistDrafts(); return renderDrafts(); } const all = S.drafts.flatMap(g => g.questions); const v = !all.every(q => q.sel); all.forEach(q => q.sel = v); persistDrafts(); renderDrafts(); };
  $('wOut').addEventListener('click', draftClicks(() => S.drafts, renderDrafts, 'wStatus'));
  $('wOut').addEventListener('click', frqClicks('draft'));
  $('bOut').addEventListener('click', frqClicks('bank'));
  $('wModeM').onclick = () => wMode('mcq'); $('wModeF').onclick = () => wMode('frq');
  $('bModeM').onclick = () => bMode('mcq'); $('bModeF').onclick = () => bMode('frq');
  $('wType').onchange = () => { saveWForm(); wTypeHint(); }; $('wFCount').onchange = saveWForm;
  wScope();
  $('wFUnits').onchange = () => { wFocus(); saveScope(); }; $('wFTopic').onchange = saveScope;
  $('bFType').onchange = renderBank; $('bFTypeL').classList.toggle('hide', S.bMode !== 'frq');
  $('wOut').addEventListener('submit', e => { const ff = e.target.closest('[data-act=frevform]'); if (ff) { e.preventDefault(); const t = str($('r_txt').value); if (t) reviseFrqs(t, ff.dataset.k); return; } const f = e.target.closest('[data-act=revform]'); if (!f) return; e.preventDefault(); const t = str($('r_txt').value); if (t) reviseOne(S.drafts, f.dataset.k, t, renderDrafts, 'wStatus'); });
  $('iOut').addEventListener('click', draftClicks(() => S.idrafts, renderImports, 'iStatus'));
  $('iOut').addEventListener('submit', e => { const f = e.target.closest('[data-act=revform]'); if (!f) return; e.preventDefault(); const t = str($('r_txt').value); if (t) reviseOne(S.idrafts, f.dataset.k, t, renderImports, 'iStatus'); });
  $('iForm').onsubmit = importGo;
  $('iAsm').onchange = () => $('iAsmNameL').classList.toggle('hide', !$('iAsm').checked);
  $('iSave').onclick = () => saveDrafts('import');
  $('iAll').onclick = () => { const all = S.idrafts.flatMap(g => g.questions); const v = !all.every(q => q.sel); all.forEach(q => q.sel = v); persistDrafts(); renderImports(); };
  for (const id of ['bSearch', 'bUnit', 'bTopic', 'bUse', 'bBy']) $(id).addEventListener(id === 'bSearch' ? 'input' : 'change', () => { if (id === 'bUnit') topicOptions($('bTopic'), $('bUnit').value, 'All topics'); renderBank(); });
  $('bOut').addEventListener('click', bankClick);
  $('bAdd').onclick = bankAdd;
  $('aNew').onsubmit = async e => {
    e.preventDefault(); const title = str($('aNewName').value); if (!title || !S.db) return;
    try { const ref = S.db.collection('assessments').doc(); await ref.set({ title, instructions: '', items: [], perm: {}, orig: null, by: S.me || '', at: Date.now(), updated: Date.now() }); $('aNewName').value = ''; S.curAsm = ref.id; renderAsm(); }
    catch (err) { toast('Couldn’t create: ' + (err.code || 'error')); }
  };
  $('aItems').addEventListener('click', e => { const id = e.target.dataset.open; if (id) { S.curAsm = id; renderAsm(); window.scrollTo(0, 0); } });
  $('aDetail').addEventListener('click', asmClick);
  $('aDetail').addEventListener('change', async e => {
    if (!S.curAsm) return;
    if (e.target.id === 'aTitle' && str(e.target.value)) await S.db.doc('assessments/' + S.curAsm).update({ title: str(e.target.value), updated: Date.now() }).catch(() => toast('Couldn’t save the title.'));
    if (e.target.id === 'aInstr') await S.db.doc('assessments/' + S.curAsm).update({ instructions: e.target.value, updated: Date.now() }).catch(() => toast('Couldn’t save the directions.'));
  });
  $('pModeW').onclick = () => pMode('w'); $('pModeI').onclick = () => pMode('i');
  $('pSrc').onchange = pSrc;
  $('pForm').onsubmit = projectGo;
  $('pOut').addEventListener('click', pClick);
  $('lOut').addEventListener('click', libClick);
  $('lOut').addEventListener('submit', libRename);
  $('pTabC').onclick = () => pSub('create'); $('pTabL').onclick = () => pSub('lib');
  for (const id of ['lSearch', 'lType', 'lUnit', 'lGroup', 'lPinned']) $(id).addEventListener(id === 'lSearch' ? 'input' : 'change', renderLib);
  $('lUnit').innerHTML = '<option value="">All units</option>' + S.fw.units.map(u => `<option value="${u.id}">${esc(unitLabel(u))}</option>`).join('');
  S.pSub = store.get('psub', 'create'); pSub(S.pSub);
  $('cOut').addEventListener('click', courseClick);
  $('mFile').onchange = mergePick;
  document.querySelector('[data-view=course] .panel').addEventListener('click', courseClick);

  wMode(S.wMode);
  $('bModeM').setAttribute('aria-pressed', S.bMode !== 'frq'); $('bModeF').setAttribute('aria-pressed', S.bMode === 'frq');
  route();

  const C = window.claude;
  if (!C || !C.use) { note('Open Business Buddy inside Claude (signed in) to use the shared bank and Claude features.'); return; }
  const [db, sample, user, dl] = await Promise.all(['db', 'sample', 'user', 'downloads'].map(n => C.use(n).catch(() => null)));
  S.db = db; S.sample = sample; S.user = user; S.dl = dl;
  if (user) {
    try { S.me = await user.id(); } catch {}
    try { const me = await user.me(); if (me && me.name) $('who').textContent = me.name; } catch {}
    try { const w = await user.can('data.write'); if (w === false) { S.canWrite = false; note('You can browse everything, but saving needs edit access. Ask the owner to share Business Buddy with you as an Editor.'); } } catch {}
  }
  if (!db) { note('The shared bank isn’t available in this view. Open Business Buddy in Claude while signed in.'); renderView(); return; }
  subscribe('questions', 'q'); subscribe('sets', 'sets'); subscribe('assessments', 'asm'); subscribe('worksheets', 'ws'); subscribe('frqs', 'frq');
  if (!sample) status('wStatus', errMsg({ code: 'no_sample' }), true);
  renderView();
}
init();
}
