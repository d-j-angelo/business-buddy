/* Business Buddy loader. A teacher's copy is a tiny page that loads this file from
   jsDelivr (ap-business-buddy@1). It draws the app's page and loads the rest of the app,
   all from the same package version so the files always match. */
(() => {
  const VERSION = '__VERSION__';
  const FILES = __FILES__;
  const me = (document.currentScript && document.currentScript.src) || '';
  let base = me.replace(/[^/]*$/, '');
  // Loaded through a version range such as @1: pin the rest to this exact version.
  const m = me.match(/^(https:\/\/cdn\.jsdelivr\.net\/npm\/ap-business-buddy@)[^/]+(\/.*\/)boot\.js/);
  if (m && /^\d+\.\d+\.\d+$/.test(VERSION)) base = m[1] + VERSION + m[2];

  const fail = msg => {
    const el = document.getElementById('bbBoot') || document.body.appendChild(document.createElement('p'));
    el.textContent = msg;
  };
  const load = src => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = base + src; s.async = false;
    s.onload = res; s.onerror = () => rej(src); document.body.appendChild(s);
  });

  load('ui.js').then(() => {
    const ui = window.BB_UI;
    for (const href of ui.fonts || []) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); }
    const st = document.createElement('style'); st.textContent = ui.css; document.head.appendChild(st);
    document.body.innerHTML = ui.html;
    document.documentElement.dataset.bbVersion = VERSION;
    return Promise.all(FILES.map(load));
  }).catch(f => fail('Business Buddy couldn’t load (' + f + '). Check your internet connection and reload the page.'));
})();
