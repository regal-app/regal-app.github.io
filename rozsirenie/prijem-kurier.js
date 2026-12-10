// Regál – Príjem od kuriéra:
//  • porovná zoznam s Regálom – čo je naskenované, sa samo zaškrtne; ukáže, čo chýba a čo je navyše,
//  • zistí, ktorý kuriér priniesol ktorú zásielku (ak to Balíkovo posiela v údajoch), inak zoskupí podľa času,
//  • v okne „Potvrdenie zásielok od kuriéra“ vyplní zapamätané heslo kuriéra (len v tomto počítači),
//  • po prijatí zapíše príjem do denného prehľadu Regálu. „Prijať“ a „Potvrdiť“ kliká používateľ.
// Zoznam na Balíkove drží v stránke iba riadky, ktoré vidno – pri zaškrtávaní sa preto zoznam sám posunie.
(() => {
  if (window.top !== window || window.__regalPrijem) return;
  window.__regalPrijem = true;

  const KNOWN = /\b(JUDINY|JANGAM|KURTN7)\b/i;                 // kuriéri, ktorí sem chodia
  const DATE_RE = /(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/;
  const GAP_MIN = 3;                                           // medzera medzi skupinami (minúty)
  const STEP_MS = 160;                                         // čakanie po posunutí zoznamu
  const COURIER_KEY = /courier|kurier|kuri[eé]r|driver|vodic/i;
  let names = {};                                              // číslo kuriéra → meno, ktoré si zadal (len v tomto počítači)
  let noneName = '';                                           // kto nosí zásielky bez skenu (kuriér v údajoch nie je) – nastaví si výdajňa
  let namesLoaded = false, learned = {};                       // mená zistené skôr, než sa načítali uložené
  // mená sú v počítači (rýchlo) aj v databáze k účtu (prežijú aktualizáciu / preinštalovanie rozšírenia, platia na každom PC)
  const askBg = (msg) => new Promise((res) => { try { chrome.runtime.sendMessage(msg, (r) => res(chrome.runtime.lastError ? null : r)); } catch { res(null); } });
  let syncTimer = null;
  function syncNames() {
    chrome.storage.local.set({ courierNames: names, noCourierName: noneName }).catch(() => {});
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => askBg({ type: 'settingsSave', courierNames: names, noCourierName: noneName }), 800);
  }
  Promise.all([chrome.storage.local.get(['courierNames', 'noCourierName']).catch(() => ({})), askBg({ type: 'settingsGet' })]).then(([r, srv]) => {
    const db = srv?.ok ? srv.settings : null;
    const local = r.courierNames || {};
    names = { ...local, ...(db?.courier_names || {}), ...learned };                 // databáza má prednosť (zmena na inom PC)
    if (db?.no_courier_name) noneName = db.no_courier_name;
    else if (typeof r.noCourierName === 'string') noneName = r.noCourierName;
    namesLoaded = true;
    const changed = !db || JSON.stringify(names) !== JSON.stringify(db.courier_names || {}) || (noneName || null) !== (db.no_courier_name || null);
    if (srv?.ok && changed) syncNames();
    else chrome.storage.local.set({ courierNames: names, noCourierName: noneName }).catch(() => {});
    dirty = true;
  }).catch(() => { namesLoaded = true; });
  /** Zapamätá si meno kuriéra k jeho číslu natrvalo (aby ho ukázal aj na druhý deň). Ručne zadané meno neprepíše. */
  function learnName(id, name) {
    id = String(id || '').trim(); name = String(name || '').trim().toUpperCase().slice(0, 20);
    if (!/^\d{3,}$/.test(id) || !/^[A-Z0-9]{3,}$/.test(name)) return;
    if (!namesLoaded) { if (!learned[id]) learned[id] = name; return; }
    if (names[id]) return;
    names[id] = name;
    syncNames();
  }
  const text = (el) => (el?.innerText ?? el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s ?? '').toUpperCase().replace(/[\s\-_.]/g, '');
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

  /** Číslo zásielky: SK…, JJD…, čisto číselné a pod. – veľké písmená a číslice, aspoň 6 číslic. */
  const isTrack = (t) => t.length >= 10 && t.length <= 35 && /^[A-Z0-9]+$/.test(t) && (/^SK\d/.test(t) || (t.match(/\d/g) || []).length >= 6);
  const numbersIn = (s) => [...new Set((String(s).match(/[A-Za-z0-9]+/g) || []).filter(isTrack))];

  // ---------------------------------------------------------------- údaje zo servera (od sondy)
  const responses = [];   // { url, data, at }
  const seenIds = new Set();
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data?.__regalSonda) return;
    if (e.data.id != null) { if (seenIds.has(e.data.id)) return; seenIds.add(e.data.id); }
    responses.push({ url: e.data.url, data: e.data.data, at: Date.now() });
    if (responses.length > 40) responses.shift();
    dirty = true;
  });
  // aj to, čo stránka načítala skôr, než sa rozšírenie spustilo
  try { window.postMessage({ __regalSondaReplay: true }, location.origin); } catch { /* nevadí */ }

  const onPage = () => /accept-shipment/i.test(location.pathname) || document.documentElement.dataset.regalPrijemTest === '1';

  /** Riadky, ktoré sú práve v stránke: { number, checkbox, row, time } */
  function rows() {
    const out = [];
    const seen = new Set();
    for (const cb of document.querySelectorAll('input[type="checkbox"]')) {
      if (cb.closest('#regal-prijem-host, nav, aside, [role="dialog"]')) continue;
      // riadok = najvyšší obal okolo políčka, v ktorom je práve jedno číslo zásielky
      // (keď je v zozname jediná zásielka, nesmie to byť celý zoznam – inak by pásiky boli cez celú tabuľku)
      let best = null, num = null, firstH = 0;
      const rowEl = cb.closest('tr, [role="row"], mat-row, .mat-row, .mat-mdc-row, cdk-row, .cdk-row, .mdc-data-table__row');
      const rowNums = rowEl ? numbersIn(text(rowEl)) : [];
      if (rowNums.length === 1) { best = rowEl; num = rowNums[0]; }
      else for (let el = cb.parentElement, k = 0; el && k < 10; el = el.parentElement, k++) {
        const nums = numbersIn(text(el));
        if (nums.length > 1) break;
        if (el.querySelectorAll('input[type="checkbox"]').length > 1) break;
        if (nums.length === 1) {
          const h = el.getBoundingClientRect().height;
          if (!firstH) firstH = h || 1;
          else if (h > Math.max(firstH * 2.5, firstH + 60)) break;   // obal je už oveľa vyšší ako riadok
          best = el; num = nums[0];
        }
      }
      if (!best || seen.has(num)) continue;
      seen.add(num);
      const d = text(best).match(DATE_RE);
      const time = d ? new Date(+d[3], +d[2] - 1, +d[1], +d[4], +d[5], +(d[6] || 0)).getTime() : null;
      out.push({ number: num, checkbox: cb, row: best, time });
    }
    return out;
  }

  /** Prejde JSON a zavolá fn(obj, path) pre každý objekt. */
  function walk(v, fn, path = '$', depth = 0) {
    if (depth > 9 || v == null) return;
    if (Array.isArray(v)) { v.forEach((x) => walk(x, fn, `${path}[]`, depth + 1)); return; }
    if (typeof v === 'object') { fn(v, path); for (const [k, x] of Object.entries(v)) walk(x, fn, `${path}.${k}`, depth + 1); }
  }
  function walkArrays(v, fn, depth = 0) {
    if (depth > 6 || v == null || typeof v !== 'object') return;
    if (Array.isArray(v)) { fn(v); v.slice(0, 5).forEach((x) => walkArrays(x, fn, depth + 1)); return; }
    for (const x of Object.values(v)) walkArrays(x, fn, depth + 1);
  }
  /** Plochý zoznam [kľúč, hodnota] (do hĺbky 2) – len jednoduché hodnoty. */
  function flat(obj, prefix = '', depth = 0, out = []) {
    for (const [k, v] of Object.entries(obj || {})) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v != null && typeof v === 'object' && !Array.isArray(v) && depth < 2) flat(v, key, depth + 1, out);
      else if (v == null || ['string', 'number', 'boolean'].includes(typeof v)) out.push([key, v]);
    }
    return out;
  }

  /** Celý zoznam zásielok zo servera (aj riadky, ktoré stránka práve neukazuje). */
  function serverList(domNums) {
    if (!domNums.size) return null;
    for (let i = responses.length - 1; i >= 0; i--) {
      let best = null;
      walkArrays(responses[i].data, (arr) => {
        let key = null, hits = 0;
        for (const o of arr) {
          if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
          for (const [k, v] of Object.entries(o)) {
            if ((typeof v === 'string' || typeof v === 'number') && domNums.has(norm(v))) { hits++; key = key || k; break; }
          }
        }
        if (hits && (!best || hits > best.hits)) best = { arr, key, hits };
      });
      if (best && best.hits >= Math.ceil(domNums.size * 0.8)) {
        const items = new Map();
        for (const o of best.arr) {
          const v = o && typeof o === 'object' ? o[best.key] : null;
          if (v != null && v !== '') items.set(norm(v), o);
        }
        return items;
      }
    }
    return null;
  }
  function objTime(o) {
    const f = flat(o);
    const pick = f.find(([k, v]) => /tourdate/i.test(k) && v) || f.find(([k, v]) => /date|datum|time/i.test(k) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v));
    const t = pick ? new Date(pick[1]).getTime() : NaN;
    return Number.isFinite(t) ? Math.floor(t / 1000) * 1000 : null;
  }

  /** Hľadá kuriéra pri zásielkach v zachytených údajoch. */
  function analyze(numbers) {
    const parcelObj = new Map();     // číslo → objekt zo servera
    const courierIds = new Map();    // hodnota (id) → kód kuriéra (z objektov, kde je JUDINY / JANGAM / KURTN7)
    for (const r of responses) {
      walk(r.data, (o) => {
        const vals = Object.values(o).filter((v) => typeof v === 'string' || typeof v === 'number');
        const num = vals.map(norm).find((v) => numbers.has(v));
        if (num && !parcelObj.has(num)) parcelObj.set(num, o);
        const code = vals.map(String).find((v) => KNOWN.test(v));
        if (code && !num) {
          const c = code.match(KNOWN)[1].toUpperCase();
          for (const v of vals) if (String(v) !== code && String(v).length >= 3) { courierIds.set(String(v), c); learnName(v, c); }
          courierIds.set(code, c);
        }
      });
    }
    // pole, ktoré pri zásielkach nesie kuriéra (priamo kód alebo id zo zoznamu kuriérov)
    const score = new Map();
    for (const o of parcelObj.values()) {
      for (const [k, v] of flat(o)) {
        if (v == null) continue;
        const s = String(v);
        const code = KNOWN.test(s) ? s.match(KNOWN)[1].toUpperCase() : courierIds.get(s) || (COURIER_KEY.test(k) ? names[s] : null);
        if (code) score.set(k, (score.get(k) || 0) + 1);
      }
    }
    let field = [...score.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    // inak pole s kuriérom podľa názvu (na Balíkove „tourCourier“ = číslo kuriéra) – stačí, keď ho má
    // aspoň jedna zásielka (ráno býva väčšina bez skenu a kuriér je len pri naskenovaných)
    if (!field && parcelObj.size) {
      const byName = new Map();
      for (const o of parcelObj.values()) for (const [k, v] of flat(o)) if (COURIER_KEY.test(k) && v != null && v !== '' && typeof v !== 'boolean') byName.set(k, (byName.get(k) || 0) + 1);
      field = [...byName.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    }
    const courierOf = new Map();     // číslo zásielky → { key, label }
    if (field) {
      for (const [n, o] of parcelObj) {
        const v = flat(o).find(([k]) => k === field)?.[1];
        if (v == null || v === '') continue;
        const s = String(v);
        const code = KNOWN.test(s) ? s.match(KNOWN)[1].toUpperCase() : courierIds.get(s) || names[s] || null;
        courierOf.set(n, { key: s, label: code || `kuriér č. ${s}`, named: Boolean(code) });
      }
    }
    return { parcelObj, field, courierOf };
  }

  /** Skupiny podľa času (medzera > GAP_MIN minút = nová skupina). */
  function timeGroups(list) {
    const withT = list.filter((r) => r.time != null).sort((a, b) => a.time - b.time);
    const groups = [];
    for (const r of withT) {
      const g = groups[groups.length - 1];
      if (g && r.time - g.to <= GAP_MIN * 60000) { g.items.push(r); g.to = r.time; } else groups.push({ from: r.time, to: r.time, items: [r] });
    }
    return groups;
  }
  const hm = (t) => new Date(t).toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' });

  // ---------------------------------------------------------------- všetky zásielky v zozname (aj tie mimo obrazovky)
  let known = new Map();       // číslo → { number, time, checked }
  let fromServer = false;      // zoznam máme celý zo servera
  /** Políčko so zoznamom, ktoré sa posúva (ak zoznam nie je celý naraz v stránke). */
  function scroller(el) {
    for (let p = el?.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      if (/(auto|scroll|overlay)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 4) return p;
    }
    return null;
  }
  function note(r) {
    const e = known.get(r.number) || { number: r.number, time: null, checked: false };
    if (r.time != null) e.time = r.time;
    e.checked = r.checkbox.checked;
    known.set(r.number, e);
  }
  function refresh(list) {
    const domNums = new Set(list.map((r) => r.number));
    const items = serverList(domNums);
    fromServer = Boolean(items);
    if (items) {
      const next = new Map();
      for (const [n, o] of items) {
        const prev = known.get(n);
        next.set(n, { number: n, time: prev?.time ?? objTime(o), checked: prev?.checked ?? false });
      }
      known = next;
    } else if (!list.length || !scroller(list[0].row)) {
      known = new Map();         // celý zoznam je v stránke
    }
    list.forEach(note);
  }

  /** Posúva zoznam zhora nadol a na každom mieste zavolá visit(); potom ho vráti, kde bol. */
  async function sweep(visit) {
    const first = rows()[0];
    const sc = first ? scroller(first.row) : null;
    if (!sc) { await visit(); return; }
    const start = sc.scrollTop;
    sc.scrollTop = 0; await sleep(STEP_MS);
    for (let i = 0; i < 400; i++) {
      await visit();
      if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2) break;
      const before = sc.scrollTop;
      sc.scrollTop = before + Math.max(30, Math.floor(sc.clientHeight * 0.6));
      await sleep(STEP_MS);
      if (sc.scrollTop <= before) break;
    }
    await visit();
    sc.scrollTop = start; await sleep(STEP_MS);
  }

  // ---------------------------------------------------------------- porovnanie so skenom v Regáli
  let reg = null;              // { inRegal: Map číslo → riadok Regálu, extra: [riadky], at, error }
  let regBusy = false, regKey = '', sweptAll = false;
  const autoDone = new Set();  // čo už rozšírenie samo zaškrtlo (keď to odškrtneš, znova to nezaškrtne)
  const sinceIso = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return new Date(Math.max(d.getTime(), Date.now() - 4 * 3600e3)).toISOString(); };
  // názvy plôch podľa rozloženia účtu (napr. „Pri dverách“ namiesto „Pred stolom“)
  let areaNames = { table: 'Stôl', front: 'Pred stolom', allegro: 'Allegro' };
  chrome.runtime.sendMessage({ type: 'zones' }, (r) => {
    void chrome.runtime.lastError;
    const a = r?.zones?.areas;
    if (a && typeof a === 'object') for (const k of Object.keys(areaNames)) if (typeof a[k] === 'string' && a[k].trim()) areaNames[k] = a[k].trim();
  });
  const placeText = (r) => (!r ? '' : r.location === 'shelf' ? (r.sector || 'polica')
    : r.location in areaNames ? `${areaNames[r.location]}${r.slot ? ` č. ${r.slot}` : ''}` : r.location);
  async function refreshRegal(force = false) {
    if (regBusy || busy || !known.size) return;
    const numbers = [...known.keys()].sort();
    const k = numbers.join(',');
    if (!force && reg && k === regKey && Date.now() - reg.at < 8000) return;
    regBusy = true;
    try {
      const r = await chrome.runtime.sendMessage({ type: 'prijemRegal', numbers, since: sinceIso() });
      if (!r?.ok) throw new Error(r?.error || 'Regál neodpovedá.');
      reg = { inRegal: new Map(Object.entries(r.inRegal || {})), extra: r.recent || [], at: Date.now(), error: null };
      regKey = k;
    } catch (e) {
      reg = { inRegal: reg?.inRegal || new Map(), extra: reg?.extra || [], at: Date.now(), error: String(e.message || e) };
    } finally { regBusy = false; dirty = true; }
    if (!reg.error) autoTick();
  }
  /** Naskenované zásielky zo zoznamu sa samy zaškrtnú (každá raz). */
  async function autoTick() {
    if (busy || !reg || reg.error) return;
    if (!fromServer && !sweptAll && known.size && scroller(rows()[0]?.row)) {
      // bez zoznamu zo servera najprv prejdem celý zoznam, aby som poznal všetky riadky
      busy = true;
      try { known = new Map(); await sweep(async () => rows().forEach(note)); sweptAll = true; } finally { busy = false; }
      refreshRegal(true);
      return;
    }
    const want = [...known.values()].filter((r) => reg.inRegal.has(r.number) && !r.checked && !autoDone.has(r.number)).map((r) => r.number);
    if (!want.length) return;
    want.forEach((n) => autoDone.add(n));
    const target = new Set(want);
    await applyChecks((n) => (target.has(n) ? true : undefined), 'Zaškrtávam naskenované…');
  }
  function scanHtml() {
    if (!known.size) return '';
    if (!reg) return '<div class="scan">Porovnávam s Regálom…</div>';
    if (reg.error) return `<div class="scan bad">Regál: ${esc(reg.error)}${/prihl/i.test(reg.error) ? ' – prihlás sa v ikone rozšírenia.' : ''}</div>`;
    const all = [...known.values()];
    const inR = all.filter((r) => reg.inRegal.has(r.number));
    const miss = all.filter((r) => !reg.inRegal.has(r.number));
    const extra = fromServer || sweptAll ? reg.extra.filter((x) => !known.has(x.tracking_number)) : [];
    const few = (arr, f) => arr.slice(0, 8).map(f).join(', ') + (arr.length > 8 ? ` a ďalšie ${arr.length - 8}` : '');
    if (!inR.length) {
      return `<div class="scan"><div><b>Sken do Regálu:</b> z tohto zoznamu zatiaľ nič.</div>
        <div>Naskenuj zásielky do Regálu (malé skenerom → v Regáli „Načítať zo skenera“, veľké mobilom) – tu sa potom samy zaškrtnú.</div>
        ${extra.length ? `<div class="extra"><b>Naskenované, ale nie sú na zozname (${extra.length}):</b> ${few(extra, (x) => `${esc(x.tracking_number)} (${esc(placeText(x))})`)}</div>` : ''}</div>`;
    }
    return `<div class="scan ${miss.length || extra.length ? 'bad' : 'good'}" data-scan>
      <div><b>Sken do Regálu: ${inR.length} z ${all.length}</b>${miss.length ? '' : ' ✓ všetko naskenované'} – naskenované sa zaškrtnú samy.</div>
      ${miss.length ? `<div class="miss"><b>Chýbajú v Regáli (${miss.length}):</b> ${few(miss, (r) => esc(r.number))} – nenaskenované, alebo ich kuriér nedoniesol. Ostanú nezaškrtnuté.</div>` : ''}
      ${extra.length ? `<div class="extra"><b>Naskenované, ale nie sú na zozname (${extra.length}):</b> ${few(extra, (x) => `${esc(x.tracking_number)} (${esc(placeText(x))})`)} – preklep pri skene, alebo sem nepatria.</div>` : ''}
      <span class="btn" data-scan-only title="Zaškrtne naskenované a odškrtne ostatné">Zaškrtnúť presne naskenované</span></div>`;
  }

  // ---------------------------------------------------------------- heslo kuriéra v okne „Potvrdenie zásielok od kuriéra“
  // heslá kuriérov sa NEPAMÄTAJÚ ani nevypĺňajú (heslo vždy píše človek) – staré uložené heslá zmažeme
  chrome.storage.local.remove('courierPasswords').catch(() => {});
  const MODAL_RE = /potvrdenie\s+z[aá]sielok\s+od\s+kuri[eé]ra/i;
  const visibleEl = (el) => el && el.getClientRects().length > 0;
  function courierModal() {
    const cands = [...document.querySelectorAll('[role="dialog"], mat-dialog-container, .mat-dialog-container, .mat-mdc-dialog-container, .cdk-overlay-pane, .modal')];
    const m = cands.find((el) => visibleEl(el) && MODAL_RE.test(el.innerText || ''));
    if (!m) return null;
    const pw = [...m.querySelectorAll('input')].find((i) => visibleEl(i) && (i.type === 'password'
      || /heslo/i.test(`${i.placeholder || ''} ${i.getAttribute('aria-label') || ''} ${i.name || ''} ${i.id || ''} ${i.closest('mat-form-field, .mat-mdc-form-field, label')?.innerText || ''}`)));
    const sel = m.querySelector('select');
    const ms = sel ? null : m.querySelector('mat-select, .mat-select, .mat-mdc-select, [role="combobox"]');
    const courier = String(sel ? sel.selectedOptions[0]?.textContent || '' : ms?.innerText || '').replace(/\s+/g, ' ').trim();
    const confirm = [...m.querySelectorAll('button, [role="button"]')].find((b) => /potvrdi/i.test(b.innerText || ''));
    return { m, pw, courier, confirm };
  }
  const courierChosen = (t) => /\d{8,}|\s-\s/.test(t);
  const courierKey = (t) => t.match(/\b(\d{8,})\b/)?.[1] || t.toUpperCase();
  const courierName = (t) => t.match(/-\s*([A-Z0-9]{3,})\s*$/i)?.[1]?.toUpperCase() || t;
  const pwSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  function setVal(inp, v) {
    pwSetter.call(inp, v);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const PAIR_RE = /\b(\d{8,})\s*-\s*([A-Z0-9]{3,})\b/g;   // „70303200040555 - JUDINY“ v zozname kuriérov
  function learnFromModal(cm) {
    const texts = [cm.courier, ...[...cm.m.querySelectorAll('option')].map((o) => o.textContent || ''),
      ...[...document.querySelectorAll('mat-option, .mat-option, .mat-mdc-option, [role="option"]')].map((o) => o.textContent || '')];
    for (const t of texts) for (const [, id, name] of String(t).matchAll(PAIR_RE)) learnName(id, name);
  }
  // z okna výberu kuriéra si berieme iba mená kuriérov (nie heslo)
  setInterval(() => { if (!onPage()) return; const cm = courierModal(); if (cm) learnFromModal(cm); }, 400);

  // ---------------------------------------------------------------- záznam príjmu do denného prehľadu
  let pendingReceipt = null;
  try {
    const p = JSON.parse(sessionStorage.getItem('regal-receipt') || 'null');
    if (p && Date.now() - p.at < 90000) pendingReceipt = p;
  } catch { /* nevadí */ }
  document.addEventListener('click', (e) => {
    if (!onPage()) return;
    const cm = courierModal();
    if (!cm?.confirm || !cm.confirm.contains(e.target)) return;
    const chosen = courierChosen(cm.courier);
    rows().forEach(note);                 // zaškrtnutie tesne pred „Potvrdiť“ (posledná kontrola mohla byť skôr)
    const all = [...known.values()];
    const numbers = all.filter((r) => r.checked).map((r) => r.number);
    if (!numbers.length) return;
    const ok = reg && !reg.error;
    pendingReceipt = {
      at: Date.now(), courier: chosen ? courierName(cm.courier) : (cm.courier || ''), numbers,
      missing: ok ? all.filter((r) => !reg.inRegal.has(r.number)).map((r) => r.number) : [],
      extra: ok && (fromServer || sweptAll) ? reg.extra.filter((x) => !known.has(x.tracking_number)).map((x) => x.tracking_number) : [],
    };
    try { sessionStorage.setItem('regal-receipt', JSON.stringify(pendingReceipt)); } catch { /* nevadí */ }
  }, true);
  /** Príjem prešiel, keď okno zmizlo a prijaté zásielky už nie sú v zozname. */
  function checkReceipt() {
    const p = pendingReceipt;
    if (!p) return;
    const drop = () => { pendingReceipt = null; try { sessionStorage.removeItem('regal-receipt'); } catch { /* nevadí */ } };
    if (Date.now() - p.at > 90000) { drop(); return; }
    if (Date.now() - p.at < 1500 || courierModal()) return;
    const still = p.numbers.filter((n) => known.has(n)).length;
    const okMsg = /[úu]spe[sš]n\S*\s+(boli\s+)?prijat|boli\s+(úspešne\s+)?prijat/i.test(document.body?.innerText || '');
    if (still > p.numbers.length * 0.2 && !okMsg) return;
    drop();
    chrome.runtime.sendMessage({ type: 'logEvent', kind: 'receipt', site: 'sps', data: { courier: p.courier, numbers: p.numbers, missing: p.missing, extra: p.extra } }).catch(() => {});
  }

  // ---------------------------------------------------------------- tlač štítku (keď sa etiketa nedá naskenovať)
  // Tlačidlo pri každej zásielke + „Tlačiť chýbajúce“ pri kuriérovi. Štítok vytlačí okno Regál – tlač štítkov na počítači.
  const printed = new Map();   // číslo → { id, at, done, err }
  const PRINT_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="vertical-align:-3px"><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  let printNote = '';
  async function printOne(number) {
    const prev = printed.get(number);
    printed.set(number, { id: null, at: Date.now(), done: false, err: null });
    paintRowButtons();
    try {
      const r = await chrome.runtime.sendMessage({ type: 'printLabel', number });
      if (!r?.ok) throw new Error(r?.error || 'Regál neodpovedá.');
      printed.set(number, { id: r.id, at: Date.now(), done: false, err: null });
    } catch (e) {
      printed.set(number, { ...(prev || {}), id: null, at: Date.now(), done: false, err: String(e.message || e) });
    }
    paintRowButtons(); dirty = true;
  }
  async function printMany(numbers) {
    for (const n of numbers) await printOne(n);
  }
  async function pollPrinted() {
    const wait = [...printed.entries()].filter(([, p]) => p.id && !p.done);
    if (!wait.length) { printNote = ''; return; }
    try {
      const r = await chrome.runtime.sendMessage({ type: 'printState', ids: wait.map(([, p]) => p.id) });
      if (r?.ok) for (const [n, p] of wait) if (r.state[p.id]) printed.set(n, { ...p, done: true });
    } catch { /* skúsi znova */ }
    const stuck = [...printed.values()].some((p) => p.id && !p.done && Date.now() - p.at > 20000);
    const note = stuck ? 'Štítky čakajú na tlač – je na tomto počítači spustené okno <b>Regál – tlač štítkov</b>?' : '';
    if (note !== printNote) { printNote = note; dirty = true; }
    paintRowButtons();
  }
  setInterval(pollPrinted, 2500);
  function btnState(number) {
    const p = printed.get(number);
    if (!p) return { t: 'Tlačiť štítok', c: '#EEF1F7', b: '#1A2338', title: 'Vytlačiť štítok s kódom (keď sa etiketa nedá naskenovať)' };
    if (p.err) return { t: 'Chyba – znova', c: '#fff', b: '#B4232A', title: p.err };
    if (p.done) return { t: 'Vytlačené ✓', c: '#fff', b: '#17845F', title: 'Štítok je vytlačený – klik = vytlačiť znova' };
    return { t: 'Tlačím…', c: '#16203A', b: '#FFC21A', title: 'Štítok čaká na tlač' };
  }
  /** Tlačidlo „Tlačiť štítok“ do každého riadku zoznamu. */
  function paintRowButtons(list = rows()) {
    for (const r of list) {
      let b = r.row.querySelector(':scope .regal-print-btn');
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.className = 'regal-print-btn';
        // vždy vpravo v riadku (stĺpec Poznámka) – Balíkovo má riadky z na seba položených buniek, tak ho pripneme absolútne
        b.style.cssText = 'all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:8px;'
          + 'position:absolute;right:14px;top:50%;transform:translateY(-50%);z-index:5;'
          + 'font:600 12px "Segoe UI",system-ui,sans-serif;cursor:pointer;border:1.5px solid #33405F;white-space:nowrap;';
        const stop = (e) => { e.stopPropagation(); };
        b.addEventListener('mousedown', stop); b.addEventListener('pointerdown', stop);
        b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); printOne(b.dataset.number); });
        // do tabuľky (tr) patrí tlačidlo do poslednej bunky, inak priamo do riadku
        const cell = r.row.tagName === 'TR' ? (r.row.querySelector(':scope > td:last-child') || r.row) : r.row;
        if (getComputedStyle(cell).position === 'static') cell.style.position = 'relative';
        cell.append(b);
      }
      const st = btnState(r.number);
      b.dataset.number = r.number;
      const html = `${PRINT_ICON}<span>${st.t}</span>`;
      if (b.innerHTML !== html) b.innerHTML = html;
      b.style.color = st.c; b.style.background = st.b; b.title = `${st.title} · ${r.number}`;
    }
  }

  // ---------------------------------------------------------------- panel
  const host = document.createElement('div');
  host.id = 'regal-prijem-host';
  host.style.cssText = 'all: initial; position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 2147483645;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
  <style>
    * { box-sizing: border-box; font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; }
    .card { background: #141C2F; color: #EEF1F7; border-radius: 16px; box-shadow: 0 22px 48px -18px rgba(0,0,0,.75), 0 0 0 1px #26314D; overflow: hidden; }
    .head { display: flex; align-items: center; gap: 8px; padding: 8px 12px; background: #0B1120; color: #EEF1F7; box-shadow: inset 0 -1px 0 #26314D; cursor: pointer; user-select: none; font-size: 13px; }
    .head b { font-size: 13px; letter-spacing: .02em; }
    .head button { all: unset; cursor: pointer; width: 24px; height: 24px; text-align: center; line-height: 24px; border-radius: 7px; font-size: 15px; color: #A3ADC4; }
    .head button:hover { background: #1E2740; color: #EEF1F7; }
    .mini .body { display: none; }
    .card { width: 460px; max-width: calc(100vw - 32px); }
    .head span { flex: 1; color: #A3ADC4; } .head span[data-sum] { flex: 0 0 auto; white-space: nowrap; color: #EEF1F7; }
    .body { padding: 10px 12px; display: grid; gap: 8px; max-height: 60vh; overflow: auto; }
    .g { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 10px; background: #1A2338; box-shadow: inset 0 0 0 1px #26314D; }
    .g .t { flex: 1; font-size: 14px; } .g .t b { font-size: 15px; }
    .g .n { font: 800 18px ui-monospace, Consolas, monospace; min-width: 2ch; text-align: right; color: #FFC21A; }
    .btn { all: unset; box-sizing: border-box; cursor: pointer; padding: 6px 10px; border-radius: 9px; font-size: 13px; font-weight: 600; border: 1.5px solid #33405F; background: #1A2338; color: #EEF1F7; }
    .btn:hover { border-color: #7F8AA6; }
    .btn.primary { background: #FFC21A; border-color: #FFC21A; color: #16203A; }
    .busy .btn { opacity: .45; pointer-events: none; }
    .note { font-size: 12.5px; color: #A3ADC4; line-height: 1.4; }
    .ok { color: #4CC79A; font-weight: 600; } .warn { color: #F0A23A; font-weight: 600; }
    .link { cursor: pointer; font-size: 12px; color: #FFC21A; font-weight: 600; text-decoration: underline; }
    .scan { padding: 8px 10px; border-radius: 10px; font-size: 13px; line-height: 1.45; display: grid; gap: 4px; background: #1A2338; box-shadow: inset 0 0 0 1px #26314D; }
    .scan.good { background: rgba(47,167,123,.14); box-shadow: inset 0 0 0 1px #2FA77B; } .scan.bad { background: rgba(255,107,107,.12); box-shadow: inset 0 0 0 1px #FF6B6B; }
    .btn.print { padding: 6px 8px; }
    .scan .miss { color: #FF8A8A; } .scan .extra { color: #F0A23A; } .scan .btn { justify-self: start; margin-top: 2px; }
  </style>
  <div class="card">
    <div class="head" data-toggle><b>Regál</b><span>príjem od kuriéra</span><span data-sum style="flex:0"></span></div>
    <div class="body" data-body></div>
  </div>`;
  const card = root.querySelector('.card');
  const body = root.querySelector('[data-body]');
  const sum = root.querySelector('[data-sum]');
  root.querySelector('[data-toggle]').addEventListener('click', () => card.classList.toggle('mini'));

  let dirty = true, lastKey = '', busy = false, groups = [];
  const COLORS = { JUDINY: '#4F7BFF', JANGAM: '#2FA77B', KURTN7: '#E07A2E' };
  const PALETTE = ['#B286FF', '#FF6B6B', '#2CC4AE', '#F0A23A'];
  const colorOf = (c, i) => COLORS[c?.label] || (i >= 0 ? PALETTE[i % PALETTE.length] : '#5A6478');
  const NONE_KEY = '\u0000bez-skenu';
  const NONE_ROW = '#A0A8B8';                                  // sivý pásik pri zásielkach bez skenu
  const noneLabel = () => noneName || 'bez kuriéra';
  /** Kuriér zásielky: z údajov, inak (keď máme celý zoznam zo servera) „bez skenu“ pod zvoleným menom. */
  const courierFor = (a, n) => a.courierOf.get(n) || (fromServer ? { key: NONE_KEY, label: noneLabel(), named: true, none: true } : null);
  const plural = (n) => (n === 1 ? 'balík' : n > 1 && n < 5 ? 'balíky' : 'balíkov');

  /** Skupiny zo všetkých známych zásielok (podľa kuriéra, inak podľa času). */
  function makeGroups(a) {
    const all = [...known.values()];
    const keys = [...new Set([...a.courierOf.values()].map((c) => c.key))];
    if (fromServer || (a.field && a.courierOf.size)) {
      const by = new Map();
      for (const r of all) {
        const c = courierFor(a, r.number) || { key: '?', label: 'neznámy', named: true };
        // zásielky bez skenu idú do skupiny kuriéra s rovnakým menom (napr. JUDINY)
        const gk = c.none ? ([...by.keys()].find((k) => by.get(k).c.label === c.label && !by.get(k).c.none)
          || [...a.courierOf.values()].find((x) => x.label === c.label)?.key || c.key) : c.key;
        if (!by.has(gk)) by.set(gk, { c: gk === c.key ? c : [...a.courierOf.values()].find((x) => x.key === gk), items: [], none: 0 });
        const g = by.get(gk);
        if (g.c.none && !c.none) g.c = c;
        g.items.push(r);
        if (c.none) g.none++;
      }
      return [...by.values()].map(({ c, items, none }) => {
        const color = colorOf(c, keys.indexOf(c.key));
        const nameLink = c.none
          ? ` <span class="link" data-none title="Pod akým menom dávať zásielky bez skenu">zmeniť</span>`
          : c.key !== '?' ? ` <span class="link" data-name="${esc(c.key)}" title="Zadať / zmeniť meno kuriéra">${c.named ? 'zmeniť' : 'pomenovať'}</span>` : '';
        const extra = c.none ? ' · bez skenu' : none ? ` · <span class="link" data-none title="Pod akým menom dávať zásielky bez skenu">${none} bez skenu</span>` : '';
        return { id: `c:${c.key}`, items, label: `<b style="color:${color}">${esc(c.label)}</b>${nameLink}`, extra };
      });
    }
    const out = timeGroups(all).map((g) => ({ id: `t:${g.items[0].number}`, items: g.items, label: `<b>${hm(g.from)}${g.to !== g.from ? `–${hm(g.to)}` : ''}</b>`, extra: '' }));
    const noTime = all.filter((r) => r.time == null);
    if (noTime.length) out.push({ id: 't:?', items: noTime, label: '<b>bez času</b>', extra: '' });
    return out;
  }

  /** Zásielky skupiny, ktoré nie sú v Regáli a štítok sa im ešte netlačil. */
  function missingToPrint(g) {
    if (!reg || reg.error) return [];
    return g.items.map((r) => r.number).filter((n) => !reg.inRegal.has(n) && !printed.has(n));
  }

  function tick(force = false) {
    if (busy) return;
    if (!onPage()) { if (host.isConnected) host.remove(); known = new Map(); reg = null; sweptAll = false; autoDone.clear(); return; }
    const list = rows();
    refresh(list);
    const a = analyze(new Set(known.keys()));
    // farebné označenie riadkov podľa kuriéra (riadky, ktoré sú práve v stránke)
    const keys = [...new Set([...a.courierOf.values()].map((c) => c.key))];
    const regOk = reg && !reg.error;
    for (const r of list) {
      const c = courierFor(a, r.number);
      const inR = regOk ? reg.inRegal.get(r.number) : null;
      const shadow = [c ? `inset 5px 0 0 ${c.none ? NONE_ROW : colorOf(c, keys.indexOf(c.key))}` : '',
        regOk ? `inset -7px 0 0 ${inR ? '#17845F' : '#D62E14'}` : ''].filter(Boolean).join(', ');
      if (r.row.style.boxShadow !== shadow) r.row.style.boxShadow = shadow;
      r.row.title = [c ? `Kuriér: ${c.label}${c.none ? ' (bez skenu v Balíkove)' : ''}` : '',
        regOk ? (inR ? `V Regáli: ${placeText(inR)}` : 'V Regáli chýba – nenaskenovaná') : ''].filter(Boolean).join(' · ');
    }
    paintRowButtons(list);
    checkReceipt();
    refreshRegal();
    const key = `${[...known.values()].map((r) => `${r.number}:${r.checked ? 1 : 0}:${r.time}`).join(',')}|${responses.length}|${a.field}|${fromServer}|${noneName}|${JSON.stringify(names)}|${reg?.at}|${printNote}|${[...printed.values()].filter((p) => p.done).length}`;
    if (!force && !dirty && key === lastKey) return;
    dirty = false; lastKey = key;
    if (!host.isConnected) document.documentElement.append(host);
    const all = [...known.values()];
    const checked = all.filter((r) => r.checked).length;
    sum.textContent = all.length ? `zaškrtnuté ${checked} z ${all.length}` : '';
    groups = makeGroups(a);
    let head;
    const noneCount = fromServer ? all.filter((r) => !a.courierOf.has(r.number)).length : 0;
    const noneNote = noneCount ? `<div class="note">Zásielky bez skenu (kuriér pri nich v Balíkove nie je) dávam pod <b>${esc(noneLabel())}</b> – v zozname majú <b>sivý pásik</b>, naskenované majú farbu kuriéra.</div>` : '';
    if (a.field && a.courierOf.size) {
      const unnamed = [...a.courierOf.values()].some((c) => !c.named);
      head = `<div class="note ok">Kuriér je v údajoch Balíkova ✓ – riadky sú farebne označené.</div>${noneNote}
        ${unnamed ? '<div class="note">Pri čísle kuriéra klikni <b>pomenovať</b> a napíš jeho meno alebo kód – zapamätá sa. Alebo klikni Prijať → Zrušiť, rozšírenie si mená skúsi zistiť zo zoznamu kuriérov.</div>' : ''}`;
    } else if (fromServer) {
      head = noneNote;
    } else {
      head = `<div class="note">Zoznam zo servera som nezachytil – skús vľavo v menu znova kliknúť na <b>Príjem od kuriéra</b>. Zatiaľ sú skupiny podľa času (medzera viac ako ${GAP_MIN} min = iný kuriér).</div>`;
    }
    body.innerHTML = `${scanHtml()}${head}
      ${groups.map((g, i) => `<div class="g"><span class="t">${g.label} · ${g.items.length} ${plural(g.items.length)}${g.extra}</span>
        <span class="n">${g.items.filter((r) => r.checked).length}/${g.items.length}</span>
        <span class="btn primary" data-check="${i}">Zaškrtnúť</span><span class="btn" data-uncheck="${i}">Zrušiť</span>${(() => {
          const miss = missingToPrint(g);
          return miss.length ? `<span class="btn print" data-print="${i}" title="Vytlačiť štítky zásielok, ktoré ešte nie sú v Regáli (nenaskenované)">${PRINT_ICON} ${miss.length}</span>` : '';
        })()}</div>`).join('') || '<div class="note">V zozname nie sú žiadne zásielky.</div>'}
      ${printNote ? `<div class="note warn">${printNote}</div>` : ''}
      <div class="note" data-status>Potom klikni <b>Prijať</b>, vyber kuriéra a napíš jeho heslo. Nakoniec <b>Potvrdiť</b>.</div>`;
    body.querySelector('[data-scan-only]')?.addEventListener('click', () => {
      if (!reg || reg.error) return;
      applyChecks((n) => reg.inRegal.has(n), 'Zaškrtávam naskenované…');
    });
    body.querySelectorAll('[data-name]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.name;
      const v = prompt(`Ako sa volá kuriér č. ${id}? (meno alebo kód, napr. z Balíkova)`, names[id] || '');
      if (v == null) return;
      const n = v.trim().toUpperCase().slice(0, 20);
      if (n) names[id] = n; else delete names[id];
      syncNames();
      tick(true);
    }));
    body.querySelectorAll('[data-none]').forEach((b) => b.addEventListener('click', () => {
      const v = prompt('Pod akým menom dávať zásielky bez skenu (kuriér pri nich v Balíkove nie je)?', noneName);
      if (v == null) return;
      noneName = v.trim().toUpperCase().slice(0, 20);
      syncNames();
      tick(true);
    }));
    body.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => {
      const g = groups[+b.dataset.print];
      if (g) printMany(missingToPrint(g));
    }));
    body.querySelectorAll('[data-check]').forEach((b) => b.addEventListener('click', () => setGroup(groups[+b.dataset.check], true)));
    body.querySelectorAll('[data-uncheck]').forEach((b) => b.addEventListener('click', () => setGroup(groups[+b.dataset.uncheck], false)));
  }

  /**
   * Prejde zoznam (aj riadky, ku ktorým treba posunúť) a nastaví políčka: want(číslo) → true / false / undefined (nechať).
   * Zásielky, ku ktorým sa nedalo dostať, ostanú, ako boli.
   */
  async function applyChecks(want, msg = 'Zaškrtávam…') {
    if (busy) return;
    busy = true;
    card.classList.add('busy');
    const st = body.querySelector('[data-status]');
    if (st) st.innerHTML = `<span class="warn">${esc(msg)} Zoznam sa sám posúva, chvíľu počkaj.</span>`;
    try {
      const clicked = new Set();
      await sweep(async () => {
        for (let k = 0; k < 150; k++) {
          const r = rows().find((x) => { const w = want(x.number); return w !== undefined && x.checkbox.checked !== w && !clicked.has(x.number); });
          if (!r) break;
          clicked.add(r.number);
          r.checkbox.click();
          await sleep(20);
        }
        rows().forEach(note);
      });
    } finally {
      busy = false;
      card.classList.remove('busy');
      dirty = true;
      tick(true);
    }
  }
  /** Zaškrtne / zruší celú skupinu kuriéra. */
  async function setGroup(g, on) {
    if (!g || busy) return;
    let target = new Set(g.items.map((r) => r.number));
    if (!fromServer) {
      // bez zoznamu zo servera najprv prejdem celý zoznam, aby som poznal všetky riadky a ich čas
      busy = true;
      try {
        const before = known;
        known = new Map();
        await sweep(async () => rows().forEach(note));
        if (!known.size) known = before; else sweptAll = true;
      } finally { busy = false; }
      const a = analyze(new Set(known.keys()));
      const ng = makeGroups(a).find((x) => x.id === g.id) || makeGroups(a).find((x) => x.items.some((r) => target.has(r.number)));
      if (ng) target = new Set(ng.items.map((r) => r.number));
    }
    await applyChecks((n) => (target.has(n) ? on : undefined), on ? 'Zaškrtávam…' : 'Ruším…');
  }
  setInterval(() => tick(), 1200);
  setTimeout(() => tick(true), 500);
})();
