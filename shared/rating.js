/**
 * INFINITE HEROES — Skill rating engine.
 *
 * Design notes (why this shape):
 *
 *  · Elo, not a hidden proprietary score. Players can explain and predict it, which
 *    is a fairness property, not a simplification.
 *  · K-factor is provisional-aware: new accounts move fast (K=40) so a skilled
 *    newcomer is not stuck farming beginners for 50 matches, then settle (K=16)
 *    so a bad night cannot erase a season.
 *  · Team results use the mean team rating, so a carry cannot inflate alone and a
 *    weak link is not individually punished for a loss caused by others.
 *  · Everything is a PURE FUNCTION. No clock, no database, no I/O. That is what
 *    makes it unit-testable, which is the only reason to trust it.
 *
 * The rating is deliberately NOT derived from player level. Level measures time
 * played; rating measures who you beat. Using level for matchmaking (the previous
 * behaviour, via a plain FIFO queue) let veterans farm new accounts.
 */

/** Starting rating for a new account. */
export const START_RATING = 1000;

/** Rating floor — nobody is driven below this, so a bad run is always recoverable. */
export const MIN_RATING = 100;

/** Provisional thresholds, in rated matches played. */
const PROVISIONAL_MATCHES = 10;
const ESTABLISHED_MATCHES = 30;

/** K-factor by experience. */
export function kFactor(matchesPlayed) {
  if (matchesPlayed < PROVISIONAL_MATCHES) return 40;
  if (matchesPlayed < ESTABLISHED_MATCHES) return 24;
  return 16;
}

/**
 * Expected score for player A vs player B, both on the same scale.
 * Standard Elo logistic. Returns 0..1.
 */
export function expectedScore(ratingA, ratingB) {
  return 1 / (1 + 10 ** ((ratingB - ratingA) / 400));
}

/**
 * New rating after one result.
 * @param {object} p
 * @param {number} p.rating      current rating
 * @param {number} p.matches     rated matches played (drives K)
 * @param {number} p.opponent    opponent (or mean opponent team) rating
 * @param {number} p.score       actual score: 1 win, 0.5 draw, 0 loss
 * @returns {{rating:number, delta:number, k:number, expected:number}}
 */
export function applyResult({ rating, matches = 0, opponent, score }) {
  if (!Number.isFinite(rating)) throw new TypeError('rating must be a finite number');
  if (!Number.isFinite(opponent)) throw new TypeError('opponent rating must be a finite number');
  if (![0, 0.5, 1].includes(score)) throw new RangeError(`score must be 0, 0.5 or 1 (got ${score})`);

  const k = kFactor(matches);
  const expected = expectedScore(rating, opponent);
  // Rounded to an integer so stored ratings stay exact integers — no float drift
  // accumulating across a season, no "why is my rating 1043.0000000001".
  const raw = rating + k * (score - expected);
  let next = Math.max(MIN_RATING, Math.round(raw));
  // At the floor a further loss cannot take anything more; report delta 0 rather
  // than a negative number the player never actually paid.
  if (next < MIN_RATING) next = MIN_RATING;
  return { rating: next, delta: next - rating, k, expected };
}

/**
 * Rate a completed team match.
 *
 * @param {object} p
 * @param {Array<{userId:number, rating:number, matches:number}>} p.winners
 * @param {Array<{userId:number, rating:number, matches:number}>} p.losers
 * @param {boolean} [p.draw]
 * @returns {Array<{userId:number, before:number, after:number, delta:number, k:number}>}
 */
export function rateTeamMatch({ winners, losers, draw = false }) {
  if (!winners?.length || !losers?.length) {
    throw new Error('rateTeamMatch requires at least one winner and one loser');
  }
  const seen = new Set();
  for (const p of [...winners, ...losers]) {
    if (seen.has(p.userId)) throw new Error(`duplicate participant ${p.userId} in one match`);
    seen.add(p.userId);
  }

  const mean = (arr) => arr.reduce((s, p) => s + p.rating, 0) / arr.length;
  const winnerMean = mean(winners);
  const loserMean = mean(losers);

  const score = draw ? 0.5 : 1;

  // Each player is rated against the opposing team's MEAN as the opponent, but
  // using THEIR OWN rating as the reference point. This is the correct model:
  // a 1000 player on a winning team is a big upset and pays well; a 1600 player
  // on the same team was expected to win and gains little. Sharing one delta
  // across teammates would make every member of a squad identical on paper,
  // which is not what happened in the match.
  const out = [];
  for (const p of winners) {
    const r = applyResult({ rating: p.rating, matches: p.matches, opponent: loserMean, score });
    out.push({ userId: p.userId, before: p.rating, after: r.rating, delta: r.delta, k: r.k });
  }
  for (const p of losers) {
    const r = applyResult({ rating: p.rating, matches: p.matches, opponent: winnerMean, score: 1 - score });
    out.push({ userId: p.userId, before: p.rating, after: r.rating, delta: r.delta, k: r.k });
  }
  return out;
}

/**
 * Rating is not displayed raw to players; it maps to a named tier. Keeping the
 * mapping in shared code means the client and server can never disagree about
 * what "Diamond" means.
 */
export const TIERS = [
  // A new account starts at START_RATING (1000) and must therefore land in Bronze:
  // a brand-new player is a beginner, and showing them "Silver" on day one would
  // misrepresent their standing.
  { id: 'bronze',   name: 'Bronze',   min: 0,    max: 1099 },
  { id: 'silver',   name: 'Silver',   min: 1100, max: 1249 },
  { id: 'gold',     name: 'Gold',     min: 1250, max: 1399 },
  { id: 'platinum', name: 'Platinum', min: 1400, max: 1549 },
  { id: 'diamond',  name: 'Diamond',  min: 1550, max: 1699 },
  { id: 'ascendant',name: 'Ascendant',min: 1700, max: Infinity },
];

export function tierFor(rating) {
  return TIERS.find((t) => rating >= t.min && rating <= t.max) || TIERS[0];
}

/**
 * Matchmaking acceptance window, in rating points.
 *
 * Widens with the time a player has been waiting, which is the correct trade-off:
 * a fair match immediately is better, but nobody should wait forever for a perfect
 * one. Caps at MAX_WINDOW so the queue still converges.
 *
 * The cap is generous (1200) because these missions are CO-OP PVE, not ranked PvP.
 * A veteran and a beginner in the same squad is a good outcome — the beginner gets
 * carried and learns the map. The harm that skill matching prevents here is not
 * "unfair competition", it is the old FIFO behaviour where a first-time player was
 * silently dropped into a lobby of experts with no warning. A tight cap would
 * instead deadlock small populations, which is a worse failure: nobody plays.
 * Ranked PvP, when it exists, must use its own far tighter window.
 */
export const MATCH_WINDOW = { base: 120, growthPerSec: 40, max: 1200 };

export function acceptanceWindow(waitMs) {
  const grown = MATCH_WINDOW.base + (waitMs / 1000) * MATCH_WINDOW.growthPerSec;
  return Math.min(MATCH_WINDOW.max, Math.round(grown));
}

/** True if two players are acceptable opponents given both wait times. */
export function withinWindow(a, b, nowMs = Date.now()) {
  const gap = Math.abs(a.rating - b.rating);
  // The more patient of the two governs — a long-waiting player accepts wider.
  const window = Math.max(acceptanceWindow(nowMs - a.joinedAt), acceptanceWindow(nowMs - b.joinedAt));
  return gap <= window;
}
