// Regál – konfigurácia
// ---------------------------------------------------------------
// Supabase URL a anon (publishable) kľúč môžeš vyplniť tu, alebo ich
// aplikácia pri prvom spustení vypýta a uloží v prehliadači.
// Anon kľúč je verejný – bezpečnosť zabezpečujú pravidlá RLS v databáze.
// NIKDY sem nevkladaj service_role kľúč.
// ---------------------------------------------------------------

export const APP_VERSION = '1.2.17';

const BUILT_IN = {
  supabaseUrl: 'https://pudvswjifctcskujrzlr.supabase.co',          // projekt balik-evidencia-zasielok
  supabaseAnonKey: 'sb_publishable_1uf5XK4NkDNF1OussTFXGA_pZQFwYkg',  // verejný publishable kľúč
};

const CONFIG_KEY = 'regal.config.v1';

export function getConfig() {
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}'); } catch { stored = {}; }
  // ručne zmenené pripojenie (Menu → Pripojenie k databáze) má prednosť pred vstavaným
  const useStored = Boolean(stored.supabaseUrl && stored.supabaseAnonKey);
  const supabaseUrl = ((useStored ? stored.supabaseUrl : BUILT_IN.supabaseUrl) || '').replace(/\/+$/, '');
  const supabaseAnonKey = (useStored ? stored.supabaseAnonKey : BUILT_IN.supabaseAnonKey) || '';
  return { supabaseUrl, supabaseAnonKey, builtIn: Boolean(BUILT_IN.supabaseUrl) };
}

export function saveConfig({ supabaseUrl, supabaseAnonKey }) {
  const url = String(supabaseUrl || '').trim().replace(/\/+$/, '');
  const key = String(supabaseAnonKey || '').trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url)) {
    throw new Error('Adresa musí vyzerať ako https://xxxx.supabase.co');
  }
  if (key.length < 20) throw new Error('Kľúč je príliš krátky – skopíruj anon / publishable key.');
  if (looksLikeServiceRole(key)) {
    throw new Error('Toto je tajný service_role kľúč. Do aplikácie patrí iba anon / publishable kľúč.');
  }
  localStorage.setItem(CONFIG_KEY, JSON.stringify({ supabaseUrl: url, supabaseAnonKey: key }));
}

function looksLikeServiceRole(key) {
  if (key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.role === 'service_role';
  } catch { return false; }
}

export const LOCATIONS = {
  table:   { label: 'Na stole',        short: 'Stôl' },
  front:   { label: 'Pred stolom',     short: 'Pred stolom' },
  shelf:   { label: 'Na polici',       short: 'Police' },
  allegro: { label: 'Allegro polica',  short: 'Allegro' },
};

export const PACKAGE_TYPES = {
  box: { label: 'Krabica' },
  bag: { label: 'Sáčok' },
};

// Skupiny sektorov na policiach (počet sektorov v skupine) – zhodné s pôvodnou aplikáciou.
// Každý účet (výdajňa) môže mať vlastné rozloženie: zones.shelves = { S1: 1, S2: 1, … } a
// zones.areas = { front: 'Pri dverách' } (iba vymenované plochy, s vlastným názvom). Bez nich platí toto.
const DEFAULT_SHELVES = { A: 4, B: 4, C: 3, D: 4, E: 2, F: 2 };
export const SHELF_GROUPS = { ...DEFAULT_SHELVES };   // mení sa na mieste podľa účtu (applyLayout)
const AREA_TEXT = {
  table:   { label: 'Na stole', short: 'Stôl', place: 'Pracovný stôl', btn: 'Na stôl' },
  front:   { label: 'Pred stolom', short: 'Pred stolom', place: 'Pred stolom', btn: 'Pred stôl' },
  allegro: { label: 'Allegro polica', short: 'Allegro', place: 'Allegro polica', btn: 'Allegro' },
};
export const AREA_KEYS = ['table', 'front', 'allegro'];
export const ACTIVE_AREAS = new Set(AREA_KEYS);
const areaCustom = {};
/** Názov sektora: pri polici s jediným sektorom je to názov police (S1), inak A1, A2… */
export function sectorName(group, idx, n) { return n === 1 ? group : `${group}${idx}`; }
/** Všetky sektory v poradí políc. */
export function sectorList() {
  return Object.entries(SHELF_GROUPS).flatMap(([g, n]) => Array.from({ length: n }, (_, i) => sectorName(g, i + 1, n)));
}
/** Má účet túto plochu (stôl / pred stolom / Allegro)? */
export const hasArea = (k) => ACTIVE_AREAS.has(k);
/** Názov plochy: kind = 'label' (Na stole), 'short' (Stôl), 'place' (Pracovný stôl). */
/** Má plocha vlastný názov od výdajne? */
export const isCustomArea = (k) => Boolean(areaCustom[k]);
export function areaName(k, kind = 'short') { return areaCustom[k] || AREA_TEXT[k]?.[kind] || k; }

