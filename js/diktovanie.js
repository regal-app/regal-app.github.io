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

/** Prepis vety na kód. Vráti { code, source } – source má pre každý znak L/D/M/W/R (písmeno, číslica, meno, slovo, surový text). */
export function toCode(text, { digitsOnly = false } = {}) {
  let code = '', source = '';
  let spell = false, dvojite = false;
  const add = (s, how) => { code += s; source += how.repeat(s.length); };
  const tokens = String(text || '').replace(/[.,;:!?\-/]/g, ' ').split(/\s+/).map(plain).filter(Boolean);
  let prev = '';
  for (const t of tokens) {
    const p = prev; prev = t;
    if (t === 'je' && BEFORE_JE.has(p)) continue;
    if (t === 'ako' || t === 'jako') {
      if (/[A-Z]$/.test(code)) { code = code.slice(0, -1); source = source.slice(0, -1); }
      spell = true; continue;
    }
    if (spell) { spell = false; if (/^[a-z]/.test(t)) { add(t[0].toUpperCase(), 'M'); continue; } }
    if (t === 'dvojite') { dvojite = true; continue; }
    if (dvojite) { dvojite = false; if (t === 've') { add('W', 'L'); continue; } }
    if (NUM[t]) { add(NUM[t], 'D'); continue; }
    if (LETTER[t]) { add(LETTER[t], 'L'); continue; }
    if (FILLER.has(t)) continue;
    if (NAMES.has(t)) { add(t[0].toUpperCase(), 'M'); continue; }
    if (/^[a-z0-9]{1,14}$/.test(t) && (/\d/.test(t) || t.length <= 3)) { add(t.toUpperCase(), 'R'); continue; }
    if (/^[a-z]{4,}$/.test(t)) { add(t[0].toUpperCase(), 'W'); continue; }   // neznáme slovo – asi meno, berieme prvé písmeno
  }
  if (digitsOnly) {
    let c = '', s = '';
    for (let i = 0; i < code.length; i++) { const ch = code[i] === 'O' ? '0' : code[i]; if (/\d/.test(ch)) { c += ch; s += source[i]; } }
    code = c; source = s;
  }
  return { code, source };
}

/** Platné heslo: 6 znakov SPS (nie iba číslice), 5 znakov alebo 5–14 číslic Packeta. */
export const validCode = (c) => /^\d{5,14}$/.test(c) || /^[A-Z0-9]{5}$/.test(c) || (/^[A-Z0-9]{6}$/.test(c) && /[A-Z]/.test(c));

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
      <div class="dict-note" data-note hidden>Kým je toto okno otvorené a obrazovka svieti, mobil počúva sám. Na počítač sa pošle iba to, čo vyzerá ako heslo (5–6 znakov) – ostatné sa zahodí.</div>
    </div>`;
  document.body.append(dlg);
  const $ = (s) => dlg.querySelector(s);
  const stateEl = $('[data-state]'), codeEl = $('[data-code]'), heardEl = $('[data-heard]'), altsEl = $('[data-alts]'), msgEl = $('[data-msg]');
  const alwaysBtn = $('[data-always]'), noteEl = $('[data-note]'), againBtn = $('[data-again]');
  let rec = null, sentId = null;
  let always = false, wake = null, restartTimer = null;
  let lastSent = { code: '', at: 0 };

  function stop() { clearTimeout(restartTimer); try { rec?.abort(); } catch { /* nevadí */ } rec = null; }

  async function keepAwake(on) {
    try {
      if (on && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
      if (!on && wake) { await wake.release(); wake = null; }
    } catch { /* obrazovka môže zhasnúť – nevadí */ }
  }

  async function send(r, alts) {
    msgEl.textContent = 'Posielam na počítač…';
    msgEl.className = 'dict-msg';
    lastSent = { code: r.code, at: Date.now() };
    try {
      const spelled = [...r.source].map((h, i) => (h === 'M' || h === 'W' ? i : -1)).filter((i) => i >= 0);
      const rows = await request('/rest/v1/regal_dictation', {
        method: 'POST', retries: 1, headers: { Prefer: 'return=representation' },
        body: { code: r.code, heard: r.heard.slice(0, 300), alts: alts.slice(0, 5).map((a) => String(a).slice(0, 200)), source: r.source, spelled },
      });
      sentId = rows?.[0]?.id || null;
      msgEl.textContent = 'Odoslané – na počítači sa vpíše do políčka Heslo ✓';
      msgEl.className = 'dict-msg ok';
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
        if (sentId) await request(`/rest/v1/regal_dictation?id=eq.${sentId}&status=eq.pending`, { method: 'DELETE', responseType: 'none', retries: 0 }).catch(() => {});
        codeEl.textContent = r.code; heardEl.textContent = `„${r.heard.trim()}“`;
        send(r, alts);
      });
      altsEl.append(b);
    }
    if (altsEl.children.length) altsEl.insertAdjacentHTML('afterbegin', '<span>Alebo:</span>');
  }

  function setState(text, on) { stateEl.textContent = text; stateEl.classList.toggle('on', Boolean(on)); }

  function listen() {
    stop();
    if (!always) { sentId = null; codeEl.textContent = ''; heardEl.textContent = ''; altsEl.innerHTML = ''; msgEl.textContent = ''; msgEl.className = 'dict-msg'; }
    setState(always ? 'Počúvam stále – stačí povedať heslo' : 'Počúvam… nech zákazník povie heslo', true);
    const r0 = new SR();
    rec = r0;
    r0.lang = 'sk-SK';
    r0.interimResults = !always;     // pri stálom počúvaní ukážeme až hotové heslo (bez blikania rozhovorov)
    r0.maxAlternatives = 5;
    r0.continuous = always;
    r0.onresult = (e) => {
      const res = e.results[e.results.length - 1];
      const alts = Array.from(res).map((x) => x.transcript);
      const r = pick(alts);
      if (always) {
        if (!res.isFinal || !validCode(r.code)) return;                        // bežný rozhovor sa zahodí
        if (r.code === lastSent.code && Date.now() - lastSent.at < 20000) return; // to isté heslo povedané dvakrát
        codeEl.textContent = r.code; heardEl.textContent = `„${r.heard.trim()}“`;
        send(r, alts); showAlts(alts, r);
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
  dlg.addEventListener('close', () => { stop(); keepAwake(false); always = false; alwaysBtn.classList.remove('on'); alwaysBtn.textContent = 'Počúvať stále'; noteEl.hidden = true; againBtn.hidden = false; });
  // po návrate do Regálu (obrazovka sa rozsvietila, prepnutie aplikácií) sa stále počúvanie samo obnoví
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && dlg.open && always) { keepAwake(true); if (!rec) listen(); }
    else if (document.visibilityState !== 'visible') { clearTimeout(restartTimer); }
  });
}
