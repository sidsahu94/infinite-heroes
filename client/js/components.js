/**
 * INFINITE HEROES: Unified Master UI Component Primitives & Custom Iconography
 * ----------------------------------------------------------------------------
 * Provides consistent HTML/SVG builders for cards, chips, stat rows, skeletons,
 * empty/error states, and custom tactical military-fantasy SVG icons.
 */

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export const TACTICAL_ICONS = {
  command: '<path d="M3 11L12 3l9 8v10h-6v-6H9v6H3z"/>',
  heroes: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-7 8-7s8 3 8 7"/>',
  loadout: '<path d="M4 7h16v10H4z"/><path d="M8 7V4h8v3M12 10v4M10 12h4"/>',
  missions: '<path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z"/><path d="M9 12l2 2 4-4"/>',
  squad: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="10" r="2.5"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M15 20c0-2 1-4 3-4.5"/>',
  pass: '<path d="M12 2l3 6 6 .9-4.5 4.4 1 6.2L12 16.5 6.5 19.5l1-6.2L3 8.9 9 8z"/>',
  social: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  hq: '<path d="M3 10l9-6 9 6v10H3z"/><path d="M9 20v-6h6v6"/>',
  studio: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  skills: '<polygon points="12 2 15 9 22 9 17 14 19 21 12 17 5 21 7 14 2 9 9 9"/>',
  cosmetics: '<path d="M6 3h12l3 6-9 12L3 9z"/>',
  records: '<path d="M4 19V5M4 19h16"/><rect x="7" y="11" width="3" height="8"/><rect x="12" y="7" width="3" height="12"/><rect x="17" y="14" width="3" height="5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>',
  crosshair: '<circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5v2a3 3 0 0 0 3 3M16 6h3v2a3 3 0 0 1-3 3M12 13v4M9 20h6"/>',
};

export function iconSvg(name, size = 16, cls = '') {
  const path = TACTICAL_ICONS[name] || TACTICAL_ICONS.command;
  return `<svg class="${esc(cls)}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${path}</svg>`;
}

export function chip(label, tone = '') {
  return `<span class="chip ${esc(tone)}">${esc(label)}</span>`;
}

export function statRow(label, value, valueClass = '') {
  return `<div class="stat-row"><span class="k">${esc(label)}</span><span class="v ${esc(valueClass)}">${esc(value)}</span></div>`;
}

export function skeletonLines(count = 3) {
  let out = '';
  for (let i = 0; i < count; i++) {
    out += `<div class="skeleton-line${i === count - 1 ? ' short' : ''}"></div>`;
  }
  return out;
}

export function emptyState(message, subtitle = '') {
  return `<div class="empty-state"><p>${esc(message)}</p>${subtitle ? `<p class="text-faint mt-8" style="font-size:11px">${esc(subtitle)}</p>` : ''}</div>`;
}

export function errorState(message) {
  return `<div class="error-state">${esc(message || 'Unable to load section.')}</div>`;
}

export default { esc, TACTICAL_ICONS, iconSvg, chip, statRow, skeletonLines, emptyState, errorState };
