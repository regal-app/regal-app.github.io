// Regál – diktovanie hesla zákazníka v mobile (skúšobná funkcia, zapína sa pre účet v regal_settings.dictation).
// Mobil počuje heslo → prepis na kód → uloží do regal_dictation → rozšírenie na počítači ho vpíše do políčka Heslo,
// obsluha potvrdí ✓ alebo opraví ✗ a rozšírenie zapíše, aké heslo bolo naozaj a čo bolo zle.
// Neukladá sa žiadny zvuk, len text; záznamy staršie ako 30 dní databáza maže sama.

const NUM = {
  nula: '0', jeden: '1', jedna: '1', jedno: '1', dva: '2', dve: '2', tri: '3', styri: '4',
  pat: '5', sest: '6', sedem: '7', osem: '8', devat: '9',
};
const LETTER = {
  a: 'A', be: 'B', ce: 'C', de: 'D', e: 'E', ef: 'F', ge: 'G', ha: 'H', i: 'I', je: 'J', ka: 'K', el: 'L', em: 'M', en: 'N',
  o: 'O', pe: 'P', kve: 'Q', ku: 'Q', er: 'R', es: 'S', te: 'T', u: 'U', ve: 'V', iks: 'X', ypsilon: 'Y', ipsilon: 'Y', zet: 'Z', ze: 'Z',
};
// mená, ktorými sa písmená hláskujú („D ako Dana“ alebo len „Dana“)
const NAMES = new Set(('adam anna andrej bozena boris branislav cyril ceslav david dana daniel emil eva erik frantisek filip '
  + 'gustav gabriel helena hana igor ivan irena jozef jan jana juraj karol katarina klara ladislav lucia lubos maria marek martin '
  + 'michal norbert nina oto olga oskar peter pavol patrik quido rudolf robert richard svatopluk stanislav simona tomas tibor terezia '
  + 'urban viktor vaclav vladimir xaver ypsilon zuzana zdeno').split(' '));
// slová, ktoré zákazník povie navyše a do hesla nepatria
const FILLER = new Set('heslo hesla to moje mam mate kod pin cislo cize takze tak no teda prosim vas ok'.split(' '));
// „je“ je aj písmeno J – za slovom „heslo / kód / to“ ho berieme ako výplň („heslo je …“)
const BEFORE_JE = new Set('heslo hesla to kod pin cislo'.split(' '));

const plain = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const SHORT_WORDS = new Set('je to tu na do za od po so ja ty my vy no ok uz aj ze si sa mi ti vo zo ku ci by'.split(' '));
const BREAK = null;   // slovo, ktoré do hesla nepatrí (bežná reč) – heslo cez neho nepokračuje

/** Rozloží vetu na kúsky hesla: [{ s: 'A', how: 'L' }, …]; BREAK = bežné slovo. */
function pieces(text) {
  const out = [];
  let spell = false, dvojite = false, prev = '';
  const tokens = String(text || '').replace(/[.,;:!?\-/]/g, ' ').split(/\s+/).map(plain).filter(Boolean);
  for (const t of tokens) {
    const p = prev; prev = t;
    if (t === 'je' && BEFORE_JE.has(p)) { out.push(BREAK); continue; }
    if (t === 'ako' || t === 'jako') {
      const last = out[out.length - 1];
      if (last && /^[A-Z]$/.test(last.s)) out.pop();          // „D ako Dana“ – písmeno pred „ako“ nahradí meno po ňom
      spell = true; continue;
    }
    if (spell) { spell = false; if (/^[a-z]/.test(t)) { out.push({ s: t[0].toUpperCase(), how: 'M' }); continue; } }
    if (t === 'dvojite') { dvojite = true; continue; }
    if (dvojite) { dvojite = false; if (t === 've') { out.push({ s: 'W', how: 'L' }); continue; } }
    if (NUM[t]) { out.push({ s: NUM[t], how: 'D' }); continue; }
    if (LETTER[t]) { out.push({ s: LETTER[t], how: 'L' }); continue; }
    if (FILLER.has(t)) { out.push(BREAK); continue; }
    if (NAMES.has(t)) { out.push({ s: t[0].toUpperCase(), how: 'M' }); continue; }
    if (/^[a-z]$/.test(t)) { out.push({ s: t.toUpperCase(), how: 'L' }); continue; }
    // zhluk písmen bez samohlásky („ldk“, „jb“, „bjsl“) – rozpoznávanie zlepilo hláskované písmená, nie je to slovo
    if (/^[a-z]{2,6}$/.test(t) && !/[aeiouy]/.test(t)) { out.push({ s: t.toUpperCase(), how: 'L' }); continue; }
    // krátky zhluk so samohláskou („ak“, „ek“), ak to nie je bežné krátke slovo
    if (/^[a-z]{2}$/.test(t) && !SHORT_WORDS.has(t)) { out.push({ s: t.toUpperCase(), how: 'L' }); continue; }
    if (/^[a-z0-9]{1,14}$/.test(t) && /\d/.test(t)) { out.push({ s: t.toUpperCase(), how: /^\d+$/.test(t) ? 'D' : 'R' }); continue; }   // „7“, „12“, „a7k392“
    out.push(BREAK);                                           // bežné slovo („dobrý“, „deň“, „eur“)
  }
  return out;
}

