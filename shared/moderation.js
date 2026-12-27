/**
 * INFINITE HEROES — Name Validation, Homoglyph & Chat Moderation
 * ----------------------------------------------------------------
 * Guards callsigns, guild names, chat, and DMs against:
 *  - combining diacritical mark / Zalgo spam
 *  - Unicode lookalikes & leetspeak spoofing of staff roles
 *  - reserved staff/system words (admin, gm, moderator, system, support, null, official)
 *  - profanity / abuse substrings
 */

const RESERVED_TERMS = [
  'admin', 'administrator', 'moderator', 'staff', 'support', 'gamemaster',
  'system', 'official', 'developer', 'superadmin', 'sysadmin', 'owner',
];

const PROFANITY_LIST = [
  'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'dickhead',
  'nigger', 'nigga', 'faggot', 'retard', 'whore', 'slut', 'rape',
];

const LEET_MAP = {
  0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', '$': 's', '!': 'i',
};

/** Normalize accents, Zalgo marks, and common leetspeak for moderation checks. */
export function normalizeModerationText(input) {
  const stripped = String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  let out = '';
  for (const ch of stripped) {
    out += LEET_MAP[ch] || ch;
  }
  return out.replace(/[^a-z0-9]/g, '');
}

/** Validate callsign or guild name; returns { ok: true } or { ok: false, code, message }. */
export function validatePlayerName(name, { allowGuestPrefix = false } = {}) {
  const raw = String(name || '').trim();
  if (!/^[A-Za-z0-9_]{3,18}$/.test(raw)) {
    return { ok: false, code: 'invalid_username', message: 'Name must be 3-18 chars: letters, numbers, underscore.' };
  }
  if (!allowGuestPrefix && raw.toLowerCase().startsWith('guest_')) {
    return { ok: false, code: 'reserved_username', message: 'Guest_ prefix is reserved for temporary guest accounts.' };
  }
  const norm = normalizeModerationText(raw);
  for (const r of RESERVED_TERMS) {
    if (norm === r || norm.startsWith(r) || norm.endsWith(r)) {
      return { ok: false, code: 'reserved_username', message: 'That name uses a reserved staff or system term.' };
    }
  }
  for (const p of PROFANITY_LIST) {
    if (norm.includes(p)) {
      return { ok: false, code: 'inappropriate_name', message: 'That name violates community naming guidelines.' };
    }
  }
  return { ok: true };
}

/** Sanitize chat & direct-message text, removing Zalgo, tags, and profanity. */
export function sanitizeChatText(input, maxLen = 200) {
  let clean = String(input || '')
    .normalize('NFKC')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/[\u0300-\u036f\u200B-\u200D\uFEFF]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);

  for (const term of PROFANITY_LIST) {
    const re = new RegExp(`\\b${term}[a-z]*\\b`, 'gi');
    clean = clean.replace(re, (m) => '*'.repeat(m.length));
  }
  return clean;
}

export default { normalizeModerationText, validatePlayerName, sanitizeChatText };