function validShelves(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out = {};
  for (const [k, n] of Object.entries(v)) {
    if (!/^[A-Z][A-Z0-9]{0,3}$/.test(k) || !Number.isInteger(n) || n < 1 || n > 12) return null;
    out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}
let layoutKey = '';
const layoutListeners = new Set();
/** Zavolá fn po zmene rozloženia (iný účet / nová mapa). */
export function onLayoutChange(fn) { layoutListeners.add(fn); return () => layoutListeners.delete(fn); }
/** Nastaví rozloženie podľa mapy účtu. Vráti true, ak sa niečo zmenilo. */
export function applyLayout(zones) {
  const shelves = validShelves(zones?.shelves) || DEFAULT_SHELVES;
  const areas = zones?.areas && typeof zones.areas === 'object' && !Array.isArray(zones.areas) ? zones.areas : null;
  const key = JSON.stringify([shelves, areas]);
  if (key === layoutKey) return false;
  layoutKey = key;
  for (const k of Object.keys(SHELF_GROUPS)) delete SHELF_GROUPS[k];
  Object.assign(SHELF_GROUPS, shelves);
  ACTIVE_AREAS.clear();
  for (const k of AREA_KEYS) {
    const on = !areas || Object.prototype.hasOwnProperty.call(areas, k);
    if (on) ACTIVE_AREAS.add(k);
    const custom = areas && typeof areas[k] === 'string' && areas[k].trim() ? areas[k].trim().slice(0, 24) : '';
    if (custom) areaCustom[k] = custom; else delete areaCustom[k];
    LOCATIONS[k].label = custom || AREA_TEXT[k].label;
    LOCATIONS[k].short = custom || AREA_TEXT[k].short;
  }
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.areas = [...ACTIVE_AREAS].join(' ');
    for (const el of document.querySelectorAll('[data-area-name]')) el.textContent = areaName(el.dataset.areaName, el.dataset.kind || 'short');
  }
  for (const fn of layoutListeners) { try { fn(); } catch (e) { console.error(e); } }
  return true;
}
export const SECTORS = sectorList();   // predvolené sektory (pre staré použitie); aktuálne → sectorList()

// Fotka pracoviska dodaná s aplikáciou (police + stôl zhora + Allegro). Zóny k nej sú uložené v databáze.
// Ak používateľ nahrá vlastnú fotku, má prednosť.
// Mapa je schéma ako v pôvodnej aplikácii; fotka sa zobrazí iba ak ju používateľ nahrá (Menu).
export const DEFAULT_PHOTO = null;

export const REQUEST_TIMEOUT_MS = 15000;
export const SYNC_INTERVAL_MS = 25000;
export const FULL_RECONCILE_MS = 15 * 60 * 1000;

// Pomoc a kontakt (stránka Pomoc v Regáli a okno rozšírenia). E-mail doplní správca (prázdny = nezobrazí sa).
export const HELP_CONTACT = { name: 'Tomáš Janderla', tel: '0908 136 046', telHref: '+421908136046', mail: '', hours: 'nonstop' };
