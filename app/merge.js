/* Merging a colleague's Business Buddy bank file into this one.
   Every saved item keeps its id in the file, so the same item is recognized in every copy.
   New items are added; when both copies have an item, the one changed most recently wins.
   The file is untrusted: only known fields are kept, and each is checked. */
const BBMerge = (() => {
  const s = (v, max = 60000) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').slice(0, max);
  const n = v => (typeof v === 'number' && isFinite(v) && v > 0 ? v : 0);
  const list = v => (Array.isArray(v) ? v : []);
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const okId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id) && id !== '__proto__';
  const ids = v => [...new Set(list(v).filter(okId))];
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const json = (v, test) => { if (typeof v !== 'string' || !v) return ''; try { return test(JSON.parse(v)) ? v : ''; } catch { return ''; } };
  const isTable = t => !!t && typeof t === 'object' && Array.isArray(t.columns) && Array.isArray(t.rows) && t.rows.every(Array.isArray);
  const stamp = d => Math.max(n(d.updated), n(d.deletedAt), n(d.at));
  const calc = c => (c && typeof c.expression === 'string' ? { expression: c.expression.slice(0, 500) } : null);

  function cleaners(fw) {
    const lo = v => list(v).filter(c => typeof c === 'string' && has(fw.lo, c));
    const ek = v => list(v).filter(c => typeof c === 'string' && has(fw.ek, c));
    const tag = d => { const topic = has(fw.topic, d.topic) ? d.topic : ''; return { topic, unit: topic ? topic.split('.')[0] : '', lo: lo(d.lo), ek: ek(d.ek) }; };
    const skill = v => (/^[1-5]\.[A-D]$/.test(v) ? v : '');
    const when = d => ({ by: okId(d.by) ? d.by : '', byName: s(d.byName, 100), at: n(d.at), updated: stamp(d) });
    const del = d => ({ deleted: d.deleted === true, deletedAt: d.deleted === true ? n(d.deletedAt) || null : null });
    const charts = v => json(v, x => Array.isArray(x) && x.every(c => c && typeof c === 'object'));
    return {
      sets: d => (s(d.title) || s(d.text) || d.tableJson || d.chartsJson) ? { title: s(d.title), text: s(d.text), tableJson: json(d.tableJson, isTable), chartsJson: charts(d.chartsJson), topic: tag(d).topic, ...when(d) } : null,
      questions: d => {
        const choices = list(d.choices).map(c => s(c)).slice(0, 5);
        if (!s(d.stem) || choices.length < 2 || !Number.isInteger(d.answer) || d.answer < 0 || d.answer >= choices.length) return null;
        return { stem: s(d.stem), choices, answer: d.answer, explanation: s(d.explanation), ...tag(d), skill: skill(d.skill), calc: calc(d.calc), setId: okId(d.setId) ? d.setId : null, setOrder: n(d.setOrder), source: s(d.source, 300), needsFigure: d.needsFigure === true, ...when(d), ...del(d) };
      },
      frqs: d => {
        const isParts = x => Array.isArray(x) && x.length > 0 && x.every(p => p && typeof p === 'object' && typeof p.prompt === 'string' && (p.rows == null || Array.isArray(p.rows)));
        const raw = typeof d.partsJson === 'string' && d.partsJson ? d.partsJson : JSON.stringify(list(d.parts));
        const partsJson = json(raw, isParts);
        if (!partsJson || !['q2', 'q3', 'q4'].includes(d.type)) return null;
        return { type: d.type, title: s(d.title), text: s(d.text), tableJson: json(d.tableJson, x => isTable(x) || (Array.isArray(x) && x.every(isTable))), chartsJson: charts(d.chartsJson), leadin: s(d.leadin), parts: [], partsJson, ...tag(d), skills: list(d.skills).filter(skill), ...when(d), ...del(d) };
      },
      assessments: d => {
        if (!s(d.title)) return null;
        const perm = {};
        for (const [k, v] of Object.entries(obj(d.perm))) if (okId(k) && Array.isArray(v) && v.length <= 5 && [...v].sort().every((x, i) => x === i)) perm[k] = v.slice();
        return { title: s(d.title, 300), instructions: s(d.instructions), items: ids(d.items), frqs: ids(d.frqs), perm, orig: Array.isArray(d.orig) ? ids(d.orig) : null, ...when(d) };
      },
      worksheets: d => {
        const docJson = json(typeof d.docJson === 'string' ? d.docJson.slice(0, 600000) : '', x => x && typeof x === 'object' && !Array.isArray(x));
        if (!docJson) return null;
        const los = lo(d.los);
        return { title: s(d.title, 300) || 'Untitled', kind: d.kind === 'worksheet' ? 'worksheet' : 'idea', group: ['canvas', 'advisor', 'upload', 'idea'].includes(d.group) ? d.group : 'upload', source: s(d.source, 1000), los, units: [...new Set(los.map(c => c[0]))], docJson, pinned: false, ...when(d) };
      }
    };
  }

  const COLS = ['sets', 'questions', 'frqs', 'assessments', 'worksheets'];
  const flat = t => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const sameKey = (q, sets) => { const st = q.setId && has(sets, q.setId) ? sets[q.setId] : null; return JSON.stringify([flat(q.stem), q.choices.map(flat), st ? flat(st.text) : '']); };

  /* local: {sets, questions, frqs, assessments, worksheets}, each id -> doc. Returns the writes to make; changes nothing. */
  function plan(local, file, fw) {
    if (!file || typeof file !== 'object' || file.app !== 'Business Buddy' || !file.questions || typeof file.questions !== 'object') throw new Error('not_a_bank');
    const clean = cleaners(fw), writes = [], count = {}, cleaned = {}, remap = {};
    let skipped = 0;
    for (const c of COLS) {
      cleaned[c] = {}; count[c] = { added: 0, updated: 0, removed: 0 };
      for (const [id, d] of Object.entries(obj(file[c]))) {
        const v = okId(id) && d && typeof d === 'object' ? clean[c](d) : null;
        if (v) cleaned[c][id] = v; else skipped++;
      }
    }
    const allSets = { ...cleaned.sets, ...local.sets };
    const mine = new Map();
    for (const [id, q] of Object.entries(local.questions)) if (!q.deleted) mine.set(sameKey(q, allSets), id);
    let same = 0;
    for (const [id, q] of Object.entries(cleaned.questions)) {
      if (q.setId && !has(allSets, q.setId)) q.setId = null;
      if (has(local.questions, id) || q.deleted) continue;
      const k = sameKey(q, allSets), twin = mine.get(k);
      if (twin) { remap[id] = twin; same++; } else mine.set(k, id);
    }
    const to = id => (has(remap, id) ? remap[id] : id);
    for (const a of Object.values(cleaned.assessments)) {
      a.items = [...new Set(a.items.map(to))];
      if (a.orig) a.orig = [...new Set(a.orig.map(to))];
      a.perm = Object.fromEntries(Object.entries(a.perm).map(([k, v]) => [to(k), v]));
    }
    const usedSets = new Set(Object.entries(cleaned.questions).filter(([id]) => !has(remap, id)).map(([, q]) => q.setId));
    for (const c of COLS) for (const [id, d] of Object.entries(cleaned[c])) {
      if (c === 'questions' && has(remap, id)) continue;
      if (c === 'sets' && !has(local.sets, id) && !usedSets.has(id)) continue;
      const cur = has(local[c], id) ? local[c][id] : null;
      if (cur && stamp(d) <= stamp(cur)) continue;
      if (c === 'worksheets' && cur) d.pinned = !!cur.pinned;
      if (!cur) { if (!d.deleted) count[c].added++; }
      else if (d.deleted && !cur.deleted) count[c].removed++;
      else count[c].updated++;
      writes.push({ path: c + '/' + id, data: d });
    }
    return { writes, count, skipped, same };
  }

  const NAMES = { questions: 'multiple-choice question', frqs: 'free-response question', assessments: 'assessment', worksheets: 'worksheet or idea', sets: 'scenario' };
  const PLURAL = { worksheets: 'worksheets and ideas' };
  function lines(count) {
    const out = [];
    for (const [k, verb] of [['added', 'Add'], ['updated', 'Update'], ['removed', 'Delete']]) {
      const bits = Object.keys(NAMES).filter(c => count[c][k]).map(c => `${count[c][k]} ${count[c][k] === 1 ? NAMES[c] : PLURAL[c] || NAMES[c] + 's'}`);
      if (bits.length) out.push(`${verb}: ${bits.join(', ')}`);
    }
    return out;
  }
  return { plan, lines, stamp };
})();
if (typeof module !== 'undefined') module.exports = BBMerge;
