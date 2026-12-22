/* Keeping Business Buddy banks in step through a shared Google Drive folder.
   Each copy of the app saves its whole bank as a compressed file in the folder
   (split into parts when large) and reads the newest file from every other copy,
   merging it with BBMerge. Google Drive's connector can create and trash files but
   not rewrite them, so every save makes a new file and trashes this copy's older ones. */
const BBSync = (() => {
  const DRIVE = 'Google Drive';
  const PREFIX = 'Business Buddy bank';
  const PART_MAX = window.BB_SYNC_PART || 700000;           // base64 characters per file; the connector takes about 1 MB per call
  const PUSH_DELAY = window.BB_SYNC_DELAY || 60000;
  const PULL_EVERY = window.BB_SYNC_EVERY || 5 * 60000;
  const TITLE_RE = /^Business Buddy bank - (.*) - ([a-z0-9]{10,}) - (\d{13}) - (\d+) of (\d+)\.gz$/;
  let mcp = null, cfg = null, busy = false, again = false, timer = null, err = '', note = '';
  let syncs = 0, pushedSig = '', lastSync = 0, peers = {}, folders = null, started = false;
  let S, bankLoaded, mergePlan, applyWrites, status, esc;   // handed over by the app in start()

  const $ = id => document.getElementById(id);
  const ready = () => !!(S && mcp && cfg && cfg.folderId && bankLoaded() && S.canWrite !== false);
  const call = async (tool, input) => (await mcp.callTool(DRIVE, tool, input, { cache: false })).payload;
  const filesOf = p => (p && Array.isArray(p.files) ? p.files : []);
  const safeName = t => String(t || 'Teacher').replace(/ - /g, ' ').replace(/[\\/:*?"<>|\n\r]+/g, '').trim().slice(0, 60) || 'Teacher';
  const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const when = t => { const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? 'today at ' + clock(t) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' at ' + clock(t); };

  function problem(e) {
    const c = e && e.code;
    if (c === 'server_not_connected' || c === 'selection_required') return 'Google Drive isn’t connected. In claude.ai, open Settings → Connectors, connect Google Drive, then select Sync now.';
    if (c === 'needs_reauth') return 'Google Drive needs to be reconnected. In claude.ai, open Settings → Connectors and reconnect it, then select Sync now.';
    if (c === 'not_in_manifest' || c === 'approval_required' || c === 'consent_required') return 'Business Buddy needs your permission to use Google Drive. Select Sync now and choose Allow.';
    if (c === 'blocked_by_policy') return 'Google Drive isn’t available to Business Buddy for your account.';
    if (c === 'response_too_large') return 'A colleague’s bank file is too large to read. Let whoever set up Business Buddy know.';
    if (c === 'tool_error') return 'Google Drive refused a request: ' + String(e.message || '').slice(0, 200);
    if (c === 'bad_folder') return 'Choose the shared folder below.';
    return 'Couldn’t reach Google Drive just now. Business Buddy will try again in a few minutes.';
  }

  /* ---------- compressing ---------- */
  async function gzip(text) {
    const buf = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  async function gunzip(b64) {
    const bin = atob(String(b64).replace(/\s+/g, '')); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  async function packParts(text) {
    for (let n = 1; n <= 40; n++) {
      const size = Math.ceil(text.length / n), parts = [];
      for (let i = 0; i < n; i++) parts.push(await gzip(text.slice(i * size, (i + 1) * size)));
      if (parts.every(p => p.length <= PART_MAX)) return parts;
      n = Math.max(n, Math.ceil(parts.reduce((a, p) => a + p.length, 0) / PART_MAX) - 1);
    }
    throw { code: 'too_big', message: 'The bank is too large to save to Drive.' };
  }

  /* ---------- settings (kept in this copy's own database) ---------- */
  async function loadCfg() {
    const ref = S.db.doc('settings/sync');
    let d = null; try { const snap = await ref.get(); d = snap.exists ? { ...snap.data() } : null; } catch { return null; }
    if (!d || !d.copyId) {
      d = { ...(d || {}), copyId: Math.random().toString(36).slice(2, 12) + Date.now().toString(36), folderId: (d && d.folderId) || '', folderName: (d && d.folderName) || '', seen: (d && d.seen) || {} };
      try { await ref.set(d); } catch {}
    }
    d.seen = d.seen || {};
    return d;
  }
  const saveCfg = () => S.db.doc('settings/sync').set(cfg).catch(() => {});

  /* ---------- Drive ---------- */
  async function listBankFiles() {
    const out = []; let token = '';
    for (let page = 0; page < 5; page++) {
      const p = await call('search_files', { query: `parentId = '${cfg.folderId}' and title contains '${PREFIX}' and trashed = false`, excludeContentSnippets: true, orderBy: 'modifiedTime desc', pageSize: 100, ...(token ? { pageToken: token } : {}) });
      for (const f of filesOf(p)) { const m = String(f.title || '').match(TITLE_RE); if (m) out.push({ id: f.id, name: m[1], copy: m[2], stamp: +m[3], part: +m[4], of: +m[5], mine: !!(f.capabilities && f.capabilities.canTrash) }); }
      token = p && p.nextPageToken; if (!token) break;
    }
    return out;
  }
  // The newest complete save from each copy.
  function newestSets(files) {
    const by = {};
    for (const f of files) ((by[f.copy] = by[f.copy] || {})[f.stamp] = by[f.copy][f.stamp] || []).push(f);
    const res = {};
    for (const [copy, stamps] of Object.entries(by)) {
      for (const st of Object.keys(stamps).map(Number).sort((a, b) => b - a)) {
        const fs = stamps[st]; const of = fs[0].of;
        if (fs.length >= of && new Set(fs.map(f => f.part)).size === of) { res[copy] = { stamp: st, name: fs[0].name, files: fs.sort((a, b) => a.part - b.part) }; break; }
      }
    }
    return res;
  }

  async function pull(files) {
    const sets = newestSets(files); let added = 0;
    for (const [copy, set] of Object.entries(sets)) {
      if (copy === cfg.copyId) continue;
      peers[copy] = { name: set.name, stamp: set.stamp };
      if ((cfg.seen[copy] || 0) >= set.stamp) continue;
      let text = '';
      for (const f of set.files) { const p = await call('download_file_content', { fileId: f.id }); text += await gunzip(p && (p.content || p.data || '')); }
      let file; try { file = JSON.parse(text); } catch { continue; }
      const plan = mergePlan(file);
      if (plan.writes.length) { note = `Bringing in ${set.name}’s changes…`; render(); added += await applyWrites(plan.writes); }
      cfg.seen[copy] = set.stamp; await saveCfg();
    }
    return added;
  }

  async function push(files) {
    const stamp = Date.now(), sig = signature();
    const text = JSON.stringify({ app: 'Business Buddy', exported: new Date(stamp).toString(), copy: cfg.copyId, name: S.myName || '', questions: S.q, sets: S.sets, frqs: S.frq, assessments: S.asm, worksheets: S.ws });
    const parts = await packParts(text), name = safeName(S.myName);
    for (let i = 0; i < parts.length; i++)
      await call('create_file', { title: `${PREFIX} - ${name} - ${cfg.copyId} - ${stamp} - ${i + 1} of ${parts.length}.gz`, parentId: cfg.folderId, base64Content: parts[i], contentMimeType: 'application/gzip', disableConversionToGoogleType: true });
    // Only after the new save is complete are this copy's older saves moved to the trash.
    for (const f of files) if (f.copy === cfg.copyId && f.stamp < stamp && f.mine) { try { await call('trash_file', { fileId: f.id }); } catch {} }
    pushedSig = sig; cfg.sig = sig; cfg.lastPush = stamp; await saveCfg();
  }

  // A quick fingerprint of the bank: changes whenever anything is added, edited, or deleted.
  function signature() {
    let n = 0, max = 0;
    for (const col of [S.q, S.sets, S.frq, S.asm, S.ws]) for (const d of Object.values(col || {})) { n++; const t = BBMerge.stamp(d); if (t > max) max = t; }
    return n + ':' + max;
  }

  async function syncNow(manual) {
    if (!mcp) { err = 'This view can’t use Google Drive. Open Business Buddy in Claude.'; return render(); }
    if (!cfg || !cfg.folderId) { err = manual ? problem({ code: 'bad_folder' }) : ''; return render(); }
    if (!bankLoaded()) { setTimeout(() => syncNow(manual), 2000); return; }
    if (busy) { again = true; return; }
    busy = true; err = ''; note = 'Syncing…'; render();
    clearTimeout(timer); timer = null;
    try {
      let files = await listBankFiles();
      await pull(files);
      files = await listBankFiles();
      const mine = newestSets(files)[cfg.copyId];
      if (signature() !== pushedSig || !mine) await push(files);
      lastSync = Date.now(); syncs++; note = '';
    } catch (e) { err = problem(e); note = ''; }
    finally {
      busy = false; render();
      if (again) { again = false; syncNow(); }
    }
  }

  async function findFolders() {
    if (!mcp) return;
    $('syFind').disabled = true;
    try {
      const p = await call('search_files', { query: "mimeType = 'application/vnd.google-apps.folder' and title contains 'Business Buddy' and trashed = false", excludeContentSnippets: true, pageSize: 30 });
      folders = filesOf(p).map(f => ({ id: f.id, title: f.title || 'Untitled folder' }));
      if (cfg && cfg.folderId && !folders.some(f => f.id === cfg.folderId)) folders.unshift({ id: cfg.folderId, title: cfg.folderName || 'Current folder' });
      if (cfg && !cfg.folderId && folders.length === 1) await chooseFolder(folders[0].id);
    } catch (e) { err = problem(e); folders = folders || []; }
    finally { $('syFind').disabled = false; render(); }
  }
  async function chooseFolder(id) {
    const f = (folders || []).find(x => x.id === id);
    cfg.folderId = id; cfg.folderName = f ? f.title : ''; cfg.seen = {}; cfg.sig = ''; pushedSig = ''; peers = {};
    await saveCfg(); render(); if (id) syncNow(true);
  }

  function render() {
    const chip = $('syChip');
    if (chip) {
      chip.hidden = !started;
      chip.classList.toggle('bad', !!err);
      chip.textContent = err ? 'Sync problem' : busy ? 'Syncing…' : !cfg || !cfg.folderId ? 'Set up sharing' : lastSync ? 'Synced ' + clock(lastSync) : 'Not synced yet';
    }
    const sel = $('syFolder'); if (!sel) return;
    if (document.activeElement !== sel) {
      const list = folders || [];
      sel.innerHTML = (folders === null ? '<option value="">Looking for folders…</option>' : !list.length ? '<option value="">No folder named “Business Buddy” found</option>' : (cfg && cfg.folderId ? '' : '<option value="">Choose a folder</option>') + list.map(f => `<option value="${esc(f.id)}">${esc(f.title)}</option>`).join(''));
      if (cfg && cfg.folderId) sel.value = cfg.folderId;
    }
    $('syNow').disabled = busy || !cfg || !cfg.folderId;
    status('syStatus', err || note || (lastSync ? `Last synced ${when(lastSync)}.` : cfg && cfg.folderId ? '' : 'Choose the shared folder to start sharing with colleagues.'), !!err);
    const ps = Object.values(peers).sort((a, b) => b.stamp - a.stamp);
    $('syPeople').innerHTML = ps.length ? '<div class="small muted">Colleagues in this folder</div>' + ps.map(p => `<div class="item"><div class="grow">${esc(p.name)}</div><div class="small muted">Last saved ${esc(when(p.stamp))}</div></div>`).join('') : '';
  }

  // Called after every change to the bank.
  function changed() {
    if (!ready() || busy) return;
    if (signature() === pushedSig) return;
    clearTimeout(timer); timer = setTimeout(() => syncNow(), PUSH_DELAY);
  }

  async function start(app) {
    ({ S, bankLoaded, mergePlan, applyWrites, status, esc } = app);
    if (started || !S.db) return;
    started = true;
    try { mcp = await claude.use('mcp'); } catch { mcp = null; }
    cfg = await loadCfg();
    if (cfg) { pushedSig = cfg.sig || ''; lastSync = cfg.lastPush || 0; }
    $('syFolder').onchange = e => chooseFolder(e.target.value);
    $('syFind').onclick = () => findFolders();
    $('syNow').onclick = () => syncNow(true);
    render();
    if (!mcp) { err = 'This view can’t use Google Drive. Open Business Buddy in Claude.'; return render(); }
    if (!cfg) { err = 'Couldn’t read the sharing settings. Reload the page.'; return render(); }
    findFolders();
    if (cfg.folderId) syncNow();
    setInterval(() => { if (document.visibilityState === 'visible' && !busy && cfg.folderId) syncNow(); }, PULL_EVERY);
    document.addEventListener('visibilitychange', () => {
      if (!cfg || !cfg.folderId) return;
      if (document.visibilityState === 'hidden' && timer) syncNow();
      else if (document.visibilityState === 'visible' && Date.now() - lastSync > 120000) syncNow();
    });
  }

  return { start, changed, render, syncNow, state: () => ({ busy, syncs, lastSync, err, folder: cfg && cfg.folderId, pending: !!timer }) };
})();
