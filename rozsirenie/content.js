// Regál – rozšírenie: okienko vpravo dole na stránke Balíkova.
// Keď sa na stránke objaví „Číslo zásielky“ (po zadaní PIN), vyhľadá ju v Regáli a ukáže, kde leží.
(() => {
  if (window.__regalPanel) return;          // skript môže byť vložený viackrát
  window.__regalPanel = true;

  // ---------------------------------------------------------------- rozpoznanie čísla (zhodné s aplikáciou)
  const RULES = [
    /^SK\d[0-9A-Z]{15}$/, /^Z\d{10}$/, /^[A-Z]{2}\d{9}[A-Z]{2}$/, /^1Z[0-9A-Z]{16}$/,
    /^\d{14}$/, /^\d{11}$/, /^\d{10}$/, /^(JJD|JVGL)[0-9A-Z]{10,30}$/,
  ];
  const normalize = (s) => String(s || '').normalize('NFKC').replace(/[\u200B-\u200F\uFEFF]/g, '').toUpperCase().replace(/[\s\-_.\/\\:#]/g, '');
  const isParcel = (n) => n.length >= 8 && n.length <= 40 && /^[A-Z0-9]+$/.test(n) && RULES.some((r) => r.test(n));
  const looseParcel = (n) => n.length >= 8 && n.length <= 40 && /^[A-Z0-9]+$/.test(n) && (n.match(/\d/g) || []).length >= 5;
  const text = (el) => (el?.innerText ?? el?.textContent ?? '').trim();
  const LABEL = /^č[ií]slo\s+z[aá]sielky\s*:?$/i;

  const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();

  /** Všetky výskyty platného čísla zásielky na stránke (text aj hodnoty políčok), s prvkom a polohou. */
  function scanNumbers() {
    const out = [];
    const skip = (el) => !el || el.closest?.('#regal-panel-host, script, style, noscript, template');
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const raw = n.textContent;
      if (!raw || raw.length > 400 || !/\d/.test(raw)) continue;
      const el = n.parentElement;
      if (skip(el)) continue;
      const tokens = raw.split(/[\s,;|()]+/).map(normalize).filter(Boolean);
      const hit = tokens.find(isParcel) || (isParcel(normalize(raw)) ? normalize(raw) : null);
      if (hit) out.push({ number: hit, el });
    }
    for (const inp of document.querySelectorAll('input, textarea')) {
      if (skip(inp) || inp.type === 'password' || inp.type === 'hidden') continue;
      const v = normalize(inp.value);
      if (isParcel(v)) out.push({ number: v, el: inp });
    }
    return out;
  }

  function findLabels() {
    const labels = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    for (let el = w.nextNode(); el && labels.length < 6; el = w.nextNode()) {
      if (el.closest('#regal-panel-host')) continue;
      if (LABEL.test(ownText(el)) || (el.childElementCount === 0 && LABEL.test(text(el)))) labels.push(el);
    }
    return labels;
  }

  function candidatesNear(label) {
    const out = [];
    const push = (s) => { if (s) out.push(s); };
    push(text(label.nextElementSibling));
    push(text(label.parentElement?.nextElementSibling));
    push(text(label.parentElement?.parentElement?.nextElementSibling));
    const row = label.closest('tr') || label.parentElement?.parentElement || label.parentElement;
    if (row) push(text(row).replace(text(label), ''));
    const input = row?.querySelector?.('input, textarea');
    if (input?.value) push(input.value);
    return out;
  }

  const cellText = (el) => {
    if (!el) return '';
    const vals = [...(el.querySelectorAll?.('input, textarea') || [])].map((i) => i.value).filter(Boolean);
    return [text(el), ...vals].join(' ');
  };
  const pick = (raw, loose) => {
    const tokens = String(raw || '').split(/[\s,;|]+/).map(normalize).filter(Boolean);
    return tokens.find(isParcel) || (loose && tokens.length === 1 && looseParcel(tokens[0]) ? tokens[0] : null);
  };
  const isLabelText = (s) => LABEL.test(String(s || '').replace(/\s+/g, ' ').trim());

  function findNumber() {
    // 0) tabuľka: bunka hneď za bunkou „Číslo zásielky“ (tak je to na stránke Balíkova)
    for (const row of document.querySelectorAll('tr, [role="row"]')) {
      const cells = [...row.querySelectorAll('th, td, [role="cell"], [role="gridcell"], [role="rowheader"]')];
      for (let i = 0; i < cells.length - 1; i++) {
        if (isLabelText(text(cells[i]))) { const n = pick(cellText(cells[i + 1]), true); if (n) return n; }
      }
    }
    const labels = findLabels();
    // 1) hodnota pri štítku „Číslo zásielky“ (v DOM vedľa neho)
    for (const label of labels) {
      for (const raw of candidatesNear(label)) {
        const tokens = raw.split(/[\s,;|]+/).map(normalize).filter(Boolean);
        const strict = tokens.find(isParcel);
        if (strict) return strict;
        if (tokens.length === 1 && looseParcel(tokens[0])) return tokens[0];
      }
    }
    // 1b) text stránky po riadkoch: riadok „Číslo zásielky …“ alebo riadok hneď za ním
    const lines = (document.body.innerText || '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^č[ií]slo\s+z[aá]sielky\s*[:\-–]?\s*(.*)$/i);
      if (!m) continue;
      const same = pick(m[1], true);
      if (same) return same;
      for (const next of lines.slice(i + 1, i + 3)) {
        if (/^(meno|hodnota|vybra|centov|pozn[aá]mka|pr[ií]jemca|odosielate)/i.test(next)) break;
        const n = pick(next, true);
        if (n) return n;
      }
    }
    const all = scanNumbers();
    const unique = [...new Set(all.map((x) => x.number))];
    if (!unique.length) return null;
    // 2) číslo v tom istom riadku ako štítok (podľa polohy na obrazovke – nezávisí od štruktúry stránky)
    for (const label of labels) {
      const lr = label.getBoundingClientRect();
      if (!lr.height) continue;
      const cy = lr.top + lr.height / 2;
      const inRow = all.filter((x) => {
        const r = x.el.getBoundingClientRect();
        return r.height && Math.abs(r.top + r.height / 2 - cy) <= Math.max(14, lr.height) && r.left >= lr.left;
      });
      if (inRow.length) return inRow[0].number;
    }
    // 3) na stránke je práve jedno platné číslo zásielky
    return unique.length === 1 ? unique[0] : null;
  }


  // ---------------------------------------------------------------- pomocné funkcie pre prvky stránky Balíkova
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const isTextInput = (i) => i.tagName === 'TEXTAREA' || (i.tagName === 'INPUT' && !/^(hidden|checkbox|radio|submit|button|password|file|image|reset)$/i.test(i.type));
  const btnText = (b) => (text(b) || b.value || '').replace(/\s+/g, ' ');
  // stránky, kde okienko nehľadá miesto zásielky (príjem, sklad – je tam veľa čísel naraz)
  const noLookupPage = () => onSubmitPage() || /shipment-inventory/i.test(location.pathname);
  const onSubmitPage = () => /submit-shipment|accept-shipment/i.test(location.pathname) || document.documentElement.dataset.regalPodanie === '1' || document.documentElement.dataset.regalPrijemTest === '1';

  /** Tlačidlá stránky podľa textu (bez ľavého menu a bez nášho okienka). */
  function findButtons(re) {
    return [...document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]')]
      .filter((b) => !b.closest('#regal-panel-host, nav, aside, [role="navigation"]') && re.test(btnText(b)) && visible(b));
  }
  /** Posledné textové políčko pred tlačidlom v tom istom bloku (napr. PIN pred „Zobraziť informácie…“). */
  function inputBefore(btn) {
    for (let a = btn.parentElement, k = 0; a && k < 6; a = a.parentElement, k++) {
      const ins = [...a.querySelectorAll('input, textarea')].filter((i) => isTextInput(i) && (btn.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_PRECEDING));
      if (ins.length) return ins[ins.length - 1];
    }
    return null;
  }
  /** Vpíše hodnotu tak, aby ju zaregistrovala aj aplikácia stránky (React / Angular / Vue). */
  function setValue(inp, v) {
    const proto = inp instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(inp, v);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const SHOW_RE = /zobrazi[tť]\s+inform[aá]cie/i;
  const CONFIRM_RE = /potvrdenie\s+doru[cč]enia/i;
  function pinInput() {
    const b = findButtons(SHOW_RE)[0];
    const i = b && inputBefore(b);
    if (i) return i;
    return [...document.querySelectorAll('input')].find((x) => isTextInput(x) && visible(x)
      && /\bpin\b/i.test([x.name, x.id, x.placeholder, x.getAttribute('aria-label'), ...[...(x.labels || [])].map(text)].join(' '))
      && !/telef|e-?mail/i.test([x.name, x.id, x.placeholder, ...[...(x.labels || [])].map(text)].join(' '))) || null;
  }

  // ---------------------------------------------------------------- zaškrtnutie políčok pri výdaji
  // „Zákazník akceptuje zásielku.“ a „Potvrdiť dobierku“ zaškrtne samo; „Potvrdenie doručenia“ kliká používateľ.
  const BOX_RES = [/z[aá]kazn[ií]k\s+akceptuje\s+z[aá]sielku/i, /potvrdi[tť]\s+dobierku/i];
  function checkboxFor(re) {
    for (const cb of document.querySelectorAll('input[type="checkbox"]')) {
      const lab = [...(cb.labels || [])].map(text).join(' ') || text(cb.closest('label')) || text(cb.parentElement) || cb.getAttribute('aria-label') || '';
      if (re.test(lab) && !cb.disabled && (visible(cb) || visible(cb.closest('label') || cb.parentElement))) return cb;
    }
    return null;
  }
  let boxesFor = null;   // zásielka, pri ktorej sme políčka už zaškrtli (ak ich odškrtneš, znova to neurobíme)
  function autoCheckBoxes() {
    if (!current || boxesFor === current) return;
    const boxes = BOX_RES.map(checkboxFor).filter(Boolean);
    if (!boxes.length) return;
    boxesFor = current;
    for (const cb of boxes) if (!cb.checked) cb.click();
  }

  // ---------------------------------------------------------------- hotovosť (dobierka)
  const AMOUNT_RE = /(\d{1,3}(?:[  .]\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:€|eur\b)/i;
  function parseAmount(s) {
    const m = String(s || '').match(AMOUNT_RE);
    if (!m) return null;
    let v = m[1].replace(/[  ]/g, '');
    v = v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v;
    const n = parseFloat(v);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }
  /** Suma „Vybrať hotovosť od zákazníka“ (inak „Hodnota dobierky“) zo stránky výdaja. */
  function findCash() {
    const lines = (document.body.innerText || '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const grab = (re) => {
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(re);
        if (!m) continue;
        const same = parseAmount(m[1]);
        if (same != null) return same;
        for (const nx of lines.slice(i + 1, i + 3)) {
          const v = parseAmount(nx);
          if (v != null) return v;
          if (/[a-zá-ž]{4,}/i.test(nx)) break;
        }
      }
      return null;
    };
    const c = grab(/^vybra[tť]\s+hotovos[tť](?:\s+od\s+z[aá]kazn[ií]ka)?\s*:?\s*(.*)$/i);
    return c != null ? c : grab(/^hodnota\s+dobierky\s*:?\s*(.*)$/i);
  }
  /** Bežné sumy, ktoré zákazník podá (najbližšie vyššie bankovky / okrúhle sumy). */
  function paidOptions(a) {
    const c = [5, 10, 20, 50, 100].map((s) => Math.ceil(a / s - 1e-9) * s).concat([10, 20, 50, 100, 200, 500]);
    return [...new Set(c.filter((v) => v >= a && v > 0))].sort((x, y) => x - y).slice(0, 4);
  }
  const money = (v) => `${(Number.isInteger(v) ? String(v) : v.toFixed(2)).replace('.', ',')} €`;
  const money2 = (v) => `${v.toFixed(2).replace('.', ',')} €`;
  let cash = null, paid = null, cashFor = null;
  function changeText() {
    if (paid == null) return '<span class="muted">Ťukni, koľko ti zákazník dal.</span>';
    const d = Math.round((paid - cash) * 100) / 100;
    return d >= 0 ? `Vydať: <b>${money2(d)}</b>` : `<span class="err">Chýba ešte: <b>${money2(-d)}</b></span>`;
  }
  function cashHtml() {
    if (!cash) return '';
    const opts = paidOptions(cash);
    return `<div class="cash" data-cash>
      <div class="cash-top"><span>Vybrať hotovosť</span><b>${money2(cash)}</b></div>
      <div class="cash-row"><span class="cash-l">Dal:</span>${opts.map((v) => `<span class="chip${paid === v ? ' on' : ''}" data-paid="${v}">${money(v)}</span>`).join('')}
        <input class="cash-in" data-paid-in inputmode="decimal" placeholder="iná" value="${paid != null && !opts.includes(paid) ? String(paid).replace('.', ',') : ''}"></div>
      <div class="cash-out" data-change>${changeText()}</div>
    </div>`;
  }
  function bindCash() {
    const box = body.querySelector('[data-cash]');
    if (!box) return;
    const out = box.querySelector('[data-change]');
    const inp = box.querySelector('[data-paid-in]');
    box.querySelectorAll('[data-paid]').forEach((el) => el.addEventListener('click', () => {
      paid = Number(el.dataset.paid);
      box.querySelectorAll('[data-paid]').forEach((x) => x.classList.toggle('on', x === el));
      inp.value = ''; out.innerHTML = changeText();
    }));
    inp.addEventListener('input', () => {
      const v = parseFloat(inp.value.replace(/\s/g, '').replace(',', '.'));
      paid = Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
      box.querySelectorAll('[data-paid]').forEach((x) => x.classList.remove('on'));
      out.innerHTML = changeText();
    });
    // Enter v políčku „iná“ = vydať (ako Enter v políčku na heslo); keď chýbajú peniaze, nevydá
    let enterDown = false;
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) enterDown = true; }
    }, true);
    inp.addEventListener('keyup', (e) => {
      e.stopPropagation();
      if (e.key !== 'Enter' || !enterDown) return;
      enterDown = false; e.preventDefault();
      if (paid != null && paid < cash) { out.innerHTML = changeText(); return; }
      inp.blur();
      if (!window.__regalHesloConfirm?.()) out.innerHTML = changeText();
    }, true);
    inp.addEventListener('blur', () => { enterDown = false; });
  }
  function updateCash() {
    autoCheckBoxes();
    const c = current ? findCash() : null;
    const v = c && c > 0 ? c : null;
    if (cashFor !== current) { cashFor = current; paid = null; }
    if (v === cash) return;
    cash = v;
    if (host.isConnected && current) render();
  }

  // ---------------------------------------------------------------- pamäť PIN-ov (iba v tomto počítači, 7 dní)
  const PIN_DAYS = 7, PIN_MAX_AGE = 21 * 864e5;   // bežne sa mažú pri pondelkovej kontrole (staršie ako 7 dní), najneskôr po 3 týždňoch
  let pinList = [];
  let pinCtx = null;          // posledný zadaný PIN – čaká, kým sa ukáže číslo zásielky
  let view = null;            // 'history' = zoznam PIN-ov v okienku
  let pendShown = null;       // nedokončený výdaj, pre ktorý sme už okienko rozbalili
  const freshPins = (l) => (Array.isArray(l) ? l : []).filter((x) => x && x.pin && Date.now() - x.at < PIN_MAX_AGE);
  async function loadPins() { try { pinList = freshPins((await chrome.storage.local.get('pins')).pins); } catch { /* rozšírenie aktualizované */ } return pinList; }
  async function savePins(l) { pinList = freshPins(l).slice(0, 300); try { await chrome.storage.local.set({ pins: pinList }); } catch { /* nevadí */ } }
  async function rememberPin(raw) {
    const pin = String(raw || '').trim();
    if (!/^[A-Za-z0-9]{3,20}$/.test(pin)) return;
    pinCtx = { pin, at: Date.now(), number: null };
    const l = await loadPins();
    const old = l.find((x) => x.pin === pin);
    const rec = { pin, at: Date.now(), number: old?.number || null, status: old?.status === 'delivered' ? 'delivered' : 'shown' };
    await savePins([rec, ...l.filter((x) => x !== old)]);
  }
  async function attachNumber(number) {
    if (!pinCtx || pinCtx.number === number || Date.now() - pinCtx.at > 120000) return;
    pinCtx.number = number;
    const l = await loadPins();
    const r = l.find((x) => x.pin === pinCtx.pin);
    if (r && r.number !== number) { r.number = number; await savePins(l); }
  }
  async function markPin(number, status) {
    const l = await loadPins();
    let changed = false;
    for (const x of l) if (x.number === number && x.status !== status) { x.status = status; changed = true; }
    if (changed) await savePins(l);
  }
  const pendingPin = () => pinList.find((x) => x.status === 'shown' && x.number && Date.now() - x.at < 12 * 3600e3) || null;
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'práve teraz' : m < 60 ? `pred ${m} min` : m < 1440 ? `pred ${Math.floor(m / 60)} h` : new Date(t).toLocaleDateString('sk-SK'); };
  const when = (t) => new Date(t).toLocaleString('sk-SK', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ST = { shown: 'nedokončený', delivered: 'vydaná ✓', dismissed: 'nevydaná' };
  try {
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local' || !ch.pins) return;
      pinList = freshPins(ch.pins.newValue);
      if (!current && host.isConnected) render();
    });
  } catch { /* nevadí */ }

  // ---------------------------------------------------------------- ručne „Vydaná“ (keď Regál výdaj nespracoval sám)
  let notice = null;   // { kind: 'ok' | 'err', text, number, backup, at }
  async function markDeliveredManually(number) {
    const lk = await send({ type: 'lookup', number });
    const backup = lk?.ok ? lk.parcel : null;
    const r = await send({ type: 'release', number });
    if (!r?.ok) { notice = { kind: 'err', text: r?.error || 'Z Regálu sa ju nepodarilo odstrániť.', at: Date.now() }; render(); return; }
    await markPin(number, 'delivered');
    logDelivery(number, null, true);
    const removed = r.result?.status === 'released';
    notice = { kind: 'ok', number, backup: removed ? backup : null, at: Date.now(),
      text: removed ? `${fmt(number)} – vydaná ✓, odstránená z Regálu.` : `${fmt(number)} – vydaná ✓ (v Regáli už nebola).` };
    render();
    setTimeout(() => { if (!current) render(); }, 20500);
  }
  async function undoManual() {
    const n = notice;
    if (!n?.backup) return;
    const r = await send({ type: 'restore', parcel: n.backup });
    if (!r?.ok) { notice = { kind: 'err', text: r?.error || 'Zásielku sa nepodarilo vrátiť.', at: Date.now() }; render(); return; }
    await markPin(n.number, 'shown');
    notice = { kind: 'ok', text: `${fmt(n.number)} – vrátená do Regálu.`, at: Date.now() };
    render();
  }
  const noticeHtml = () => (notice && Date.now() - notice.at < 20000
    ? `<div class="msg ${notice.kind}">${esc(notice.text)}${notice.backup ? ' <span class="link" data-undo-manual>Späť</span>' : ''}</div>` : '');
  const bindNotice = () => root.querySelector('[data-undo-manual]')?.addEventListener('click', undoManual);

  /** „Pokračovať“ / „Použiť“: vpíše PIN a zobrazí zásielku (inde na Balíkove najprv otvorí výdaj). */
  function resumePin(pin) {
    view = null;
    const inp = pinInput(), btn = findButtons(SHOW_RE)[0];
    if (inp && btn) { inp.focus(); setValue(inp, pin); hiddenFor = null; btn.click(); return; }
    if (!isTop) return;
    sessionStorage.setItem('regal-resume-pin', JSON.stringify({ pin, at: Date.now() }));
    location.href = `${location.origin}/shipment-delivery`;
  }
  // ---------------------------------------------------------------- pondelková kontrola PIN-ov (so skladom SPS)
  // Každý pondelok ráno: zásielky, pri ktorých si zadal PIN a ktoré sú ešte v „Aktuálny stav skladu“,
  // ukáže na kontrolu (nezabudol si odkliknúť vydanie?). Po kontrole zmaže PIN-y staršie ako 7 dní.
  let pinCheck = { lastDone: 0 };
  let checkRun = null;           // { since, manual, result }
  // ručná kontrola prežije aj načítanie stránky skladu (otvorené cez menu)
  try { const m = Number(sessionStorage.getItem('regal-check-manual') || 0); if (m && Date.now() - m < 120000) checkRun = { manual: true }; } catch { /* nevadí */ }
  const recentJson = [];         // posledné JSON odpovede stránky (od sondy)
  const sondaIds = new Set();
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data?.__regalSonda) return;
    if (e.data.id != null) { if (sondaIds.has(e.data.id)) return; sondaIds.add(e.data.id); }
    recentJson.push({ at: Date.now(), data: e.data.data });
    if (recentJson.length > 15) recentJson.shift();
  });
  // údaje, ktoré stránka načítala skôr, než sa rozšírenie spustilo
  if (window.top === window) { try { window.postMessage({ __regalSondaReplay: true }, location.origin); } catch { /* nevadí */ } }
  function lastMondayMorning() {
    const d = new Date();
    d.setHours(5, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    if (d.getTime() > Date.now()) d.setDate(d.getDate() - 7);
    return d.getTime();
  }
  const checkCandidates = () => pinList.filter((x) => x.number && x.status !== 'dismissed');
  // automatická pondelková kontrola je vypnutá – kontrola sa spúšťa ručne v okne „Na vrátenie“ na Aktuálnom stave skladu
  const checkDue = () => false && pinCheck.lastDone < lastMondayMorning() && checkCandidates().length > 0;
  async function loadCheck() { try { pinCheck = (await chrome.storage.local.get('pinCheck')).pinCheck || { lastDone: 0 }; } catch { /* nevadí */ } }
  async function finishCheck(keepNumbers = []) {
    pinCheck = { lastDone: Date.now() };
    try { await chrome.storage.local.set({ pinCheck }); } catch { /* nevadí */ }
    const keep = new Set(keepNumbers);
    const l = await loadPins();
    await savePins(l.filter((x) => Date.now() - x.at < PIN_DAYS * 864e5 || keep.has(x.number)));
  }
  const STOCK_TITLE = /^aktu[aá]lny\s+stav\s+skladu$/i;
  function isStockPage() {
    if (/stock|inventory|warehouse|sklad/i.test(location.pathname)) return true;
    for (const el of document.querySelectorAll('h1, h2, h3, h4, h5, h6, span, div, p')) {
      if (el.childElementCount || !STOCK_TITLE.test(text(el))) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.left > 240 && !el.closest('nav, aside, #regal-panel-host')) return true;   // nadpis stránky, nie položka v menu
    }
    return false;
  }
  function openStockPage() {
    const el = [...document.querySelectorAll('a, button, li, span, div, [role="button"]')]
      .find((x) => !x.closest('#regal-panel-host') && STOCK_TITLE.test(text(x)) && visible(x) && x.getBoundingClientRect().left < 240);
    if (!el) return false;
    (el.closest('a, button, [role="button"], li') || el).click();
    return true;
  }
  function walkVals(v, fn, d = 0) {
    if (d > 9 || v == null) return;
    if (typeof v === 'string') { fn(v); return; }
    if (Array.isArray(v)) { v.forEach((x) => walkVals(x, fn, d + 1)); return; }
    if (typeof v === 'object') for (const x of Object.values(v)) walkVals(x, fn, d + 1);
  }
  /** Zásielky na výdaj, ktoré sú v sklade SPS (tabuľka aj údaje stránky) – bez „Podaných“ (odosielané zákazníkmi). */
  const SENT = /\bpodan[ýáy]/i;
  function walkObjs(v, fn, d = 0) {
    if (d > 9 || v == null || typeof v !== 'object') return;
    if (Array.isArray(v)) { v.forEach((x) => walkObjs(x, fn, d + 1)); return; }
    fn(v);
    for (const x of Object.values(v)) walkObjs(x, fn, d + 1);
  }
  function stockNumbers(since) {
    const set = new Set();
    for (const { number, el } of scanNumbers()) {
      const row = el.closest('tr, [role="row"]') || el.parentElement?.parentElement;
      if (row && SENT.test(text(row))) continue;
      set.add(number);
    }
    for (const r of recentJson) {
      if (r.at < since) continue;
      walkObjs(r.data, (o) => {
        const vals = Object.values(o).filter((x) => typeof x === 'string');
        const nums = vals.map(normalize).filter(isParcel);
        if (!nums.length) return;
        const status = [JSON.stringify(o.status ?? o.state ?? o.stav ?? ''), ...vals].join(' ');
        if (SENT.test(status)) return;
        for (const n of nums) set.add(n);
      });
    }
    return set;
  }
  // ---------------------------------------------------------------- lehota uloženia (Aktuálny stav skladu)
  // Pri zásielke je číslo dní do konca lehoty, záporné = po lehote. Pošleme ho do Regálu (ukáže „Na vrátenie“).
  const EXP_KEY = /expir|lehot|dn[íi]\b|days?|zost[aá]v|remain|deadline|storage|ulo[žz]/i;
  // Balíkovo: „-3 (4.12.2026)“ = 3 dni po lehote (dátum konca lehoty); samotné „0“ bez dátumu = lehota nie je známa
  const DAYS_TXT = /^([+\-−–]?)\s*(\d{1,3})\s*(?:d|dn[íi]|dni|deň|dňa|days?)?\.?\s*(?:\(\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})\s*\))?$/i;
  const DAYS_WITH_DATE = /^[+\-−–]?\s*\d{1,3}\s*\(\s*\d{1,2}\.\s*\d{1,2}\.\s*\d{4}\s*\)$/;
  const parseDays = (s) => {
    const m = String(s).trim().match(DAYS_TXT);
    if (!m) return null;
    if (m[3]) return Math.round((Date.UTC(+m[5], m[4] - 1, +m[3]) - todayUtc()) / 864e5);   // podľa dátumu – platí aj o deň neskôr
    const n = (m[1] && m[1] !== '+' ? -1 : 1) * Number(m[2]);
    return n === 0 ? null : n;
  };
  const todayUtc = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  function dateDays(v) {
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    let t = m ? Date.UTC(+m[1], m[2] - 1, +m[3]) : null;
    if (t == null && (m = s.match(/^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})/))) t = Date.UTC(+m[3], m[2] - 1, +m[1]);
    return t == null ? null : Math.round((t - todayUtc()) / 864e5);
  }
  const expDiag = { headers: [], keys: [] };
  function stockExpiry() {
    const out = new Map();
    // 1) tabuľka na stránke: stĺpec podľa nadpisu (alebo triedy bunky), inak bunka so záporným číslom
    for (const { number, el } of scanNumbers()) {
      const row = el.closest('tr, [role="row"], mat-row, .mat-row, .mat-mdc-row');
      if (!row || SENT.test(text(row))) continue;
      const cells = [...row.children];
      const table = row.closest('table, [role="grid"], [role="table"], mat-table, .mat-table, .mat-mdc-table');
      const heads = table ? [...table.querySelectorAll('th, [role="columnheader"], mat-header-cell, .mat-header-cell, .mat-mdc-header-cell')].map(text) : [];
      if (heads.length && !expDiag.headers.length) expDiag.headers = heads.slice(0, 20);
      let d = null;
      for (const c of cells) { const t = text(c); if (DAYS_WITH_DATE.test(t)) { d = parseDays(t); break; } }
      const hi = heads.findIndex((h) => EXP_KEY.test(h) && !/podan|pridan|prijat/i.test(h));
      if (d == null && hi >= 0 && cells[hi]) d = parseDays(text(cells[hi])) ?? dateDays(text(cells[hi]));
      if (d == null) for (const c of cells) if (EXP_KEY.test(c.className || '')) { d = parseDays(text(c)); if (d != null) break; }
      if (d == null) for (const c of cells) { const s = text(c); if (/^[\-−–]\d{1,3}$/.test(s)) { d = parseDays(s); break; } }
      if (d != null) out.set(number, d);
    }
    // 2) údaje stránky (JSON), keď tabuľka lehotu neukazuje
    for (const r of recentJson) {
      walkObjs(r.data, (o) => {
        const vals = Object.values(o).filter((x) => typeof x === 'string');
        const nums = vals.map(normalize).filter(isParcel);
        if (!nums.length) return;
        if (!expDiag.keys.length) expDiag.keys = Object.keys(o).slice(0, 40);
        let d = null;
        for (const [k, v] of Object.entries(o)) {
          if (!EXP_KEY.test(k) || /created|insert|accept|prijat|podan/i.test(k)) continue;
          if (typeof v === 'number' && Number.isInteger(v) && v !== 0 && Math.abs(v) < 400 && /day|dn|remain|zost/i.test(k)) { d = v; break; }   // 0 = lehota neznáma
          if (typeof v === 'string') { d = dateDays(v) ?? (/day|dn|remain|zost/i.test(k) ? parseDays(v) : null); if (d != null) break; }
        }
        if (d != null) for (const n of nums) if (!out.has(n)) out.set(n, d);
      });
    }
    return out;
  }
  let expSent = { sig: '', at: 0 };
  const expAcc = new Map();   // zoznam na Balíkove drží v stránke len viditeľné riadky → zbierame počas posúvania
  async function maybeSendExpiry() {
    if (!isTop || !isStockPage()) return;
    for (const [n, d] of stockExpiry()) expAcc.set(n, d);
    const items = [...expAcc].map(([n, d]) => ({ n, d }));
    const sig = JSON.stringify(items);
    if (sig === expSent.sig && Date.now() - expSent.at < 10 * 60e3) return;
    if (!items.length && Date.now() - expSent.at < 60e3) return;
    expSent = { sig, at: Date.now() };
    const info = { at: Date.now(), found: items.length, expired: items.filter((x) => x.d < 0).length, headers: expDiag.headers, keys: expDiag.keys };
    if (items.length) {
      const r = await send({ type: 'setExpiry', items });
      info.updated = r?.ok ? r.updated : null;
      info.error = r?.ok ? null : r?.error || null;
    }
    try { await chrome.storage.local.set({ expiryInfo: info }); } catch { /* nevadí */ }
  }
  setInterval(() => { if (document.visibilityState === 'visible') maybeSendExpiry(); }, 4000);

  // ---------------------------------------------------------------- okno „Na vrátenie“ na stránke Aktuálny stav skladu
  // expirované zásielky (mínus dni) v poradí ako na Balíkove a kde presne ležia podľa Regálu
  const retDone = {};                // číslo → { backup } po „Odstrániť“ (alebo { err })
  let retHost = null, retRoot = null, retSig = '', retPlaces = {}, retHidden = sessionStorage.getItem('regal-ret-hidden') === '1', retMini = false;
  const retPlace = (r) => {
    if (!r) return { cls: 'none', big: '?', txt: 'nie je v Regáli' };
    if (r.location === 'shelf') return { cls: 'shelf', big: r.sector || '?', txt: 'polica' };
    if (r.location === 'table') return { cls: 'table', big: r.slot ? `${r.slot}` : 'S', txt: r.slot ? `stôl · č. ${r.slot}` : 'stôl' };
    if (r.location === 'front') return { cls: 'front', big: r.slot ? `${r.slot}` : 'Z', txt: r.slot ? `pred stolom · č. ${r.slot}` : 'pred stolom' };
    if (r.location === 'allegro') return { cls: 'allegro', big: 'AL', txt: 'Allegro polica' };
    return { cls: 'none', big: '?', txt: r.location || '' };
  };
  function retEnsure() {
    if (retHost) return;
    retHost = document.createElement('div');
    retHost.id = 'regal-vratenie-host';
    retHost.style.cssText = 'all: initial; position: fixed; z-index: 2147483645; right: 16px; bottom: 16px;';
    retRoot = retHost.attachShadow({ mode: 'open' });
    retRoot.innerHTML = `<style>
      * { box-sizing: border-box; font-family: 'Segoe UI', system-ui, sans-serif; }
      .card { width: 380px; max-height: min(70vh, 560px); display: flex; flex-direction: column; background: #0B1120; color: #EEF1F7; border-radius: 14px; overflow: hidden;
        box-shadow: 0 18px 40px -14px rgba(0,0,0,.75), 0 0 0 1px #26314D; }
      .head { display: flex; align-items: center; gap: 8px; padding: 9px 10px 9px 12px; border-bottom: 1px solid #26314D; cursor: pointer; user-select: none; font-size: 13px; }
      .head b { font-size: 14px; } .cnt { background: #E5484D; color: #fff; border-radius: 99px; padding: 1px 8px; font-weight: 800; font-size: 12.5px; }
      .sp { flex: 1; } .x { color: #7F8AA6; font-size: 16px; padding: 0 4px; cursor: pointer; } .x:hover { color: #fff; }
      .list { overflow: auto; padding: 4px 0; }
      .r { display: flex; align-items: center; gap: 10px; padding: 6px 12px; border-bottom: 1px solid #162039; }
      .r:last-child { border-bottom: 0; }
      .i { width: 20px; color: #7F8AA6; font-size: 12px; text-align: right; }
      .pl { min-width: 46px; height: 34px; padding: 0 6px; border-radius: 8px; display: grid; place-items: center; font: 800 17px ui-monospace, Consolas, monospace; }
      .pl.shelf { background: #FFC21A; color: #16203A; } .pl.table { background: #C8935A; color: #16203A; } .pl.front { background: #8A6A4A; color: #fff; }
      .pl.allegro { background: #7C5CFF; color: #fff; } .pl.none { background: #26314D; color: #A3ADC4; }
      .n { flex: 1; min-width: 0; } .n .num { display: flex; align-items: baseline; font-size: 12px; color: #A3ADC4; white-space: nowrap; }
      .n .num .pre { overflow: hidden; text-overflow: ellipsis; min-width: 0; } .n .num b { flex: 0 0 auto; }
      .n .num b { font: 800 15px ui-monospace, Consolas, monospace; color: #EEF1F7; letter-spacing: .03em; }
      .n .w { font-size: 11.5px; color: #7F8AA6; }
      .d { color: #FF8A8A; font-weight: 800; font-size: 13px; white-space: nowrap; }
      .foot { padding: 7px 12px; font-size: 11.5px; color: #7F8AA6; border-top: 1px solid #26314D; }
      .mini .list, .mini .foot, .mini .chk { display: none; }
      .chk { border-top: 1px solid #26314D; padding: 8px 12px; font-size: 12.5px; color: #A3ADC4; max-height: 40vh; overflow: auto; }
      .btn { display: inline-block; padding: 6px 10px; border-radius: 8px; background: #1A2440; color: #EEF1F7; font-weight: 700; font-size: 12.5px; cursor: pointer; border: 1px solid #2C3A5E; }
      .btn:hover { background: #22305A; } .btn.primary { background: #FFC21A; color: #16203A; border-color: #FFC21A; }
      .chk .row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
      .chk .it { padding: 6px 0; border-bottom: 1px solid #162039; } .chk .it:last-child { border-bottom: 0; }
      .chk .ok { color: #4CC79A; font-weight: 700; } .chk .warn { color: #FFC21A; font-weight: 700; }
      .chk .pin { font: 700 13px ui-monospace, Consolas, monospace; color: #EEF1F7; background: #1A2440; padding: 0 5px; border-radius: 4px; }
      .empty { padding: 8px 12px; font-size: 12.5px; color: #4CC79A; }
      .btn.sm { padding: 4px 8px; font-size: 12px; }
      .pl.done { background: #1F5E46; color: #CFF5E4; } .r.gone .num b { color: #7F8AA6; text-decoration: line-through; }
    </style><div class="card"><div class="head" data-tog><b>Na vrátenie</b><span class="cnt" data-cnt>0</span><span class="sp"></span><span class="x" data-min title="Zbaliť / rozbaliť">▾</span><span class="x" data-close title="Skryť">×</span></div>
      <div class="list" data-list></div><div class="foot">Poradie ako v Aktuálnom stave skladu · miesto podľa Regálu</div>
      <div class="chk" data-chk></div></div>`;
    retRoot.querySelector('[data-close]').addEventListener('click', (e) => { e.stopPropagation(); retHidden = true; sessionStorage.setItem('regal-ret-hidden', '1'); retHost.remove(); });
    // „Odstrániť“ pri expirovanej zásielke: vyberie ju z Regálu (pri vrátení / vydaní kuriérovi); „Späť“ ju vráti
    retRoot.querySelector('[data-list]').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rel], [data-undo]');
      if (!b || b.dataset.busy) return;
      b.dataset.busy = '1'; b.textContent = '…';
      if (b.dataset.rel) {
        const n = b.dataset.rel;
        const lk = await send({ type: 'lookup', number: n });
        const r = await send({ type: 'release', number: n });
        if (r?.ok) { retDone[n] = { backup: lk?.ok ? lk.parcel : retPlaces[n] || null }; await markPin(n, 'dismissed'); }
        else retDone[n] = { err: r?.error || 'Nepodarilo sa odstrániť.' };
      } else {
        const n = b.dataset.undo, d = retDone[n];
        const r = d?.backup ? await send({ type: 'restore', parcel: d.backup }) : null;
        if (r?.ok) { delete retDone[n]; retPlaces[n] = d.backup; }
        else retDone[n] = { ...d, err: r?.error || 'Nepodarilo sa vrátiť.' };
      }
      retUpdate(true).catch(() => {});
    });
    retRoot.querySelector('[data-chk]').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const a = b.dataset.act, v = b.dataset.v;
      if (a === 'run') { pinChk = { at: Date.now(), result: null }; }
      else if (a === 'fix') { pinChk = null; resumePin(v); return; }
      else if (a === 'keep') { await markPin(v, 'dismissed'); }
      else if (a === 'done') { await finishCheck((pinChk?.result?.flagged || [])); pinChk = { done: true }; }
      else if (a === 'close') { pinChk = null; }
      retUpdate(true).catch(() => {});
    });
    retRoot.querySelector('[data-tog]').addEventListener('click', () => { retMini = !retMini; retRoot.querySelector('.card').classList.toggle('mini', retMini); retRoot.querySelector('[data-min]').textContent = retMini ? '▸' : '▾'; });
  }
  // ručná kontrola PIN-ov: zásielky, pri ktorých si zadal PIN a ktoré sú stále v sklade SPS (nezabudol si odkliknúť vydanie?)
  let pinChk = null;                 // null | { at, result } | { done: true }
  const stockAcc = new Set();        // čísla na výdaj v sklade – zbierané počas posúvania zoznamu
  let stockSince = 0;
  function chkHtml() {
    if (!pinChk) return `<div class="row" style="margin-top:0"><span class="btn" data-act="run" title="Porovná zásielky, pri ktorých si zadával PIN, so skladom SPS">Kontrola PIN-ov</span></div>`;
    if (pinChk.done) return `<span class="ok">Hotovo ✓ – staré PIN-y zmazané.</span> <div class="row"><span class="btn" data-act="close">Zavrieť</span></div>`;
    const r = pinChk.result;
    if (!r) return 'Porovnávam PIN-y so skladom… (posuň zoznam až dole, nech sa načíta celý)';
    const flagged = r.flagged.map((n) => pinList.find((x) => x.number === n)).filter((x) => x && x.status !== 'dismissed');
    const n = (k, a, b, c) => (k === 1 ? a : k < 5 ? b : c);
    return `<b style="color:#EEF1F7">Kontrola PIN-ov</b> · porovnané ${r.checked} ${n(r.checked, 'zásielka', 'zásielky', 'zásielok')} s PIN-om, v sklade ${r.stock}
      ${flagged.length ? `<div class="warn" style="margin-top:6px">Stále v sklade SPS – vydal si ich?</div>${flagged.map((x) => `<div class="it">
          <div><b style="color:#EEF1F7">${esc(x.number.slice(0, -5))}<span style="color:#FFC21A">${esc(x.number.slice(-5))}</span></b></div>
          <div>${esc(when(x.at))} · PIN <span class="pin">${esc(x.pin)}</span>${x.status === 'delivered' ? ' · potvrdenie sa asi nepodarilo' : ''}</div>
          <div class="row"><span class="btn primary" data-act="fix" data-v="${esc(x.pin)}">Dokončiť výdaj</span><span class="btn" data-act="keep" data-v="${esc(x.number)}">Nevydaná, ostáva</span></div></div>`).join('')}`
        : '<div class="ok" style="margin-top:6px">Všetko sedí ✓ – nič nečaká na odkliknutie.</div>'}
      <div class="row"><span class="btn${flagged.length ? '' : ' primary'}" data-act="done">Hotovo – zmazať staré PIN-y</span><span class="btn" data-act="close">Zavrieť</span></div>`;
  }
  async function retUpdate(force) {
    if (!isTop) return;
    if (!isStockPage()) { retHost?.remove(); stockAcc.clear(); stockSince = 0; return; }
    if (!stockSince) stockSince = Date.now() - 10000;
    for (const n of stockNumbers(stockSince)) stockAcc.add(n);
    for (const [n, d] of stockExpiry()) expAcc.set(n, d);   // lehoty hneď (nečakať na odoslanie do Regálu)
    if (pinChk && !pinChk.done && !pinChk.result && Date.now() - pinChk.at > 2500 && (stockAcc.size || Date.now() - pinChk.at > 12000)) {
      await loadPins();
      const cands = checkCandidates();
      pinChk.result = { stock: stockAcc.size, checked: cands.length, flagged: cands.filter((x) => stockAcc.has(x.number)).map((x) => x.number) };
    }
    if (retHidden) { retHost?.remove(); return; }
    const expired = [...expAcc].filter(([, d]) => d < 0);
    const nums = expired.map(([n]) => n);
    const sig = nums.join(',');
    if (sig !== retSig) {
      retSig = sig;
      const r = await send({ type: 'prijemRegal', numbers: nums });
      if (r?.ok) retPlaces = r.inRegal || {};
    }
    retEnsure();
    retRoot.querySelector('[data-cnt]').textContent = expired.length || (expAcc.size || Date.now() - stockSince >= 20000 ? '0' : '…');
    const chk = chkHtml();
    if (force || retRoot.querySelector('[data-chk]').dataset.sig !== chk) { retRoot.querySelector('[data-chk]').innerHTML = chk; retRoot.querySelector('[data-chk]').dataset.sig = chk; }
    const loading = !expired.length && !expAcc.size && Date.now() - stockSince < 20000;   // zoznam skladu sa ešte načítava
    retRoot.querySelector('[data-list]').innerHTML = loading ? '<div class="empty" style="color:#A3ADC4">Načítavam zásielky zo skladu…</div>'
      : !expired.length ? '<div class="empty">Žiadne zásielky po lehote ✓</div>' : expired.map(([n, d], i) => {
      const done = retDone[n];
      const p = done && !done.err ? { cls: 'done', big: '✓', txt: 'odstránená z Regálu' } : retPlace(retPlaces[n]);
      const act = done && !done.err ? (done.backup ? `<span class="btn sm" data-undo="${esc(n)}" title="Vrátiť zásielku do Regálu na pôvodné miesto">Späť</span>` : '')
        : retPlaces[n] ? `<span class="btn sm" data-rel="${esc(n)}" title="Zásielku som vrátil / vydal – odstrániť ju z Regálu">Odstrániť</span>` : '';
      return `<div class="r${done && !done.err ? ' gone' : ''}"><span class="i">${i + 1}.</span><span class="pl ${p.cls}">${esc(p.big)}</span>
        <span class="n"><div class="num"><span class="pre">${esc(n.slice(0, -5))}</span><b>${esc(n.slice(-5))}</b></div><div class="w">${esc(p.txt)}${done?.err ? ` · <span style="color:#FF8A8A">${esc(done.err)}</span>` : ''}</div></span>
        <span class="d">${d} ${Math.abs(d) === 1 ? 'deň' : Math.abs(d) < 5 ? 'dni' : 'dní'}</span>${act}</div>`;
    }).join('');
    if (!retHost.isConnected) document.documentElement.append(retHost);
  }
  // kým sa zoznam skladu načítava, kontrolujeme často (aby sa nečakalo); potom raz za 2 s
  function retLoop() {
    let busy = false;
    try {
      busy = isTop && !retHidden && isStockPage() && !expAcc.size && Date.now() - (stockSince || Date.now()) < 20000;
      if (document.visibilityState === 'visible') retUpdate().catch(() => {});
    } catch { /* nevadí – ďalší krok */ }
    setTimeout(retLoop, busy ? 400 : 2000);
  }
  setTimeout(retLoop, 300);   // až keď je celý skript načítaný

  function maybeRunCheck() {
    if (!isTop || current || !(checkDue() || checkRun?.manual)) return;
    if (!isStockPage()) return;
    if (!checkRun || !checkRun.since) checkRun = { ...(checkRun || {}), since: Date.now() - 10000, at: Date.now() };
    if (checkRun.result || Date.now() - checkRun.at < 2500) return;
    const stock = stockNumbers(checkRun.since);
    if (!stock.size && Date.now() - checkRun.at < 12000) return;   // údaje sa ešte načítavajú
    const flagged = checkCandidates().filter((x) => stock.has(x.number));
    checkRun.result = { stock: stock.size, checked: checkCandidates().length, flagged: flagged.map((x) => x.number) };
    sessionStorage.removeItem('regal-check-manual');
    view = 'check';
    card.classList.remove('mini'); show(); render();
  }

  function tryResume() {
    let r = null;
    try { r = JSON.parse(sessionStorage.getItem('regal-resume-pin') || 'null'); } catch { /* nevadí */ }
    if (!r || Date.now() - r.at > 60000) { sessionStorage.removeItem('regal-resume-pin'); return true; }
    const inp = pinInput(), btn = findButtons(SHOW_RE)[0];
    if (!inp || !btn) return false;
    sessionStorage.removeItem('regal-resume-pin');
    inp.focus(); setValue(inp, r.pin); btn.click();
    return true;
  }

  // ---------------------------------------------------------------- okienko (Shadow DOM – štýly stránky ho neovplyvnia)
  const host = document.createElement('div');
  host.id = 'regal-panel-host';
  host.style.cssText = 'all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483646;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
  <style>
    :host { all: initial; }
    * { box-sizing: border-box; font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; }
    .card { background: #141C2F; color: #EEF1F7; border-radius: 16px; box-shadow: 0 22px 48px -18px rgba(0,0,0,.75), 0 0 0 1px #26314D; overflow: hidden; }
    .head { display: flex; align-items: center; gap: 8px; padding: 9px 10px 9px 12px; background: #0B1120; color: #EEF1F7; border-bottom: 1px solid #26314D; cursor: pointer; user-select: none; font-size: 13px; }
    .head b { font-size: 13px; letter-spacing: .02em; }
    .head button { all: unset; cursor: pointer; width: 24px; height: 24px; text-align: center; line-height: 24px; border-radius: 7px; font-size: 15px; color: #A3ADC4; }
    .head button:hover { background: #1E2740; color: #EEF1F7; }
    .mini .body { display: none; }
    .card { width: 320px; }
    .head .num { flex: 1; min-width: 0; display: flex; align-items: baseline; justify-content: flex-end; gap: 1px; font-size: 13px; color: #A3ADC4; white-space: nowrap; }
    .head .num .pre { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .head .num .last5 { flex: 0 0 auto; font: 800 19px ui-monospace, Consolas, monospace; letter-spacing: .04em; color: #16203A; background: #FFC21A; border-radius: 6px; padding: 1px 5px; margin-left: 3px; }
    .logo { width: 18px; height: 18px; }
    .body > * { min-width: 0; }
    .body { padding: 12px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; max-height: calc(100vh - 90px); overflow: auto; }
    .place { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border-radius: 12px; color: #16203A;
      border: 5px solid transparent; background: linear-gradient(#FFC21A,#FFC21A) padding-box, repeating-linear-gradient(-45deg,#16203A 0 9px,#FFC21A 9px 18px) border-box; }
    .place.allegro { background: linear-gradient(#B286FF,#B286FF) padding-box, repeating-linear-gradient(-45deg,#16203A 0 9px,#B286FF 9px 18px) border-box; }
    .big { font-size: 38px; font-weight: 800; line-height: .95; letter-spacing: -.01em; }
    .where { font-size: 14px; font-weight: 600; line-height: 1.2; }
    .meta { font-size: 13px; color: #A3ADC4; }
    .note { font-size: 13px; background: #1A2338; border: 1px solid #26314D; padding: 6px 8px; border-radius: 8px; }
    svg.map { width: 100%; height: auto; display: block; background: #0F1729; border-radius: 10px; border: 1px solid #26314D; }
    .msg { font-size: 14px; line-height: 1.4; }
    .msg.err { color: #FF8A8A; } .msg.warn { color: #F0A23A; } .msg.ok { color: #4CC79A; font-weight: 600; }
    .muted { color: #7F8AA6; } .err { color: #FF8A8A; }
    .row { display: flex; gap: 8px; }
    .btn { all: unset; box-sizing: border-box; min-width: 0; cursor: pointer; flex: 1; text-align: center; padding: 9px 10px; border-radius: 10px; font-size: 14px; font-weight: 600; border: 1px solid #33405F; background: #1A2338; color: #EEF1F7; }
    .btn:hover { border-color: #7F8AA6; background: #1E2740; }
    .btn.danger { background: #E5484D; border-color: #E5484D; color: #fff; }
    .btn.primary { background: #FFC21A; border-color: #FFC21A; color: #16203A; }
    .btn.primary:hover { background: #FFCF4A; }
    .btn.sm { flex: 0 0 auto; padding: 5px 9px; font-size: 13px; }
    .btn.pulse { animation: pulse 1s ease-in-out 3; }
    @keyframes pulse { 50% { box-shadow: 0 0 0 5px rgba(229,72,77,.35); } }
    .btn[disabled] { opacity: .5; pointer-events: none; }
    .link { all: unset; cursor: pointer; font-size: 13px; color: #FFC21A; font-weight: 600; }
    .mini { width: auto; max-width: 320px; }
    .cash { border-radius: 12px; background: rgba(47,167,123,.12); border: 1.5px solid #2FA77B; padding: 8px 10px; display: grid; gap: 7px; }
    .cash-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 14px; font-weight: 600; }
    .cash-top b { font-size: 26px; font-weight: 800; color: #FFC21A; }
    .cash-row { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
    .cash-l { font-size: 13px; color: #A3ADC4; }
    .chip { cursor: pointer; padding: 3px 6px; border-radius: 8px; border: 1px solid #33405F; background: #1A2338; color: #EEF1F7; font-size: 14px; font-weight: 700; }
    .chip.on { background: #2FA77B; border-color: #2FA77B; color: #fff; }
    .cash-in { width: 50px; height: 30px; border: 1px solid #33405F; background: #0F1729; color: #EEF1F7; border-radius: 8px; padding: 0 6px; font-size: 14px; }
    .cash-out { font-size: 15px; } .cash-out b { font-size: 22px; font-weight: 800; color: #4CC79A; }
    .pend { border-radius: 12px; background: rgba(255,194,26,.10); border: 1.5px solid #FFC21A; padding: 8px 10px; display: grid; gap: 6px; }
    .pend-h { font-size: 13px; font-weight: 700; color: #FFC21A; }
    .pend-n { font-size: 15px; font-weight: 700; letter-spacing: .02em; }
    .pin { font: 800 18px ui-monospace, Consolas, monospace; letter-spacing: .08em; color: #FFC21A; }
    .hist { display: grid; gap: 4px; max-height: 330px; overflow: auto; }
    .h-row { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 10px; background: #1A2338; border: 1px solid #26314D; }
    .h-info { flex: 1; min-width: 0; }
    .h-n { font-size: 13px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .h-m { font-size: 12px; color: #A3ADC4; }
    .h-btns { display: grid; gap: 4px; }
    .pend .row { gap: 6px; } .pend .row .btn { padding-left: 4px; padding-right: 4px; font-size: 14px; }
    .btn.deliv { border-color: #2FA77B; color: #4CC79A; }
    input::placeholder { color: #7F8AA6; }
  </style>
  <div class="card" part="card">
    <div class="head" data-toggle title="Zbaliť / rozbaliť">
      <svg class="logo" viewBox="0 0 32 32"><rect x="3" y="4" width="26" height="24" rx="3" fill="none" stroke="#fff" stroke-width="2.6"/><path d="M3 13h26M3 21h26M16 4v24" stroke="#fff" stroke-width="2.6"/><rect x="18.5" y="14.8" width="8" height="4.6" rx="1" fill="#FFC21A"/></svg>
      <b>Regál</b><span class="num" data-num></span>
      <button data-close title="Skryť">✕</button>
    </div>
    <div class="body" data-body></div>
  </div>`;
  const card = root.querySelector('.card');
  const body = root.querySelector('[data-body]');
  const numEl = root.querySelector('[data-num]');
  let current = null;        // číslo, ktoré je práve zobrazené
  let state = null;          // výsledok vyhľadania
  let hiddenFor = null;      // používateľ okienko zavrel pre toto číslo
  let releasedTimer = null;

  root.querySelector('[data-toggle]').addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return;
    card.classList.toggle('mini');
    sessionStorage.setItem('regal-mini', card.classList.contains('mini') ? '1' : '0');
  });
  root.querySelector('[data-close]').addEventListener('click', () => {
    if (!current) sessionStorage.setItem('regal-idle-hidden', String(Date.now()));
    hiddenFor = current; host.remove();
  });
  const isTop = window.top === window;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => (/^SK\d[0-9A-Z]{15}$/.test(n) ? `${n.slice(0, 6)} ${n.slice(6, 12)} ${n.slice(12)}` : n.replace(/(.{4})(?=.)/g, '$1 '));
  const send = (msg) => new Promise((resolve) => {
    try { chrome.runtime.sendMessage(msg, (r) => resolve(r || { ok: false, error: chrome.runtime.lastError?.message || 'Rozšírenie neodpovedá.' })); }
    catch (e) { resolve({ ok: false, error: 'Rozšírenie bolo aktualizované – obnov stránku (F5).' }); }
  });

  function show() { if (!host.isConnected) document.documentElement.append(host); }
  // ---------------------------------------------------------------- mini mapa
  const DEFAULT_GROUPS = { A: 4, B: 4, C: 3, D: 4, E: 2, F: 2 };
  // rozloženie účtu (Regál: zones.shelves / zones.areas) – napr. výdajňa s policami S1–S4 a plochou „Pri dverách“
  const groupsOf = (z) => (z?.shelves && typeof z.shelves === 'object' && !Array.isArray(z.shelves) ? z.shelves : DEFAULT_GROUPS);
  const AREA_DEF = { table: ['Stôl', 'Pracovný stôl'], front: ['Pred stolom', 'Na zemi pred stolom'], allegro: ['Allegro', 'Fialová Allegro polica'] };
  const areaShort = (z, k) => (typeof z?.areas?.[k] === 'string' && z.areas[k].trim()) || AREA_DEF[k]?.[0] || k;
  const areaLong = (z, k) => (typeof z?.areas?.[k] === 'string' && z.areas[k].trim()) || AREA_DEF[k]?.[1] || k;
  const lerp = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  const qp = (q, u, v) => lerp(lerp(q[0], q[1], u), lerp(q[3], q[2], u), v);
  const centroid = (p) => [p.reduce((s, x) => s + x[0], 0) / p.length, p.reduce((s, x) => s + x[1], 0) / p.length];
  function sectors(z) {
    const out = [];
    for (const [name, n] of Object.entries(groupsOf(z))) {
      const g = z.groups?.[name]; if (!g?.quad) continue;
      for (let i = 0; i < n; i++) {
        const a = i / n, b = (i + 1) / n;
        let poly = g.dir === 'v' ? [qp(g.quad, 0, a), qp(g.quad, 1, a), qp(g.quad, 1, b), qp(g.quad, 0, b)]
          : [qp(g.quad, a, 0), qp(g.quad, b, 0), qp(g.quad, b, 1), qp(g.quad, a, 1)];
        if (g.tile) { const [cx, cy] = centroid(poly), [w, h] = g.tile; poly = [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]]; }
        else if (g.box) { const xs = poly.map((p) => p[0]); const y0 = (poly[0][1] + poly[1][1]) / 2, y1 = (poly[2][1] + poly[3][1]) / 2; poly = [[Math.min(...xs), y0], [Math.max(...xs), y0], [Math.max(...xs), y1], [Math.min(...xs), y1]]; }
        out.push({ sector: n === 1 ? name : `${name}${g.reverse ? n - i : i + 1}`, poly });
      }
    }
    return out;
  }
  function miniMap(z, p) {
    if (!z?.groups) return '';
    const W = 320, H = 200, pts = (q) => q.map(([x, y]) => `${(x * W).toFixed(1)},${(y * H).toFixed(1)}`).join(' ');
    let s = '';
    // farby ako mapa v Regáli: tmavé police, drevený stôl, dlaždice pred stolom, žltá = hľadané miesto
    const area = (k, fill, stroke, dash, w) => { const g = z.groups[k]; if (g?.quad) s += `<polygon points="${pts(g.quad)}" fill="${fill}" stroke="${stroke}" stroke-width="${w}" ${dash ? 'stroke-dasharray="5 4"' : ''}/>`; };
    area('table', '#8A6A48', p.location === 'table' ? '#FFC21A' : '#5E4630', false, p.location === 'table' ? 3 : 2);
    area('front', '#18213A', p.location === 'front' ? '#FFC21A' : '#33405F', true, p.location === 'front' ? 3 : 1.5);
    area('allegro', p.location === 'allegro' ? '#FFC21A' : '#C9A06A', p.location === 'allegro' ? '#16203A' : '#8A6A40', false, 2);
    for (const d of Array.isArray(z.decor) ? z.decor : []) if (Array.isArray(d?.quad)) s += `<polygon points="${pts(d.quad)}" fill="none" stroke="#5B6786" stroke-width="1.2" stroke-dasharray="5 4"/>`;
    for (const sec of sectors(z)) {
      const on = p.location === 'shelf' && p.sector === sec.sector;
      const [cx, cy] = centroid(sec.poly);
      s += `<polygon points="${pts(sec.poly)}" fill="${on ? '#FFC21A' : '#1E2D5C'}" stroke="${on ? '#16203A' : '#2A3B6E'}" stroke-width="${on ? 2.5 : 1}"/>`;
      s += `<text x="${cx * W}" y="${cy * H + 3.5}" font-size="10" font-weight="700" text-anchor="middle" fill="${on ? '#16203A' : '#B7CCFF'}">${sec.sector}</text>`;
    }
    if ((p.location === 'table' || p.location === 'front') && p.x != null) {
      const ink = p.slot ? (p.location === 'front' ? '#1F4FD8' : '#111') : '#FFC21A';
      s += `<circle cx="${p.x * W}" cy="${p.y * H}" r="${p.slot ? 10 : 7}" fill="${ink}" stroke="#FFC21A" stroke-width="2.5"/>`;
      if (p.slot) s += `<text x="${p.x * W}" y="${p.y * H + 4}" font-size="11" font-weight="800" text-anchor="middle" fill="#fff">${p.slot}</text>`;
    }
    return `<svg class="map" viewBox="0 0 ${W} ${H}" aria-label="Mapa uloženia">${s}</svg>`;
  }


  // ---------------------------------------------------------------- vykreslenie
  const LOC = { shelf: 'Polica, sektor', table: 'Pracovný stôl', front: 'Na zemi pred stolom', allegro: 'Fialová Allegro polica' };

  function historyHtml() {
    const rows = pinList.map((x, i) => `<div class="h-row">
        <div class="h-info"><div class="h-n">${x.number ? esc(fmt(x.number)) : '<i>číslo sa nezobrazilo</i>'}</div>
        <div class="h-m">${esc(when(x.at))} · ${ST[x.status] || ''}</div></div>
        <span class="pin">${esc(x.pin)}</span>
        <span class="h-btns"><span class="btn sm" data-use="${i}" title="Vpísať PIN a zobraziť zásielku">Použiť</span>
        ${x.status === 'shown' && x.number ? `<span class="btn sm deliv" data-deliv="${i}" title="Zásielku si zákazníkovi vydal – označí ju ako vydanú a odstráni z Regálu">Vydaná</span>` : ''}</span></div>`).join('');
    return `${noticeHtml()}<div class="msg"><b>Posledné PIN-y</b> <span class="muted">· iba v tomto počítači</span></div>
      <div class="hist">${rows || '<div class="msg muted">Zatiaľ žiadne.</div>'}</div>
      <div class="row"><span class="btn" data-back>Späť</span><span class="btn" data-check-now title="Porovnať so skladom SPS teraz">Skontrolovať so skladom</span></div>`;
  }

  function render() {
    // posledných 5 znakov zvýraznených – podľa nich sa zásielka najľahšie nájde na štítku
    const headPre = (n) => { let f = fmt(n), k = 0; while (f && k < 5) { if (f.slice(-1) !== ' ') k++; f = f.slice(0, -1); } return f.trimEnd(); };
    if (current) numEl.innerHTML = `<span class="pre">${esc(headPre(current))}</span><b class="last5" title="Posledných 5 znakov čísla zásielky">${esc(current.slice(-5))}</b>`;
    else numEl.textContent = view === 'history' ? 'posledné PIN-y' : view === 'check' ? 'kontrola PIN-ov' : 'čakám na číslo zásielky';
    if (!current) {
      if (view === 'check' && checkRun?.result) {
        const res = checkRun.result;
        const flagged = res.flagged.map((n) => pinList.find((x) => x.number === n)).filter((x) => x && x.status !== 'dismissed');
        body.innerHTML = `<div class="msg"><b>Pondelková kontrola PIN-ov</b></div>
          ${res.stock ? `<div class="msg muted">V sklade SPS som našiel ${res.stock} ${res.stock === 1 ? 'zásielku' : res.stock < 5 ? 'zásielky' : 'zásielok'} na výdaj (bez podaných). Porovnal som ${res.checked} ${res.checked === 1 ? 'zásielku' : res.checked < 5 ? 'zásielky' : 'zásielok'}, pri ktorých si zadával PIN.</div>`
            : '<div class="msg warn">V sklade som nenašiel žiadne zásielky – je stránka načítaná? Skús ju obnoviť (F5).</div>'}
          ${flagged.length ? `<div class="msg warn">Tieto sú stále v sklade SPS – vydal si ich?</div>
            <div class="hist">${flagged.map((x) => `<div class="pend">
              <div class="pend-n">${esc(fmt(x.number))}</div>
              <div class="h-m">${esc(when(x.at))} · PIN <span class="pin">${esc(x.pin)}</span>${x.status === 'delivered' ? ' · potvrdenie sa asi nepodarilo' : ''}</div>
              <div class="row"><span class="btn primary" data-fix="${esc(x.pin)}">Dokončiť výdaj</span><span class="btn" data-keep="${esc(x.number)}">Nevydaná, ostáva</span></div></div>`).join('')}</div>`
            : res.stock ? '<div class="msg ok">Všetko sedí ✓ – nič nečaká na odkliknutie.</div>' : ''}
          <div class="row"><span class="btn${flagged.length ? '' : ' primary'}" data-check-done>Hotovo – zmazať staré PIN-y</span></div>`;
        root.querySelectorAll('[data-fix]').forEach((b) => b.addEventListener('click', () => { view = null; checkRun = null; resumePin(b.dataset.fix); }));
        root.querySelectorAll('[data-keep]').forEach((b) => b.addEventListener('click', async () => { await markPin(b.dataset.keep, 'dismissed'); render(); }));
        root.querySelector('[data-check-done]').addEventListener('click', async () => {
          await finishCheck(flagged.map((x) => x.number));
          view = null; checkRun = null; card.classList.add('mini'); render();
        });
        return;
      }
      if (view === 'history') {
        body.innerHTML = historyHtml();
        root.querySelector('[data-back]').addEventListener('click', () => { view = null; render(); });
        root.querySelector('[data-check-now]').addEventListener('click', () => {
          checkRun = { manual: true }; view = null;
          sessionStorage.setItem('regal-check-manual', String(Date.now()));
          if (!isStockPage() && !openStockPage()) { body.insertAdjacentHTML('afterbegin', '<div class="msg warn">Otvor v menu Balíkova „Aktuálny stav skladu“.</div>'); return; }
          render();
        });
        root.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => resumePin(pinList[Number(b.dataset.use)].pin)));
        root.querySelectorAll('[data-deliv]').forEach((b) => b.addEventListener('click', () => {
          b.textContent = '…'; b.style.pointerEvents = 'none';
          markDeliveredManually(pinList[Number(b.dataset.deliv)].number);
        }));
        bindNotice();
        return;
      }
      const pend = pendingPin();
      const due = (checkDue() && !sessionStorage.getItem('regal-check-later')) || checkRun?.manual;
      const dueHtml = due ? `<div class="pend">
          <div class="pend-h">${checkRun?.manual ? 'Kontrola PIN-ov so skladom' : 'Pondelková kontrola PIN-ov'}</div>
          <div class="msg">${isStockPage() ? 'Porovnávam so skladom…' : 'Otvor Aktuálny stav skladu – porovnám, či si nezabudol odkliknúť nejaké vydanie.'}</div>
          ${isStockPage() ? '' : '<div class="row"><span class="btn primary" data-check-open>Otvoriť sklad</span><span class="btn" data-check-later>Neskôr</span></div>'}
        </div>` : '';
      // nečinný stav: malý pruh = rozšírenie na stránke beží; dá sa aj ručne vyhľadať
      body.innerHTML = `${noticeHtml()}${dueHtml}${pend ? `<div class="pend">
          <div class="pend-h">Nedokončený výdaj · ${esc(ago(pend.at))}</div>
          <div class="pend-n">${esc(fmt(pend.number))}</div>
          <div>PIN <span class="pin">${esc(pend.pin)}</span></div>
          <div class="row"><span class="btn primary" data-resume>Pokračovať</span><span class="btn deliv" data-delivered title="Zásielku si zákazníkovi vydal, len Regál to nezachytil – označí ju ako vydanú a odstráni z Regálu">Vydaná</span><span class="btn" data-dismiss title="Zákazník si zásielku nevzal">Nevydané</span></div>
        </div>` : ''}
        <div class="msg">Po zadaní PIN v Balíkove sa tu ukáže, kde je zásielka uložená.</div>
        <form class="row" data-manual><input data-manual-input placeholder="Číslo zásielky" style="flex:2;min-width:0;padding:8px 10px;border:1px solid #33405F;background:#0F1729;color:#EEF1F7;border-radius:10px;font-size:14px">
        <button class="btn" style="flex:1">Hľadať</button></form>
        ${pinList.length ? `<span class="link" data-hist>Posledné PIN-y (${pinList.length})</span>` : ''}`;
      root.querySelector('[data-manual]').addEventListener('submit', (e) => {
        e.preventDefault();
        const n = normalize(root.querySelector('[data-manual-input]').value);
        if (n.length >= 5) { card.classList.remove('mini'); lookup(n, true); }
      });
      root.querySelector('[data-manual-input]').addEventListener('keydown', (e) => e.stopPropagation(), true);
      root.querySelector('[data-hist]')?.addEventListener('click', () => { view = 'history'; card.classList.remove('mini'); render(); });
      bindNotice();
      root.querySelector('[data-check-open]')?.addEventListener('click', () => {
        if (!openStockPage()) body.insertAdjacentHTML('afterbegin', '<div class="msg warn">Otvor v menu Balíkova „Aktuálny stav skladu“.</div>');
      });
      root.querySelector('[data-check-later]')?.addEventListener('click', () => { sessionStorage.setItem('regal-check-later', '1'); checkRun = null; render(); });
      if (due && !sessionStorage.getItem('regal-check-shown')) { sessionStorage.setItem('regal-check-shown', '1'); card.classList.remove('mini'); }
      if (pend) {
        root.querySelector('[data-resume]').addEventListener('click', () => resumePin(pend.pin));
        root.querySelector('[data-dismiss]').addEventListener('click', () => markPin(pend.number, 'dismissed'));
        root.querySelector('[data-delivered]').addEventListener('click', (e) => {
          e.currentTarget.textContent = 'Odstraňujem…'; e.currentTarget.style.pointerEvents = 'none';
          markDeliveredManually(pend.number);
        });
        const id = `${pend.pin}|${pend.at}`;
        if (pendShown !== id) { pendShown = id; card.classList.remove('mini'); }
      }
      return;
    }
    view = null;
    if (!state) { body.innerHTML = `<div class="msg">Hľadám v Regáli…</div>${cashHtml()}`; bindCash(); return; }
    if (!state.ok) {
      body.innerHTML = `<div class="msg ${state.auth ? 'warn' : 'err'}">${esc(state.error)}</div>
        ${state.auth ? '<div class="msg">Klikni na ikonu Regál vpravo hore v prehliadači a prihlás sa.</div>' : '<div class="row"><span class="btn" data-retry>Skúsiť znova</span></div>'}${cashHtml()}`;
      root.querySelector('[data-retry]')?.addEventListener('click', () => lookup(current, true));
      bindCash();
      return;
    }
    const p = state.parcel;
    const openUrl = `${state.appUrl}?q=${encodeURIComponent(current)}`;
    if (state.released) {
      body.innerHTML = `<div class="msg ${state.auto ? 'ok' : ''}">${state.auto ? 'Vydaná ✓ – automaticky odstránená z Regálu.' : 'Zásielka je odstránená z Regálu.'}</div>
        <div class="row"><span class="btn" data-undo title="Vrátiť zásielku do Regálu na pôvodné miesto">Späť</span></div>`;
      root.querySelector('[data-undo]').addEventListener('click', undoRelease);
      return;
    }
    if (state.ask) {
      body.innerHTML = `<div class="msg">Balíkovo sa po „Potvrdenie doručenia“ obnovilo. <b>Bola zásielka vydaná?</b></div>
        <div class="row"><span class="btn danger" data-release>Áno – odstrániť z Regálu</span><span class="btn" data-no>Nie</span></div>`;
      root.querySelector('[data-release]').addEventListener('click', releaseNow);
      root.querySelector('[data-no]').addEventListener('click', () => { current = null; state = null; cash = null; card.classList.add('mini'); render(); });
      return;
    }
    if (!p) {
      body.innerHTML = `<div class="msg warn">Táto zásielka v Regáli nie je – nemá zaznamenané miesto.</div>${cashHtml()}
        <div class="row"><a class="btn" href="${esc(openUrl)}" target="_blank" rel="noopener">Otvoriť Regál</a></div>`;
      bindCash();
      return;
    }
    const z = state.zones;
    const big = p.location === 'shelf' ? p.sector : p.location === 'allegro' ? 'Allegro' : p.slot ? String(p.slot) : areaShort(z, p.location);
    const shelfN = p.location === 'shelf' ? groupsOf(z)[p.sector] : 0;
    const whereTxt = p.slot && (p.location === 'table' || p.location === 'front')
      ? `${areaLong(z, p.location)} · ${p.location === 'table' ? 'čierne' : 'modré'} číslo na balíku`
      : p.location === 'shelf' ? (shelfN === 1 ? 'Polica' : LOC.shelf) : (p.location in AREA_DEF ? areaLong(z, p.location) : LOC[p.location] || '');
    const bigStyle = p.slot && p.location === 'front' ? ' style="color:#1F4FD8"' : '';   // modrá fixka pred stolom (na žltej karte)
    const relLabel = state.watching ? 'Čakám na potvrdenie…' : state.awaitRelease ? 'Vydaná? Odstrániť z Regálu' : 'Vydaná – odstrániť';
    body.innerHTML = `
      <div class="place${p.location === 'allegro' ? ' allegro' : ''}"><span class="big"${bigStyle}>${esc(big)}</span><span class="where">${esc(whereTxt)}</span></div>
      ${cashHtml()}
      ${miniMap(state.zones, p)}
      <div class="meta">${p.package_type === 'bag' ? 'Sáčok' : 'Krabica'}${p.created_at ? ` · uložená ${new Date(p.created_at).toLocaleString('sk-SK', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}</div>
      ${p.note ? `<div class="note">${esc(p.note)}</div>` : ''}
      <div class="row">
        <span class="btn danger${state.awaitRelease && !state.watching ? ' pulse' : ''}" data-release title="Odstráni zásielku z Regálu (po vydaní zákazníkovi)">${relLabel}</span>
        <a class="btn" href="${esc(openUrl)}" target="_blank" rel="noopener">Otvoriť v Regáli</a>
      </div>`;
    root.querySelector('[data-release]').addEventListener('click', releaseNow);
    bindCash();
  }

  async function lookup(number, force = false) {
    if (!number) return;
    attachNumber(number);
    if (number === current && !force) return;
    current = number;
    state = null;
    if (hiddenFor === number) return;
    hiddenFor = null;
    card.classList.remove('mini');      // nájdená zásielka sa vždy ukáže rozbalená
    updateCash();
    show(); render();
    const r = await send({ type: 'lookup', number });
    if (current !== number) return;     // medzitým sa zobrazila iná zásielka
    state = r;
    render();
  }

  async function doRelease(auto) {
    const number = current, backup = state.parcel;
    const r = await send({ type: 'release', number });
    if (current !== number) return;
    if (!r.ok) { state = { ...state, ok: false, error: r.error }; render(); return; }
    state = { ...state, released: true, auto, backup, awaitRelease: true, watching: false, ask: false };
    markPin(number, 'delivered');
    card.classList.remove('mini'); render();
    clearTimeout(releasedTimer);
    // po chvíli okienko späť do pruhu (ak Balíkovo zásielku zo stránky odstránilo)
    releasedTimer = setTimeout(() => {
      if (current === number && state?.released && findNumber() !== number) { current = null; state = null; cash = null; card.classList.add('mini'); render(); }
    }, 30000);
  }

  async function releaseNow(e) {
    const btn = e.currentTarget;
    if (btn.hasAttribute('disabled')) return;
    btn.setAttribute('disabled', '');
    btn.textContent = 'Odstraňujem…';
    logDelivery(current, cash, true);
    await doRelease(false);
  }

  async function undoRelease() {
    const b = state.backup;
    const r = await send({ type: 'restore', parcel: b });
    if (!r.ok) { state = { ...state, ok: false, error: r.error }; render(); return; }
    state = { ...state, released: false, auto: false, parcel: b, awaitRelease: false };
    markPin(current, 'shown');
    render();
  }

  // ---------------------------------------------------------------- potvrdenie doručenia → odstránenie z Regálu
  const OK_RE = /(úspešn|uspesn|bola\s+(úspešne\s+)?(doručen|vydan|odovzdan|prevzat)|doručenie\s+(bolo\s+)?potvrden|zásielka\s+(bola\s+)?vydan)/i;
  const ERR_RE = /(chyb|error|nepodaril|zlyhal|neplatn|povinn|mus[ií]te|je\s+potrebn|vyplňte|označte|nie\s+je\s+možn|nemožno|neočakávan)/i;
  let confirmWatch = null;
  /** Záznam výdaja do denného prehľadu Regálu (dobierka = suma na vybratie, inak null). */
  function logDelivery(number, cashVal, manual = false) {
    if (!number) return;
    send({ type: 'logEvent', kind: 'delivery', site: 'sps', data: { numbers: [number], cash: cashVal > 0 ? cashVal : null, ...(manual ? { manual: true } : {}) } });
  }
  function watchConfirm(number) {
    confirmWatch?.stop();
    const started = Date.now(), path = location.pathname;
    const cashAt = current === number ? (cash ?? findCash()) : findCash();
    let okSeen = false, errSeen = false, goneAt = 0;
    const look = (t) => { if (!t) return; t = t.slice(0, 600); if (ERR_RE.test(t)) errSeen = true; else if (OK_RE.test(t)) okSeen = true; };
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'characterData') look(m.target.textContent);
        for (const n of m.addedNodes) look(n.nodeType === 3 ? n.textContent : (n.innerText || n.textContent));
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    sessionStorage.setItem('regal-confirm', JSON.stringify({ number, at: started }));
    const iv = setInterval(() => {
      const n = findNumber();
      if (n === number) goneAt = 0; else goneAt ||= Date.now();
      const loginShown = Boolean(document.querySelector('input[type="password"]'));
      let verdict = null;
      if (errSeen) verdict = 'error';
      else if (okSeen) verdict = 'ok';
      else if (goneAt && Date.now() - goneAt > 1200 && location.pathname === path && !loginShown) verdict = 'ok';
      else if (Date.now() - started > 15000) verdict = 'unknown';
      if (verdict) { stop(); onConfirmResult(number, verdict, cashAt); }
    }, 300);
    function stop() { mo.disconnect(); clearInterval(iv); confirmWatch = null; sessionStorage.removeItem('regal-confirm'); }
    confirmWatch = { stop };
  }

  async function onConfirmResult(number, verdict, cashAt = null) {
    const mine = current === number && state;
    if (mine) state.watching = false;
    if (verdict === 'error') { if (mine) state.awaitRelease = false; render(); return; }   // Balíkovo nahlásilo chybu → nič neodstraňujeme
    if (verdict === 'unknown') { render(); return; }                                     // neisté → tlačidlo „Vydaná? Odstrániť z Regálu“
    markPin(number, 'delivered');
    logDelivery(number, cashAt);
    if (!mine || !state.ok || !state.parcel || state.released) { if (mine) state.awaitRelease = false; render(); return; }
    await doRelease(true);
  }

  async function askAfterReload(number) {
    current = number; state = null; cash = null;
    card.classList.remove('mini'); show(); render();
    const r = await send({ type: 'lookup', number });
    if (current !== number) return;
    state = { ...r, ask: Boolean(r.ok && r.parcel), awaitRelease: Boolean(r.ok && r.parcel) };
    render();
  }

  // ---------------------------------------------------------------- sledovanie stránky
  let t = null;
  const check = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (noLookupPage()) return;
      const n = findNumber();
      if (n) lookup(n);
      updateCash();
    }, 250);
  };
  new MutationObserver(check).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['value'] });
  document.addEventListener('input', check, true);
  // hodnotu políčka môže stránka nastaviť skriptom bez udalosti → občas skontrolujeme aj tak
  let goneSince = 0;
  setInterval(() => {
    if (document.visibilityState !== 'visible' || onSubmitPage()) return;
    if (noLookupPage()) {
      // na stránke skladu neukazujeme zásielku z predchádzajúcej stránky
      if (current && !(state && (state.released || state.awaitRelease))) { current = null; state = null; cash = null; card.classList.add('mini'); render(); }
      return;
    }
    const n = findNumber();
    if (n) { goneSince = 0; lookup(n); updateCash(); return; }
    // číslo zo stránky zmizlo (napr. po potvrdení doručenia) → okienko späť do pruhu „čakám“
    if (current && !(state && (state.released || state.awaitRelease))) {
      goneSince ||= Date.now();
      if (Date.now() - goneSince > 1500) { current = null; state = null; cash = null; goneSince = 0; card.classList.add('mini'); render(); }
    }
  }, 1200);
  let burst = null;
  const armBurst = () => {
    clearInterval(burst);
    let k = 0;
    burst = setInterval(() => { const n = findNumber(); if (n) { lookup(n); updateCash(); } if (++k > 40) clearInterval(burst); }, 300);
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button, input[type="submit"], [role="button"]');
    if (b && SHOW_RE.test(btnText(b))) { hiddenFor = null; rememberPin(pinInput()?.value); armBurst(); }
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const pi = pinInput();
    if (pi && e.target === pi) { hiddenFor = null; rememberPin(pi.value); armBurst(); }
  }, true);
  check();
  // v hlavnom okne ukážeme malý pruh „Regál · čakám na číslo zásielky“ – je vidieť, že rozšírenie beží
  const relevant = () => !onSubmitPage() && (/shipment-delivery|vydaj|delivery/i.test(location.pathname) || findLabels().length > 0 || Boolean(pinInput()));
  function showIdle() {
    if (!isTop || current) return;
    if (onSubmitPage()) { if (host.isConnected) host.remove(); return; }
    if (host.isConnected) return;
    const hiddenAt = Number(sessionStorage.getItem('regal-idle-hidden') || 0);
    const pend = pendingPin();
    const due = (checkDue() && !sessionStorage.getItem('regal-check-later')) || checkRun?.manual;
    if (hiddenAt && !(pend && pend.at > hiddenAt) && !due) return;
    if (!relevant() && !due) return;
    card.classList.add('mini'); show(); render();
  }
  Promise.all([loadPins(), loadCheck()]).then(() => { if (!current && host.isConnected) render(); });
  setTimeout(showIdle, 600);
  setInterval(showIdle, 2000);   // aplikácia Balíkova mení stránky bez načítania (SPA)
  setInterval(() => { if (document.visibilityState === 'visible') maybeRunCheck(); }, 1200);
  // na stránke skladu prepísať text v pruhu (z „otvor sklad“ na „porovnávam“)
  let wasStock = false;
  setInterval(() => {
    if (!isTop || current || !host.isConnected || !((checkDue() && !sessionStorage.getItem('regal-check-later')) || checkRun?.manual)) return;
    const s = isStockPage();
    if (s !== wasStock) { wasStock = s; if (view !== 'check') render(); }
  }, 1500);

  if (isTop) {
    // „Pokračovať“ z inej stránky Balíkova: po otvorení výdaja doplníme PIN
    let k = 0;
    const iv = setInterval(() => { if (tryResume() || ++k > 30) clearInterval(iv); }, 500);
    // Balíkovo sa obnovilo hneď po „Potvrdenie doručenia“ → opýtame sa
    let pc = null;
    try { pc = JSON.parse(sessionStorage.getItem('regal-confirm') || 'null'); } catch { /* nevadí */ }
    sessionStorage.removeItem('regal-confirm');
    if (pc?.number && Date.now() - pc.at < 90000) setTimeout(() => { if (!findNumber()) askAfterReload(pc.number); }, 1500);
  }

  // okno rozšírenia sa môže opýtať, či tu skript beží a čo našiel
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type === 'ping') {
      const labels = findLabels().length;
      // vložené rámy z iných adries (aplikácia Balíkova môže bežať v ráme)
      const frames = [...new Set([...document.querySelectorAll('iframe[src]')].map((f) => { try { return new URL(f.src, location.href).origin; } catch { return null; } })
        .filter((o) => o && /^https?:/.test(o) && o !== location.origin))];
      reply({ ok: true, top: isTop, number: current, labels, url: location.href, frames });
    }
    if (msg?.type === 'usePin' && isTop) { resumePin(msg.pin); reply({ ok: true }); }
  });
  // políčko „Heslo“ (heslo.js) posiela PIN SPS sem – vpíše ho a ukáže zásielku
  if (isTop) window.__regalUsePin = (pin) => resumePin(pin);
  // … a pri „Enter = vydať“ sa pýta, čo je na stránke, a klikne „Potvrdenie doručenia“
  if (isTop) {
    window.__regalVydaj = {
      info() {
        const number = findNumber();
        const btn = number ? findButtons(CONFIRM_RE)[0] : null;
        return { number, cash: number ? findCash() : null, ready: Boolean(number && btn) };
      },
      confirm() {
        const b = findButtons(CONFIRM_RE)[0];
        if (!b) return false;
        b.click();
        return true;
      },
    };
  }

  // po „Potvrdenie doručenia“ v Balíkove: počkáme na výsledok a pri úspechu zásielku odstránime z Regálu
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button, a, input[type="button"], input[type="submit"], [role="button"]');
    if (!b || host.contains(b) || !CONFIRM_RE.test(btnText(b))) return;
    const number = findNumber() || current;   // rozhoduje číslo, ktoré je práve na stránke
    if (!number) return;
    if (number !== current) lookup(number);
    if (state && current === number) { state.awaitRelease = true; state.watching = true; card.classList.remove('mini'); render(); }
    watchConfirm(number);
  }, true);
})();
