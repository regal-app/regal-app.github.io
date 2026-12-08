// Regál – týždenný report výdajne: na začiatku týždňa krátko zhodnotí minulý týždeň (čo išlo dobre, čo nie).
// Výdajňa vidí a upravuje len svoje reporty; správca Regálu vidí reporty všetkých výdajní (RLS v regal_reports).
import { request, rest } from './api.js';
import { getSession, getUser, onSessionChange } from './auth.js';

export const ADMIN_EMAIL = 'tomas.janderla@gmail.com';
export const AREAS = [
  ['ulozenie', 'Ukladanie balíkov na police'],
  ['vydaj', 'Hľadanie a výdaj balíkov'],
  ['prijem', 'Príjem od kuriéra'],
  ['skener', 'Skener'],
  ['rozsirenie', 'Okienko Regálu v Balíkove'],
];
const MOODS = [['dobre', 'Dobre', 'good'], ['ujde', 'Ujde', 'mid'], ['zle', 'Zle', 'bad'], ['nie', 'Nepoužili', '']];
const AUTHOR_KEY = 'regal.reportAuthor';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
/** Pondelok týždňa, do ktorého patrí deň d. */
export function mondayOf(d = new Date()) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(x, -((x.getDay() + 6) % 7)); }
/** Pondelok minulého týždňa – ten sa na začiatku týždňa hodnotí. */
export const lastWeekStart = (d = new Date()) => iso(addDays(mondayOf(d), -7));
export function weekLabel(ws) {
  const a = fromIso(ws), b = addDays(a, 6);
  const sameMonth = a.getMonth() === b.getMonth();
  return `${a.getDate()}.${sameMonth ? '' : ` ${a.getMonth() + 1}.`} – ${b.getDate()}. ${b.getMonth() + 1}. ${b.getFullYear()}`;
}
const isAdmin = () => (getUser()?.email || '').toLowerCase() === ADMIN_EMAIL;
const when = (t) => new Date(t).toLocaleString('sk-SK', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

// ------------------------------------------------------------------------------------------------ stránka
const main = $('[data-main]');
if (main) {
  if (new URLSearchParams(location.search).has('embed')) document.documentElement.classList.add('embed');
  let week = new URLSearchParams(location.search).get('w');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week || '') || fromIso(week).getDay() !== 1) week = lastWeekStart();
  const thisWeek = iso(mondayOf());
  let accountName = '';

  const setWeek = (w) => {
    week = w > thisWeek ? thisWeek : w;
    const url = new URL(location.href); url.searchParams.set('w', week); history.replaceState(null, '', url);
    render();
  };
  $('[data-prev]').addEventListener('click', () => setWeek(iso(addDays(fromIso(week), -7))));
  $('[data-next]').addEventListener('click', () => setWeek(iso(addDays(fromIso(week), 7))));

  async function render() {
    $('[data-week]').textContent = weekLabel(week);
    $('[data-next]').disabled = week >= thisWeek;
    if (!getSession()) { main.innerHTML = '<div class="msg">Najprv sa prihlás v <a href="./">Regáli</a>.</div>'; return; }
    try {
      if (isAdmin()) await renderAdmin(); else await renderForm();
    } catch (e) {
      main.innerHTML = `<div class="msg">Report sa nepodarilo načítať: ${esc(e.message || e)}</div>`;
    }
  }

  // -------------------------------------------------------------------------------------------- formulár výdajne
  async function renderForm() {
    if (!accountName) {
      const ws = await request('/rest/v1/regal_workspaces?select=name&limit=1').catch(() => []);
      accountName = ws?.[0]?.name || getUser()?.email || '';
    }
    const [mine] = await rest.select('regal_reports', `select=*&week_start=eq.${week}&limit=1`);
    const hist = await rest.select('regal_reports', 'select=week_start,overall,updated_at&order=week_start.desc&limit=12');
    const r = mine || {};
    const a = r.areas || {};
    const author = r.author ?? (localStorage.getItem(AUTHOR_KEY) || '');
    const seg = (name, items, val) => `<div class="seg" role="radiogroup">${items.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}"${String(val) === String(v) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
    main.innerHTML = `
      <section>
        <h2>Týždenný report · ${esc(weekLabel(week))}</h2>
        <p class="lead">${mine ? `Uložený ${esc(when(r.updated_at))}. Môžeš ho upraviť a uložiť znova.`
          : 'Krátko zhodnoť týždeň s Regálom – čo išlo dobre, čo nie. Zaberie to asi 2 minúty a pomôže to Regál vylepšiť.'}</p>
      </section>
      <section>
        <form data-form>
          <div class="q"><label for="r-author">Kto vypĺňa</label><input id="r-author" name="author" type="text" maxlength="80" value="${esc(author)}" placeholder="Meno"></div>
          <div class="q"><span class="lbl" id="l-overall">Celkovo – ako sa s Regálom počas týždňa pracovalo? <small>1 = zle, 5 = výborne</small></span>
            ${seg('overall', [1, 2, 3, 4, 5].map((n) => [n, n]), r.overall)}</div>
          <div class="q"><span class="lbl">Jednotlivé časti</span><div class="areas">
            ${AREAS.map(([k, l]) => `<div class="area"><span>${l}</span>${seg(`a-${k}`, MOODS, a[k])}</div>`).join('')}
          </div></div>
          <div class="q"><label for="r-good">Čo fungovalo dobre?</label><textarea id="r-good" name="good" maxlength="4000">${esc(r.good)}</textarea></div>
          <div class="q"><label for="r-bad">Čo nefungovalo alebo bolo otravné?</label><textarea id="r-bad" name="bad" maxlength="4000">${esc(r.bad)}</textarea></div>
          <div class="q"><label for="r-wrong">Koľkokrát balík nebol tam, kde ukazoval Regál? <small>Ak ani raz, nechaj 0.</small></label>
            <input id="r-wrong" name="wrong_place" type="number" min="0" max="999" inputmode="numeric" value="${r.wrong_place ?? 0}"></div>
          <div class="q"><label for="r-ppd">Približne koľko balíkov denne? <small>Nepovinné</small></label>
            <input id="r-ppd" name="parcels_per_day" type="number" min="0" max="9999" inputmode="numeric" value="${r.parcels_per_day ?? ''}"></div>
          <div class="q"><label for="r-ideas">Nápady – čo by vám pomohlo?</label><textarea id="r-ideas" name="ideas" maxlength="4000">${esc(r.ideas)}</textarea></div>
          <div class="q"><label class="chk"><input type="checkbox" name="want_call"${r.want_call ? ' checked' : ''}> Prosíme o telefonát od správcu Regálu</label></div>
          <div class="actions"><button type="submit" class="go">${mine ? 'Uložiť zmeny' : 'Odoslať report'}</button><span class="status" data-status role="status"></span></div>
        </form>
      </section>
      ${hist.length ? `<section><h2>Predchádzajúce reporty</h2><ul class="hist">${hist.map((h) => `<li><button type="button" data-w="${h.week_start}"><span>${esc(weekLabel(h.week_start))}</span><span class="muted">${h.overall ? `celkovo ${h.overall}/5 · ` : ''}uložený ${esc(when(h.updated_at))}</span></button></li>`).join('')}</ul></section>` : ''}`;

    main.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', () => setWeek(b.dataset.w)));
    $('[data-form]', main).addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target, st = $('[data-status]', main), btn = $('.go', f);
      const num = (v) => (v === '' || v == null ? null : Math.max(0, Math.round(Number(v)) || 0));
      const areas = {};
      for (const [k] of AREAS) { const v = f.querySelector(`[name="a-${k}"]:checked`)?.value; if (v) areas[k] = v; }
      const row = {
        user_id: getUser().id, week_start: week, account_name: accountName.slice(0, 120),
        author: f.author.value.trim().slice(0, 80) || null,
        overall: num(f.querySelector('[name=overall]:checked')?.value), areas,
        good: f.good.value.trim() || null, bad: f.bad.value.trim() || null, ideas: f.ideas.value.trim() || null,
        wrong_place: num(f.wrong_place.value) ?? 0, parcels_per_day: num(f.parcels_per_day.value), want_call: f.want_call.checked,
      };
      if (row.author) localStorage.setItem(AUTHOR_KEY, row.author);
      btn.disabled = true; st.className = 'status'; st.textContent = 'Ukladám…';
      try {
        await rest.upsert('regal_reports', row, 'user_id,week_start');
        st.className = 'status ok'; st.textContent = 'Uložené ✓ Ďakujeme!';
        try { parent.postMessage({ type: 'regal-report-saved', week }, location.origin); } catch { /* nevadí */ }
        setTimeout(render, 1200);
      } catch (err) {
        st.className = 'status err'; st.textContent = `Nepodarilo sa uložiť: ${err.message || err}`; btn.disabled = false;
      }
    });
  }

  // -------------------------------------------------------------------------------------------- prehľad pre správcu
  async function renderAdmin() {
    $('[data-weeknav]').hidden = true;
    const rows = await rest.select('regal_reports', 'select=*&order=week_start.desc,updated_at.desc&limit=200');
    if (!rows.length) { main.innerHTML = '<section><h2>Reporty výdajní</h2><p class="lead">Zatiaľ žiadny report. Výdajne ho vypĺňajú na začiatku týždňa v Regáli (Týždenný report).</p></section>'; return; }
    const byWeek = new Map();
    for (const r of rows) { if (!byWeek.has(r.week_start)) byWeek.set(r.week_start, []); byWeek.get(r.week_start).push(r); }
    const moodTag = (k, l, v) => { const m = MOODS.find((x) => x[0] === v); return m ? `<span class="tag ${m[2]}">${esc(l)}: ${esc(m[1].toLowerCase())}</span>` : ''; };
    const txt = (t, v) => (v ? `<div class="txt"><b>${t}</b><p>${esc(v)}</p></div>` : '');
    main.innerHTML = `<section><h2>Reporty výdajní</h2><p class="lead">Výdajne ich vypĺňajú na začiatku týždňa za minulý týždeň. Najnovšie hore.</p></section>
      ${[...byWeek].map(([w, list]) => `<p class="wk">Týždeň ${esc(weekLabel(w))}</p>${list.map((r) => `
        <article class="rep">
          <div class="rep-head"><b>${esc(r.account_name || 'Výdajňa')}</b>${r.author ? `<span>${esc(r.author)}</span>` : ''}<span class="muted">${esc(when(r.updated_at))}</span></div>
          <div class="tags">
            ${r.want_call ? '<span class="tag call">Chcú telefonát</span>' : ''}
            ${r.overall ? `<span class="tag ${r.overall >= 4 ? 'good' : r.overall === 3 ? 'mid' : 'bad'}">Celkovo ${r.overall}/5</span>` : ''}
            ${r.wrong_place ? `<span class="tag bad">Balík nebol na mieste: ${r.wrong_place}×</span>` : ''}
            ${r.parcels_per_day ? `<span class="tag">~${r.parcels_per_day} balíkov/deň</span>` : ''}
            ${AREAS.map(([k, l]) => moodTag(k, l, (r.areas || {})[k])).join('')}
          </div>
          ${txt('Dobre', r.good)}${txt('Zle / otravné', r.bad)}${txt('Nápady', r.ideas)}
        </article>`).join('')}`).join('')}`;
  }

  onSessionChange(() => render());
  render();
}