/** Nájde heslo vo vete: najneskôr povedané, čo najdlhšie platné (5–6 znakov, alebo 5–14 číslic). */
function findIn(ps) {
  for (let end = ps.length - 1; end >= 0; end--) {
    if (!ps[end]) continue;
    let run = '', start = end;
    while (start > 0 && ps[start - 1]) start--;
    for (let i = start; i <= end; i++) run += ps[i].s;
    if (/^(0\d{9}|421\d{9}|\d{15,})$/.test(run)) { end = start; continue; }   // telefónne číslo / dlhé číslo – nič z neho
    let code = '', source = '', best = null;
    for (let i = end; i >= 0 && ps[i]; i--) {
      code = ps[i].s + code; source = ps[i].how.repeat(ps[i].s.length) + source;
      if (code.length > 14) break;
      if (validCode(code)) best = { code, source };
    }
    if (best) return best;
  }
  return null;
}

/** Prepis vety na kód. Vráti { code, source } – source má pre každý znak L/D/M/R (písmeno, číslica, meno, surový text).
 *  Ak heslo vo vete nie je, vráti aspoň všetky rozpoznané znaky (na ukážku). */
export function toCode(text, { digitsOnly = false } = {}) {
  let ps = pieces(text);
  if (digitsOnly) ps = ps.map((x) => (x && /^[0-9O]+$/.test(x.s) ? { ...x, s: x.s.replace(/O/g, '0') } : x && /\d/.test(x.s) ? x : BREAK));
  const found = findIn(ps);
  if (found) return found;
  const all = ps.filter(Boolean);
  return { code: all.map((x) => x.s).join(''), source: all.map((x) => x.how.repeat(x.s.length)).join('') };
}

/** Platné heslo: 6 znakov SPS (nie iba číslice), 5 znakov alebo 5–14 číslic Packeta. Telefónne číslo (09xx…) heslo nie je. */
export const validCode = (c) => !/^(0\d{9}|421\d{9})$/.test(c)
  && (/^\d{5,14}$/.test(c) || /^[A-Z0-9]{5}$/.test(c) || (/^[A-Z0-9]{6}$/.test(c) && /[A-Z]/.test(c)));

/** Znaky hesla na konci vety (čo ešte môže pokračovať v ďalšej vete): „… a h g“ → „AHG“; končí bežným slovom → ''. */
export function tailRun(text) {
  const ps = pieces(text);
  let out = '';
  for (let i = ps.length - 1; i >= 0 && ps[i]; i--) out = ps[i].s + out;
  return out;
}

function pick(alts) {
  let first = null;
  for (const a of alts) {
    const r = { heard: a, ...toCode(a) };
    if (!first) first = r;
    if (validCode(r.code)) return r;
  }
  return first || { heard: '', code: '', source: '' };
}

const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

