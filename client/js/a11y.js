/**
 * INFINITE HEROES: Accessibility layer.
 *
 * Three preferences that actually do something, plus screen-reader announcements.
 *
 * Design notes:
 *  · Preferences persist in localStorage and are applied on boot BEFORE first paint
 *    of the hub, so a player who needs reduced motion never gets one flash of it.
 *  · The OS preference (`prefers-reduced-motion`) is the DEFAULT, not an override:
 *    a player who already told their OS should not have to say it again here.
 *  · Announcements go through two live regions. `polite` for status, `assertive`
 *    for alerts: using assertive for routine text makes a screen reader unusable.
 */

const KEY = 'ih_a11y';
const DEFAULTS = { reduceMotion: null, highContrast: false, textSize: 0 };

/** Read the OS "reduce motion" setting. Returns boolean. */
export function osPrefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function loadPrefs() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    // Corrupt prefs must not break boot; fall through to defaults.
    stored = {};
  }
  const prefs = { ...DEFAULTS, ...stored };
  // An explicit user choice wins; otherwise follow the OS.
  if (prefs.reduceMotion === null) prefs.reduceMotion = osPrefersReducedMotion();
  return prefs;
}

export function savePrefs(prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable (private mode); the session still works.
  }
}

/**
 * Apply a prefs object to the document.
 * Everything is driven by classes + CSS custom properties on <html> so that the
 * stylesheet, not JavaScript, owns the visual result.
 */
export function applyPrefs(prefs) {
  const root = document.documentElement;
  root.classList.toggle('a11y-reduce-motion', !!prefs.reduceMotion);
  root.classList.toggle('a11y-high-contrast', !!prefs.highContrast);
  root.classList.remove('a11y-text-1', 'a11y-text-2');
  if (prefs.textSize === 1) root.classList.add('a11y-text-1');
  if (prefs.textSize === 2) root.classList.add('a11y-text-2');
  root.dataset.textSize = String(prefs.textSize);
}

/** Announce a status message to screen readers (polite: waits its turn). */
export function announce(message) {
  const el = document.getElementById('sr-status');
  if (!el) return;
  // Clear first so an identical consecutive message is re-announced.
  el.textContent = '';
  requestAnimationFrame(() => { el.textContent = String(message); });
}

/** Announce something urgent (assertive: interrupts). Use sparingly. */
export function alertScreenReader(message) {
  const el = document.getElementById('sr-alert');
  if (!el) return;
  el.textContent = '';
  requestAnimationFrame(() => { el.textContent = String(message); });
}

/** True if motion should be suppressed right now. Cheap enough to call per frame. */
export function reducedMotion() {
  return document.documentElement.classList.contains('a11y-reduce-motion');
}

/**
 * Wire the Settings-view controls to the prefs object.
 * Called once from main.js after the DOM exists.
 */
export function initA11yControls({ onChange } = {}) {
  const prefs = loadPrefs();
  applyPrefs(prefs);

  const mark = (segId, attr, value) => {
    const seg = document.getElementById(segId);
    if (!seg) return;
    for (const b of seg.querySelectorAll('button')) {
      b.classList.toggle('active', b.dataset[attr] === String(value));
      b.setAttribute('aria-pressed', String(b.dataset[attr] === String(value)));
    }
  };

  const sync = () => {
    mark('motion-toggle', 'm', prefs.reduceMotion ? 1 : 0);
    mark('contrast-toggle', 'c', prefs.highContrast ? 1 : 0);
    mark('textsize-toggle', 't', prefs.textSize);
  };

  const update = (patch) => {
    Object.assign(prefs, patch);
    savePrefs(prefs);
    applyPrefs(prefs);
    sync();
    onChange?.(prefs);
  };

  document.getElementById('motion-toggle')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    update({ reduceMotion: b.dataset.m === '1' });
    announce(prefs.reduceMotion ? 'Reduced motion enabled.' : 'Reduced motion disabled.');
  });

  document.getElementById('contrast-toggle')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-c]');
    if (!b) return;
    update({ highContrast: b.dataset.c === '1' });
    announce(prefs.highContrast ? 'High contrast enabled.' : 'High contrast disabled.');
  });

  document.getElementById('textsize-toggle')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-t]');
    if (!b) return;
    update({ textSize: Number(b.dataset.t) });
    announce(`Text size set to ${['default', 'large', 'largest'][prefs.textSize]}.`);
  });

  // Follow live OS changes only while the player has not made an explicit choice.
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    mq.addEventListener?.('change', (ev) => {
      const stored = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } })();
      if (stored.reduceMotion !== undefined && stored.reduceMotion !== null) return; // explicit choice
      prefs.reduceMotion = ev.matches;
      applyPrefs(prefs);
      sync();
    });
  }

  sync();
  return { prefs, update };
}

export default { initA11yControls, announce, alertScreenReader, reducedMotion, loadPrefs, applyPrefs };
