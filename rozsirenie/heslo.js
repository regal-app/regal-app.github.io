// Regál – jedno políčko na heslo zákazníka, stále hore na Balíkove aj na Packete.
// 6 znakov = PIN SPS → Balíkovo (Výdaj zákazníkovi, vpíše PIN a ukáže zásielku),
// 5 znakov alebo iba číslice (napr. dlhší kód pri podaní) = Packeta → admin.packeta.com (vpíše do „Zadajte heslo“, ďalej Packeta sama).
// Výdaj vždy potvrdzuje používateľ.
(() => {
  if (window.top !== window || window.__regalHeslo) return;
  window.__regalHeslo = true;

  const SPS_LEN = 6, PACKETA_LEN = 5;
  const NAME = { sps: 'SPS', packeta: 'Packeta' };
  const COLOR = { sps: '#EC832E', packeta: '#D62E14' };
  const isPacketa = location.hostname === 'admin.packeta.com' || document.documentElement.dataset.regalPacketaTest === '1';
  const site = isPacketa ? 'packeta' : 'sps';
  const clean = (s) => String(s || '').replace(/\s+/g, '');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // iba číslice (5–14) = kód Packety (aj dlhšie čísla pri podaní); SPS PIN nikdy nie je iba z číslic
  const targetOf = (pin) => (/^\d{5,14}$/.test(pin) ? 'packeta' : pin.length === SPS_LEN ? 'sps' : pin.length === PACKETA_LEN ? 'packeta' : null);
  let packetaHome = 'https://admin.packeta.com/';
  // „Enter = vydať“: iba pri zásielke, ktorá sa ukázala po hesle z tohto políčka
  const ARM_DELAY = 900;                      // Enter na vydanie až chvíľu po načítaní (ochrana pred dvojitým Enterom)
  let opened = null;                          // { at, before } – heslo sme sem poslali; before = čo bolo na stránke predtým
  let armed = null;                           // { key, since, text, go }
  chrome.storage.local.get('config').then((r) => { if (r.config?.hesloSites?.packeta?.open) packetaHome = r.config.hesloSites.packeta.open; }).catch(() => {});

  // ---------------------------------------------------------------- vpísanie na tejto stránke
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  /** Udalosť klávesu aj so starými kódmi (keyCode / which / charCode), ktoré čítajú staršie stránky. */
  function keyEvent(type, ch) {
    const up = ch.toUpperCase();
    const code = /[0-9]/.test(ch) ? `Digit${ch}` : /[A-Z]/.test(up) && up.length === 1 ? `Key${up}` : '';
    const kc = type === 'keypress' ? ch.charCodeAt(0) : up.charCodeAt(0);
    // kódy treba dať priamo do udalosti – vlastnosti pridané neskôr stránka (iný „svet“ skriptov) nevidí
    return new KeyboardEvent(type, { key: ch, code, keyCode: kc, which: kc, charCode: type === 'keypress' ? kc : 0, bubbles: true, cancelable: true });
  }
  /** Napíše text do políčka po znakoch (stránka to vidí ako písanie z klávesnice). */
  function typeInto(inp, text) {
    inp.focus();
    setter.call(inp, '');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    let v = '';
    for (const ch of text) {
      v += ch;
      inp.dispatchEvent(keyEvent('keydown', ch));
      inp.dispatchEvent(keyEvent('keypress', ch));
      setter.call(inp, v);
      inp.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' }));
      inp.dispatchEvent(keyEvent('keyup', ch));
    }
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const shown = (el) => el && !el.disabled && el.type !== 'hidden' && el.getClientRects().length > 0;
  const VYDAT_RE = /^\s*vyda[tť]\s+z[aá]sielk[uy]\s*$/i;
  const CHYST_RE = /chyst[aá]te\s+sa\s+vyda[tť]/i;
  /** Packeta: okno „Chystáte sa vydať túto zásielku / tieto zásielky“ – tlačidlo, zásielky, suma, políčko na ďalšie heslo. */
  function packetaModal() {
    const btn = [...document.querySelectorAll('button, a, input[type="submit"], input[type="button"]')]
      .find((b) => shown(b) && VYDAT_RE.test(b.innerText || b.value || ''));
    if (!btn) return null;
    let m = btn;
    for (let k = 0; m && k < 15 && !CHYST_RE.test(m.innerText || ''); k++) m = m.parentElement;
    if (!m || !CHYST_RE.test(m.innerText || '')) return null;
    const text = m.innerText || '';
    const nums = [...new Set((text.match(/\bZ\s*\d{3}\s*\d{4}\s*\d{3}\b/g) || []).map((x) => x.replace(/\s+/g, '')))];
    const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const i = lines.findIndex((l) => /celkom\s+na\s+[uú]hradu/i.test(l));
    const due = i >= 0 ? (lines[i + 1] || '') : '';
    const field = [...m.querySelectorAll('input')].find((x) => shown(x) && /ďalšie\s+heslo|dalsie\s+heslo/i.test(x.placeholder || ''));
    return { btn, nums, due, paid: !due || /zaplaten/i.test(due), field, box: m };
  }
  const money = (v) => `${Number(v).toFixed(2).replace('.', ',')} €`;
  const shortNum = (n) => (n.length > 12 ? `${n.slice(0, 6)}…${n.slice(-5)}` : n);
  const plural = (n) => (n === 1 ? 'zásielka' : n > 1 && n < 5 ? 'zásielky' : 'zásielok');
  /** Čo je na stránke pripravené na vydanie: { key, text, go } alebo null. */
  function readyInfo() {
    if (site === 'sps') {
      const v = window.__regalVydaj?.info?.();
      if (!v?.ready) return null;
      const cod = v.cash > 0;
      return { key: `sps:${v.number}`, cod,
        text: `SPS · ${esc(shortNum(v.number))} · ${cod ? `<span class="cod">dobierka <b class="amt">${money(v.cash)}</b> – vybral si?</span>` : 'bez dobierky'}`,
        go: () => window.__regalVydaj.confirm() };
    }
    const m = packetaModal();
    if (!m) return null;
    const n = m.nums.length || 1;
    return { key: `pk:${m.nums.join(',') || 'okno'}`, cod: !m.paid,
      text: `Packeta · ${n} ${plural(n)} · ${m.paid ? 'zaplatené' : `<span class="cod">na úhradu <b class="amt">${esc(m.due)}</b> – vybral si?</span>`}`,
      go: () => { m.btn.click(); logPacketa(m); return true; } };
  }
  /** Výdaj na Packete do denného prehľadu Regálu – keď okno výdaja do 4 s zmizne (výdaj prešiel). */
  function logPacketa(m) {
    const amount = m.paid ? null : Number(String(m.due).replace(/[^\d,.-]/g, '').replace(',', '.'));
    const started = Date.now();
    const iv = setInterval(() => {
      if (!packetaModal()) {
        clearInterval(iv);
        chrome.runtime.sendMessage({ type: 'logEvent', kind: 'delivery', site: 'packeta',
          data: { numbers: m.nums, cash: Number.isFinite(amount) && amount > 0 ? amount : null, due: m.paid ? null : m.due } }).catch(() => {});
      } else if (Date.now() - started > 4000) clearInterval(iv);
    }, 300);
  }
  function markOpened() {
    opened = { at: Date.now(), before: readyInfo()?.key || null };
    armed = null;
    try { if (site === 'sps') sessionStorage.setItem('regal-heslo-opened', String(opened.at)); } catch { /* nevadí */ }
  }
  function forgetOpened() {
    opened = null; armed = null;
    try { sessionStorage.removeItem('regal-heslo-opened'); } catch { /* nevadí */ }
  }
  // Balíkovo sa pri hesle z inej stránky prepne na Výdaj zákazníkovi – „heslo z políčka“ platí aj po načítaní
  try {
    const at = Number(sessionStorage.getItem('regal-heslo-opened') || 0);
    sessionStorage.removeItem('regal-heslo-opened');
    if (site === 'sps' && at && Date.now() - at < 60000) opened = { at, before: null };
  } catch { /* nevadí */ }
  function packetaInput() {
    const modal = packetaModal();
    if (modal?.field) return modal.field;            // okno výdaja je otvorené → ďalšie heslo patrí doň
    const ins = [...document.querySelectorAll('input')].filter((i) => shown(i) && !i.closest('#regal-heslo-host'));
    return ins.find((i) => /zadajte\s+heslo/i.test(i.placeholder || ''))
      || ins.find((i) => /^(text|search)?$/.test(i.getAttribute('type') || '') && /zadajte\s+heslo/i.test(i.closest('form, div')?.parentElement?.textContent || ''))
      || null;
  }
  /** Packeta: vpíše heslo do „Zadajte heslo“; ak tu políčko nie je (iná stránka), prejde na úvod. */
  function fillPacketa(pin, k = 0, mayLeave = true) {
    const inp = packetaInput();
    if (inp) { typeInto(inp, pin); return; }
    if (k < 4 || (!mayLeave && k < 40)) { setTimeout(() => fillPacketa(pin, k + 1, mayLeave), 250); return; }
    if (!mayLeave) return;
    sessionStorage.setItem('regal-heslo-packeta', JSON.stringify({ pin, at: Date.now() }));
    location.href = packetaHome;
  }
  /** SPS: PIN vpíše a „Zobraziť informácie“ stlačí hlavná časť rozšírenia (pozná stránku výdaja). */
  function useSps(pin, k = 0) {
    if (typeof window.__regalUsePin === 'function') { window.__regalUsePin(pin); return; }
    if (k < 40) setTimeout(() => useSps(pin, k + 1), 150);
  }
  const apply = (pin) => { markOpened(); if (site === 'sps') useSps(pin); else fillPacketa(pin); };

  // heslo poslané z druhej stránky
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type === 'hesloApply' && msg.target === site) { apply(msg.pin); reply({ ok: true }); }
  });
  // heslo, ktoré čaká na načítanie tejto stránky
  chrome.storage.local.get('hesloPending').then(({ hesloPending: p }) => {
    if (!p) return;
    if (Date.now() - p.at > 60000) { chrome.storage.local.remove('hesloPending'); return; }
    if (p.target !== site) return;
    chrome.storage.local.remove('hesloPending');
    markOpened();
    if (site === 'sps') useSps(p.pin); else fillPacketa(p.pin, 0, false);
  }).catch(() => {});
  try {
    const r = JSON.parse(sessionStorage.getItem('regal-heslo-packeta') || 'null');
    sessionStorage.removeItem('regal-heslo-packeta');
    if (r && site === 'packeta' && Date.now() - r.at < 60000) { opened = { at: Date.now(), before: null }; fillPacketa(r.pin, 0, false); }
  } catch { /* nevadí */ }

  // ---------------------------------------------------------------- políčko
  const host = document.createElement('div');
  host.id = 'regal-heslo-host';
  host.style.cssText = 'all: initial; position: fixed; z-index: 2147483646; left: 0; top: 0;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
  <style>
    * { box-sizing: border-box; font-family: 'Segoe UI', system-ui, sans-serif; }
    .bar { display: flex; align-items: center; gap: 8px; padding: 5px 8px 5px 4px; background: #0B1120; color: #EEF1F7; border-radius: 14px;
      box-shadow: 0 14px 32px -12px rgba(0,0,0,.7), 0 0 0 1px #26314D; }
    .grip { cursor: grab; padding: 4px 2px 4px 6px; color: #7F8AA6; font-size: 14px; letter-spacing: -2px; user-select: none; }
    .grip:active { cursor: grabbing; }
    b { font-size: 13px; font-weight: 700; }
    .logo { width: 20px; height: 20px; flex: 0 0 auto; margin-right: -2px; }
    .to { min-width: 118px; font-size: 12.5px; color: #A3ADC4; white-space: nowrap; }
    .to:empty { display: none; }
    .to b { font-size: 13.5px; color: #EEF1F7; }
    .ok { color: #4CC79A; font-weight: 700; } .err { color: #FF8A8A; font-weight: 600; white-space: normal; max-width: 260px; }
    .bar.armed { box-shadow: 0 0 0 3px #2FA77B, 0 14px 32px -12px rgba(0,0,0,.7); }
    .to.arm { color: #EEF1F7; white-space: normal; max-width: 430px; line-height: 1.3; }
    .to.arm .go { color: #4CC79A; font-weight: 800; } .cod { color: #FFC21A; } .to b.amt { color: #FF4D4D; font-weight: 800; font-size: inherit; }
    .dict { display: none; align-items: center; gap: 5px; }
    .dict.on { display: flex; }
    .dict .mic { width: 18px; height: 18px; color: #FFC21A; }
    .dict button { all: initial; box-sizing: border-box; width: 30px; height: 30px; border-radius: 8px; display: grid; place-items: center; cursor: pointer;
      font: 800 16px 'Segoe UI', system-ui, sans-serif; }
    .dict [data-ok] { background: #2FA77B; color: #fff; } .dict [data-bad] { background: #FF6B6B; color: #fff; }
    .dict button:focus-visible { outline: 2px solid #FFC21A; outline-offset: 1px; }
    .shake { animation: sh .3s; } @keyframes sh { 25% { transform: translateX(-4px); } 75% { transform: translateX(4px); } }
  </style>
  <div class="bar" title="Heslo zákazníka: 6 znakov = SPS (Balíkovo), 5 znakov alebo len číslice = Packeta. Enter = vyhľadať.">
    <span class="grip" data-grip title="Potiahni a presuň">⋮⋮</span><svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><rect x="3" y="4" width="26" height="24" rx="3" fill="none" stroke="#fff" stroke-width="2.6"/><path d="M3 13h26M3 21h26M16 4v24" stroke="#fff" stroke-width="2.6"/><rect x="18.5" y="14.8" width="8" height="4.6" rx="1" fill="#FFC21A"/></svg><b>Heslo</b>
    <slot></slot>
    <span class="dict" data-dict><svg class="mic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg><button type="button" data-ok title="Nadiktované heslo je správne – vyhľadať">✓</button><button type="button" data-bad title="Nadiktované heslo je zle – oprav ho a stlač Enter">✗</button></span>
    <span class="to" data-to></span>
  </div>`;
  const bar = root.querySelector('.bar');
  // Políčko je bežný prvok stránky (nie skrytý v tieni): stránka tak vie, že sa píše do políčka,
  // a jej čítačka skenera si písmená nezoberie. Vzhľad je napevno, aby ho štýly stránky nezmenili.
  const inp = document.createElement('input');
  inp.setAttribute('data-in', '');
  inp.setAttribute('autocomplete', 'off');
  inp.setAttribute('spellcheck', 'false');
  inp.setAttribute('aria-label', 'Heslo zákazníka – 5 znakov alebo len číslice Packeta, 6 znakov SPS');
  inp.maxLength = 14;
  inp.placeholder = 'heslo';
  const INP_CSS = 'all: initial; box-sizing: border-box; display: inline-block; width: 150px; height: 32px; margin: 0; padding: 0 10px; border-radius: 8px; '
    + 'border: 2px solid BORDER; background: #fff; color: #16203A; font: 700 19px ui-monospace, Consolas, monospace; letter-spacing: 2px; '
    + 'line-height: 28px; text-transform: none; box-shadow: none; outline: none; cursor: text; vertical-align: middle;';
  const inpStyle = (focus) => inp.setAttribute('style', INP_CSS.replace('BORDER', focus ? '#FFC21A' : '#fff'));
  inpStyle(false);
  inp.addEventListener('focus', () => inpStyle(true));
  inp.addEventListener('blur', () => inpStyle(false));
  // nápoveda v prázdnom políčku drobným svetlým písmom (aby nevyzerala ako napísané heslo)
  const ph = document.createElement('style');
  ph.textContent = "#regal-heslo-host > input::placeholder { font: 400 13px 'Segoe UI', system-ui, sans-serif; letter-spacing: 0; color: #9AA3B5; opacity: 1; }";
  host.append(ph, inp);
  const to = root.querySelector('[data-to]');
  let flashTimer = null;

  function hint() {
    if (flashTimer) return;
    const pin = clean(inp.value);
    const t = targetOf(pin);
    to.className = 'to';
    bar.classList.toggle('armed', Boolean(armed && !pin));
    if (!pin && armed) { to.className = 'to arm'; to.innerHTML = `${armed.text} · <span class="go">Enter = vydať</span> · Esc = nie`; return; }
    if (!pin) to.innerHTML = '';
    else if (t) to.innerHTML = `${dict ? (dict.bad ? 'oprav · ' : 'z mobilu · ') : ''}→ <b style="color:${COLOR[t]}">${NAME[t]}</b> &nbsp;Enter ↵`;
    else to.textContent = `${pin.length} ${pin.length === 1 ? 'znak' : pin.length < 5 ? 'znaky' : 'znakov'}`;
  }
  function flash(html, kind) {
    clearTimeout(flashTimer);
    to.className = `to ${kind}`;
    to.innerHTML = html;
    if (kind === 'err') { bar.classList.remove('shake'); void bar.offsetWidth; bar.classList.add('shake'); }
    flashTimer = setTimeout(() => { flashTimer = null; hint(); }, kind === 'err' ? 4000 : 2500);
  }
  async function go() {
    const pin = clean(inp.value);
    if (!pin) { confirmArmed(); return; }
    const t = targetOf(pin);
    if (!t) { flash(`Heslo má ${PACKETA_LEN} znakov alebo len číslice (Packeta), ${SPS_LEN} znakov (SPS) – toto má ${pin.length}.`, 'err'); return; }
    if (dict) resolveDict(pin.toUpperCase());
    inp.value = '';
    if (t === site) { apply(pin); flash(`→ ${NAME[t]} ✓`, 'ok'); return; }
    try {
      const r = await chrome.runtime.sendMessage({ type: 'routePin', target: t, pin });
      if (!r?.ok) throw new Error(r?.error || 'neznáma chyba');
      flash(`→ ${NAME[t]} ✓`, 'ok');
    } catch (e) {
      inp.value = pin;
      flash(`Na ${NAME[t]} som heslo neposlal: ${String(e.message || e).replace(/[<>&]/g, '')}`, 'err');
    }
  }
  /** Enter pri pripravenej zásielke: klikne „Potvrdenie doručenia“ (SPS) / „Vydať zásielku(y)“ (Packeta). */
  function confirmArmed() {
    if (!armed) return;
    if (Date.now() - armed.since < ARM_DELAY) { flash('Chvíľu počkaj – zásielka sa ešte načítava.', 'err'); return; }
    const r = readyInfo();
    if (!r || r.key !== armed.key) { armed = null; flash('Zásielka sa medzitým zmenila – nič som nevydal.', 'err'); return; }
    forgetOpened();
    const done = r.go();
    flash(done === false ? 'Tlačidlo na vydanie som nenašiel – vydaj na stránke.' : `${NAME[site]}: vydávam ✓`, done === false ? 'err' : 'ok');
  }
  // Enter sa vybaví až po pustení klávesu – inak by pustenie dopadlo do políčka stránky, kam sme práve vpísali
  // heslo, a stránka (Packeta, Balíkovo) by ho spracovala druhýkrát
  let enterDown = false;
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();   // stránka (napr. čítačka skenera) nemá reagovať na písanie hesla
    if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) enterDown = true; }
    else if (e.key === 'Escape') { if (dict) resolveDict(null); if (!clean(inp.value) && armed) forgetOpened(); inp.value = ''; hint(); }
  });
  inp.addEventListener('keyup', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && enterDown) { enterDown = false; e.preventDefault(); go(); }
  });
  inp.addEventListener('blur', () => { enterDown = false; });
  // okno Packety môže držať kurzor v sebe (vracia ho späť) – o kliknutí do políčka Regálu sa nedozvie
  for (const type of ['focusin', 'focusout']) inp.addEventListener(type, (e) => e.stopPropagation());
  inp.addEventListener('keypress', (e) => e.stopPropagation());
  inp.addEventListener('input', (e) => { e.stopPropagation(); if (flashTimer) { clearTimeout(flashTimer); flashTimer = null; } hint(); });

  // ---------------------------------------------------------------- diktovanie hesla z mobilu (skúšobné, len pre zapnutý účet)
  // Mobil pošle nadiktované heslo → vpíše sa sem → ✓ (správne) alebo ✗ (oprav a Enter). Zapíše sa, aké heslo bolo naozaj a čo bolo zle.
  const dictBox = root.querySelector('[data-dict]');
  let dict = null;          // { id, code, source, bad }
  let dictOn = false, dictBusy = false, dictPauseUntil = 0;
  /** Čo bolo zle: zamenené písmeno / číslica / písmeno↔číslica / meno („ako Emil“) / chýbajúci alebo navyše znak. */
  function classify(code, fin, source) {
    if (code === fin) return { status: 'ok', kind: 'ok', detail: null };
    if (code.length !== fin.length) return { status: 'wrong', kind: fin.length > code.length ? 'chyba_znak' : 'znak_navyse', detail: [{ heard: code, real: fin }] };
    const detail = [];
    for (let i = 0; i < code.length; i++) {
      const h = code[i], r = fin[i];
      if (h === r) continue;
      const how = source[i] || '';
      const kind = how === 'M' || how === 'W' ? 'meno' : /\d/.test(h) && /\d/.test(r) ? 'cislica' : /[A-Z]/.test(h) && /[A-Z]/.test(r) ? 'pismeno' : 'pismeno_cislica';
      detail.push({ pos: i, heard: h, real: r, how, kind });
    }
    const kinds = [...new Set(detail.map((d) => d.kind))];
    return { status: 'wrong', kind: kinds.length === 1 ? kinds[0] : 'viac', detail };
  }
  function showDict() { dictBox.classList.toggle('on', Boolean(dict)); hint(); }
  /** final = heslo, ktoré sa naozaj použilo; null = zrušené (Esc). */
  function resolveDict(final) {
    const d = dict;
    dict = null; showDict();
    if (!d) return;
    const result = final ? { ...classify(d.code, final, d.source), final } : { status: 'skipped' };
    chrome.runtime.sendMessage({ type: 'dictResult', id: d.id, result }).catch(() => {});
  }
  dictBox.querySelector('[data-ok]').addEventListener('click', () => { inp.focus(); go(); });
  dictBox.querySelector('[data-bad]').addEventListener('click', () => {
    if (!dict) return;
    dict.bad = true; inp.focus(); inp.select(); hint();
  });
  async function dictPoll() {
    if (!dictOn || dictBusy || Date.now() < dictPauseUntil || document.visibilityState !== 'visible') return;
    dictBusy = true;
    try {
      const r = await chrome.runtime.sendMessage({ type: 'dictNext' });
      if (!r?.ok) { dictPauseUntil = Date.now() + 15000; return; }
      if (!r.item) return;
      if (dict) resolveDict(null);          // nové heslo z mobilu nahradí to, ktoré nikto nepotvrdil (zapíše sa ako preskočené)
      dict = { ...r.item, bad: false };
      inp.value = r.item.code;
      inp.focus();
      showDict();
    } catch { dictPauseUntil = Date.now() + 15000; } finally { dictBusy = false; }
  }
  async function dictCheck() {
    try { const r = await chrome.runtime.sendMessage({ type: 'dictEnabled' }); dictOn = Boolean(r?.ok && r.on); } catch { dictOn = false; }
  }
  dictCheck();
  setInterval(dictCheck, 5 * 60 * 1000);
  setInterval(dictPoll, 1000);

  // ---------------------------------------------------------------- poloha (dá sa presunúť, pamätá sa pre každú stránku)
  let pos = null;
  function place() {
    const br = host.getBoundingClientRect();
    const w = br.width || 330, h = br.height || 44;
    const p = pos || (site === 'sps' ? { x: Math.round(innerWidth / 2 - w / 2), y: 6 } : { x: 16, y: innerHeight - h - 16 });
    const x = Math.max(0, Math.min(innerWidth - w, p.x)), y = Math.max(0, Math.min(innerHeight - h, p.y));
    host.style.left = `${x}px`; host.style.top = `${y}px`;
  }
  root.querySelector('[data-grip]').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const r = host.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => { pos = { x: ev.clientX - dx, y: ev.clientY - dy }; place(); };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      chrome.storage.local.get('hesloPos').then((s) => chrome.storage.local.set({ hesloPos: { ...(s.hesloPos || {}), [site]: pos } })).catch(() => {});
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  addEventListener('resize', place);
  chrome.storage.local.get('hesloPos').then((s) => { pos = s.hesloPos?.[site] || null; place(); }).catch(() => {});

  let lostAt = 0;
  function tickArm() {
    if (opened && Date.now() - opened.at > 180000) forgetOpened();
    const r = opened ? readyInfo() : null;
    const next = r && r.key !== opened.before ? r : null;
    if (!next) {
      // zásielka zo stránky zmizla (vydaná rukou, zatvorené okno) → ďalšia už nie je „z políčka“
      if (armed) { lostAt ||= Date.now(); if (Date.now() - lostAt > 1500) { forgetOpened(); lostAt = 0; hint(); } }
      return;
    }
    lostAt = 0;
    if (!armed || armed.key !== next.key) {
      armed = { ...next, since: Date.now() };
      if (site === 'sps' && !clean(inp.value)) inp.focus();   // na Balíkove skočí kurzor sem – Enter vydá
    } else armed.text = next.text;
    if (!flashTimer) hint();
  }
  setInterval(tickArm, 300);
  // Enter = vydať aj mimo políčka na heslo: po zadaní hotovosti v okienku Regálu alebo po kliknutí vedľa
  // (kurzor nie je v žiadnom políčku ani na tlačidle stránky)
  window.__regalHesloConfirm = () => { if (!armed) return false; confirmArmed(); return true; };
  const EDITABLE = /^(INPUT|TEXTAREA|SELECT|BUTTON|A|OPTION)$/;
  const busyTarget = (e) => {
    const t = e.composedPath?.()[0] || e.target;
    return !!(t && t.nodeType === 1 && (EDITABLE.test(t.tagName) || t.isContentEditable || t.closest?.('[role="button"],[role="textbox"],[role="combobox"]')));
  };
  let looseEnter = false;
  addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.repeat || !armed || busyTarget(e)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    looseEnter = true;
  }, true);
  addEventListener('keyup', (e) => {
    if (e.key !== 'Enter' || !looseEnter) return;
    looseEnter = false;
    e.preventDefault(); e.stopImmediatePropagation();
    confirmArmed();
  }, true);
  // Packeta: Enter v prázdnom „Zapíšte ďalšie heslo“ = vydať (keď je zásielka z políčka Regálu);
  // Enter v inom políčku okna výdaja (napr. „koľko dal zákazník“) = tiež vydať
  if (site === 'packeta') {
    addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !armed || e.repeat) return;
      const m = packetaModal();
      if (!m) return;
      const t = e.target;
      const inField = m.field && t === m.field && !m.field.value.trim();
      const inOther = t && t.tagName === 'INPUT' && t !== m.field && m.box.contains(t) && !/^(checkbox|radio|button|submit)$/i.test(t.type || '');
      if (!inField && !inOther) return;
      e.preventDefault(); e.stopImmediatePropagation();
      confirmArmed();
    }, true);
    // kurzor patrí do políčka Regálu: keď si ho Packeta sama dá do svojho prázdneho políčka (heslo / ďalšie heslo),
    // vrátime ho hore; keď do ich políčka klikneš ty, necháme ho tam
    const picked = new WeakSet();
    addEventListener('pointerdown', (e) => {
      const t = e.composedPath?.()[0] || e.target;
      if (e.isTrusted && t?.tagName === 'INPUT' && !t.closest('#regal-heslo-host')) { picked.add(t); t.addEventListener('blur', () => picked.delete(t), { once: true }); }
    }, true);
    let steals = 0, stealKey = '';
    setInterval(() => {
      const a = document.activeElement;
      if (!a || a === inp || a.tagName !== 'INPUT' || a.value.trim() || picked.has(a) || a.closest('#regal-heslo-host')) return;
      const m = packetaModal();
      const theirs = (m?.field && a === m.field) || /zadajte\s+heslo/i.test(a.placeholder || '');
      if (!theirs || document.visibilityState !== 'visible') return;
      const k = `${m ? 'm' : 'h'}:${m?.nums.join(',') || location.pathname}`;
      if (k !== stealKey) { stealKey = k; steals = 0; }
      if (++steals > 3) return;                 // stránka si kurzor stále berie späť → nebojujeme s ňou
      inp.focus();
    }, 300);
  }

  // rovnaká veľkosť na Balíkove aj na Packete: vyrovná priblíženie stránky (CSS zoom) aj prehliadača (Ctrl +/−)
  let dprRef = null;
  chrome.storage.local.get('hesloDpr').then((r) => { dprRef = r.hesloDpr || null; fitZoom(); }).catch(() => {});
  function fitZoom() {
    const css = ['documentElement', 'body'].reduce((z, k) => z * (parseFloat(getComputedStyle(document[k] || document.documentElement).zoom) || 1), 1);
    const dpr = window.devicePixelRatio || 1;
    if (site === 'sps' && dprRef !== dpr) { dprRef = dpr; chrome.storage.local.set({ hesloDpr: dpr }).catch(() => {}); }
    const z = ((site === 'sps' ? 1 : (dprRef || dpr) / dpr) / css).toFixed(3);
    const tf = z === '1.000' ? '' : `scale(${z})`;
    if (host.style.transform !== tf) { host.style.transformOrigin = '0 0'; host.style.transform = tf; place(); }
  }
  addEventListener('resize', fitZoom);
  setInterval(fitZoom, 3000);
  fitZoom();
  const mount = () => { if (!host.isConnected) { document.documentElement.append(host); hint(); place(); } };
  mount();
  setInterval(mount, 2000);   // stránka si niekedy prekreslí celé telo
})();