export function initDiktovanie({ request, auth }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = document.getElementById('dict-btn');
  if (!btn || !SR) return;
  let enabled = false;

  async function check() {
    enabled = false;
    if (!auth.getSession()) { btn.hidden = true; return; }
    try {
      const rows = await request('/rest/v1/regal_settings?select=dictation', { retries: 1 });
      enabled = Boolean(rows?.[0]?.dictation);
    } catch { enabled = false; }
    btn.hidden = !enabled;
  }
  check();
  auth.onSessionChange(check);

  // ---------------------------------------------------------------- okno
  const dlg = document.createElement('dialog');
  dlg.className = 'dict-dlg';
  dlg.innerHTML = `
    <div class="dict-box">
      <div class="dict-state" data-state>Počúvam…</div>
      <div class="dict-code" data-code aria-live="polite"></div>
      <div class="dict-heard" data-heard></div>
      <div class="dict-alts" data-alts></div>
      <div class="dict-msg" data-msg></div>
      <button type="button" class="btn dict-always" data-always aria-pressed="false">Počúvať stále</button>
      <div class="dict-row">
        <button type="button" class="btn" data-again>${MIC}<span>Znova</span></button>
        <button type="button" class="btn" data-close>Zavrieť</button>
      </div>
      <ol class="dict-log" data-log hidden></ol>
      <div class="dict-note" data-note hidden>Kým je toto okno otvorené a obrazovka svieti, mobil počúva sám. Na počítač sa pošle iba to, čo vyzerá ako heslo (5–6 znakov) – ostatné sa zahodí.</div>
    </div>`;
  document.body.append(dlg);
  const $ = (s) => dlg.querySelector(s);
  const stateEl = $('[data-state]'), codeEl = $('[data-code]'), heardEl = $('[data-heard]'), altsEl = $('[data-alts]'), msgEl = $('[data-msg]');
  const alwaysBtn = $('[data-always]'), noteEl = $('[data-note]'), againBtn = $('[data-again]'), logEl = $('[data-log]');
  /** Posledné vety, ktoré mobil počul (len na obrazovke, nikam sa neposielajú) – aby bolo vidno, čo rozpoznal. */
  function logHeard(text, code) {
    const li = document.createElement('li');
    li.textContent = `„${text.trim()}“`;
    if (code) { const b = document.createElement('b'); b.textContent = ` → ${code}`; li.append(b); li.className = 'hit'; }
    logEl.prepend(li);
    while (logEl.children.length > 5) logEl.lastChild.remove();
  }
  let rec = null, sentId = null;
  let always = false, wake = null, restartTimer = null, closeTimer = null;
  const recent = new Map();   // heslo → kedy sme ho poslali (to isté heslo do 30 s nepošleme znova)

  function stop() { clearTimeout(restartTimer); clearTimeout(closeTimer); try { rec?.abort(); } catch { /* nevadí */ } rec = null; }

  async function keepAwake(on) {
    try {
      if (on && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
      if (!on && wake) { await wake.release(); wake = null; }
    } catch { /* obrazovka môže zhasnúť – nevadí */ }
  }

  async function send(r, alts) {
    msgEl.textContent = 'Posielam na počítač…';
    msgEl.className = 'dict-msg';
    recent.set(r.code, Date.now());
    try {
      const spelled = [...r.source].map((h, i) => (h === 'M' || h === 'W' ? i : -1)).filter((i) => i >= 0);
      const rows = await request('/rest/v1/regal_dictation', {
        method: 'POST', retries: 1, headers: { Prefer: 'return=representation' },
        body: { code: r.code, heard: r.heard.slice(0, 300), alts: alts.slice(0, 5).map((a) => String(a).slice(0, 200)), source: r.source, spelled },
      });
      sentId = rows?.[0]?.id || null;
      msgEl.textContent = 'Odoslané – na počítači sa vpíše do políčka Heslo ✓';
      msgEl.className = 'dict-msg ok';
      // jednorazové diktovanie: okno sa po chvíli samo zavrie → ďalšie heslo = znova ťuknúť na mikrofón
      if (!always) { clearTimeout(closeTimer); closeTimer = setTimeout(() => { if (!always && dlg.open) dlg.close(); }, 2500); }
    } catch (e) {
      msgEl.textContent = `Neodoslalo sa: ${e.message || e}`;
      msgEl.className = 'dict-msg err';
    }
  }

  function showAlts(alts, chosen) {
    altsEl.innerHTML = '';
    const seen = new Set([chosen.code]);
    for (const a of alts) {
      const r = { heard: a, ...toCode(a) };
      if (!r.code || seen.has(r.code) || !validCode(r.code)) continue;
      seen.add(r.code);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'dict-alt'; b.textContent = r.code;
      b.title = 'Poslať toto namiesto';
      b.addEventListener('click', async () => {
        clearTimeout(closeTimer);
        if (sentId) await request(`/rest/v1/regal_dictation?id=eq.${sentId}&status=eq.pending`, { method: 'DELETE', responseType: 'none', retries: 0 }).catch(() => {});
        codeEl.textContent = r.code; heardEl.textContent = `„${r.heard.trim()}“`;
        send(r, alts);
      });
      altsEl.append(b);
    }
    if (altsEl.children.length) altsEl.insertAdjacentHTML('afterbegin', '<span>Alebo:</span>');
  }

  let held = null, holdTimer = null;   // začiatok hesla, ktorý čaká na pokračovanie z ďalšej vety
  function deliver(r, alts) {
    const ok = validCode(r.code);
    logHeard(r.heard || '', ok ? r.code : '');
    if (!ok) return;                                                        // bežný rozhovor sa zahodí
    if (Date.now() - (recent.get(r.code) || 0) < 30000) return;              // to isté heslo povedané dvakrát
    codeEl.textContent = r.code;
    send(r, alts); showAlts(alts, r);
  }

  function setState(text, on) { stateEl.textContent = text; stateEl.classList.toggle('on', Boolean(on)); }

  function listen() {
    stop();
    if (!always) { sentId = null; codeEl.textContent = ''; heardEl.textContent = ''; altsEl.innerHTML = ''; msgEl.textContent = ''; msgEl.className = 'dict-msg'; }
    setState(always ? 'Počúvam stále – stačí povedať heslo' : 'Počúvam… nech zákazník povie heslo', true);
    const r0 = new SR();
    rec = r0;
    r0.lang = 'sk-SK';
    r0.interimResults = true;
    r0.maxAlternatives = 5;
    r0.continuous = always;
    r0.onresult = (e) => {
      const res = e.results[e.results.length - 1];
      const alts = Array.from(res).map((x) => x.transcript);
      const r = pick(alts);
      if (always) {
        const prefix = held && Date.now() - held.at < 3000 ? `${held.text} ` : '';
        heardEl.textContent = r.heard ? `Počujem: „${(prefix + r.heard).trim()}“` : '';
        if (!res.isFinal) return;
        clearTimeout(holdTimer); held = null;
        const all = alts.map((a) => prefix + a);       // začiatok hesla z predošlej vety + toto
        const rr = pick(all);
        const tail = tailRun(rr.heard);
        // veta skončila uprostred hesla („a h g“ … „j“) → chvíľu počkáme na pokračovanie
        if (tail && tail.length < 6) {
          held = { text: rr.heard.trim(), alts: all, at: Date.now() };
          holdTimer = setTimeout(() => { const h = held; held = null; if (h) deliver(pick(h.alts), h.alts); }, 1600);
          return;
        }
        deliver(rr, all);
        return;
      }
      codeEl.textContent = r.code || '…';
      heardEl.textContent = r.heard ? `„${r.heard.trim()}“` : '';
      if (!res.isFinal) return;
      setState('Rozpoznané', false);
      if (!r.code) { msgEl.textContent = 'Nerozumel som – skús Znova.'; msgEl.className = 'dict-msg err'; return; }
      if (!validCode(r.code)) { msgEl.textContent = `Heslo má mať 5–6 znakov – toto má ${r.code.length}. Posielam aj tak, oprav ho na počítači.`; }
      send(r, alts);
      showAlts(alts, r);
    };
    r0.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setAlways(false);
        setState('Mikrofón nie je povolený', false);
        msgEl.textContent = 'Povoľ mikrofón pre Regál v nastaveniach prehliadača.'; msgEl.className = 'dict-msg err';
        return;
      }
      if (always) return;                                  // ticho / výpadok – onend počúvanie znova spustí
      setState(e.error === 'no-speech' ? 'Nič som nepočul' : 'Chyba diktovania', false);
      msgEl.textContent = 'Skús Znova, bližšie k mobilu.'; msgEl.className = 'dict-msg err';
    };
    r0.onend = () => {
      if (rec !== r0) return;
      rec = null;
      if (always && dlg.open && document.visibilityState === 'visible') { restartTimer = setTimeout(listen, 250); return; }
      if (stateEl.textContent.startsWith('Počúvam')) setState(always ? 'Počúvanie pozastavené' : 'Nič som nepočul', false);
    };
    try { r0.start(); } catch { /* už beží */ }
  }

  function setAlways(on) {
    always = on;
    alwaysBtn.setAttribute('aria-pressed', String(on));
    alwaysBtn.classList.toggle('on', on);
    alwaysBtn.textContent = on ? 'Počúvam stále – vypnúť' : 'Počúvať stále';
    noteEl.hidden = !on;
    logEl.hidden = !on;
    againBtn.hidden = on;
    keepAwake(on);
    try { localStorage.setItem('regal-dict-always', on ? '1' : '0'); } catch { /* nevadí */ }
  }

  btn.addEventListener('click', () => {
    if (!enabled) return;
    if (!dlg.open) dlg.showModal();
    let saved = false;
    try { saved = localStorage.getItem('regal-dict-always') === '1'; } catch { /* nevadí */ }
    if (saved && !always) setAlways(true);
    listen();
  });
  alwaysBtn.addEventListener('click', () => { setAlways(!always); listen(); });
  againBtn.addEventListener('click', listen);
  $('[data-close]').addEventListener('click', () => { dlg.close(); });
  dlg.addEventListener('close', () => { stop(); keepAwake(false); always = false; alwaysBtn.classList.remove('on'); alwaysBtn.textContent = 'Počúvať stále'; noteEl.hidden = true; logEl.hidden = true; againBtn.hidden = false; });
  // po návrate do Regálu (obrazovka sa rozsvietila, prepnutie aplikácií) sa stále počúvanie samo obnoví
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && dlg.open && always) { keepAwake(true); if (!rec) listen(); }
    else if (document.visibilityState !== 'visible') { clearTimeout(restartTimer); }
  });
}
