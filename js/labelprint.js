// Regál – štítok zásielky (čiarový kód Code 128 + číslo) a tlač priamo z tejto stránky.
// Používa ho okno „Regál – tlač štítkov“ (tlac.html) aj aplikácia (tlač na tomto zariadení).
import { code128Widths, code128Svg } from './code128.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Štítok 62 × 29 mm: modul 3 alebo 2 body tlačiarne 300 dpi – podľa dĺžky čísla. */
export function labelHtml(code, caption) {
  const modules = code128Widths(code).reduce((a, b) => a + b, 0) + 20;
  const module = modules * 0.254 <= 56 ? 0.254 : 0.1693;
  return `<div class="lbl">${code128Svg(code, { module, height: 14, quiet: 10 })}<div class="num">${esc(caption)}</div></div>`;
}

const CSS = `
#regal-label-print { display: none; }
#regal-label-print .lbl { width: 62mm; height: 29mm; background: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1.2mm; padding: 1.5mm 2mm; overflow: hidden; }
#regal-label-print .lbl svg { display: block; }
#regal-label-print .num { font: 700 3.8mm ui-monospace, Consolas, 'Courier New', monospace; letter-spacing: .04em; color: #000; white-space: nowrap; }
@media print {
  @page { margin: 0; }
  html, body { background: #fff !important; }
  body.regal-printing > :not(#regal-label-print) { display: none !important; }
  body.regal-printing #regal-label-print { display: block; }
}`;

/** Vytlačí štítok cez okno tlače prehliadača (akákoľvek tlačiareň). */
export async function printLabelHere(code, caption) {
  if (!document.getElementById('regal-label-print-css')) {
    const st = document.createElement('style');
    st.id = 'regal-label-print-css';
    st.textContent = CSS;
    document.head.append(st);
  }
  let area = document.getElementById('regal-label-print');
  if (!area) { area = document.createElement('div'); area.id = 'regal-label-print'; document.body.append(area); }
  area.innerHTML = labelHtml(code, caption);
  // otvorené dialógy (štítok, menu) by sa inak tlačili – na chvíľu ich schováme triedou na body
  document.body.classList.add('regal-printing');
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  try { window.print(); } finally {
    setTimeout(() => document.body.classList.remove('regal-printing'), 500);
  }
}
