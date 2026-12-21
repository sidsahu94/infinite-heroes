/**
 * Skill rating engine — pure-function tests.
 *
 * These pin the properties that make a rating system fair, not just the arithmetic:
 * a win must always be rewarded, a loss always cost, upsets must pay more than
 * expected wins, and the floor must be unreachable-by-accident.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyResult, rateTeamMatch, expectedScore, kFactor, tierFor, TIERS,
  acceptanceWindow, withinWindow, START_RATING, MIN_RATING,
} from '../../shared/rating.js';

test('equal ratings predict a coin flip', () => {
  assert.equal(expectedScore(1200, 1200), 0.5);
});

test('the higher-rated player is favoured', () => {
  assert.ok(expectedScore(1400, 1200) > 0.5);
  assert.ok(expectedScore(1200, 1400) < 0.5);
});

test('a win always gains and a loss always costs', () => {
  for (const rating of [100, 900, 1000, 1500, 2400]) {
    for (const matches of [0, 5, 15, 100]) {
      const win = applyResult({ rating, matches, opponent: rating, score: 1 });
      const loss = applyResult({ rating, matches, opponent: rating, score: 0 });
      assert.ok(win.delta > 0, `win must gain at rating ${rating}/${matches} matches`);
      if (rating > MIN_RATING) {
        assert.ok(loss.delta < 0, `loss must cost at rating ${rating}/${matches} matches`);
      } else {
        // At the floor there is nothing left to take; the honest answer is 0, not
        // a negative delta the player never paid.
        assert.equal(loss.delta, 0, 'a loss at the rating floor costs nothing but is still recorded');
      }
    }
  }
});

test('an upset pays more than an expected win', () => {
  const underdog = applyResult({ rating: 1000, matches: 40, opponent: 1600, score: 1 });
  const favourite = applyResult({ rating: 1600, matches: 40, opponent: 1000, score: 1 });
  assert.ok(underdog.delta > favourite.delta,
    `upset (+${underdog.delta}) should pay more than a favourite's expected win (+${favourite.delta})`);
});

test('new accounts move faster than settled ones', () => {
  assert.equal(kFactor(0), 40);
  assert.equal(kFactor(9), 40);
  assert.equal(kFactor(10), 24);
  assert.equal(kFactor(30), 16);
  assert.ok(kFactor(0) > kFactor(30));
});

test('the rating floor can never be undercut', () => {
  // Repeatedly lose from the floor with maximum K.
  let rating = MIN_RATING;
  for (let i = 0; i < 50; i++) {
    rating = applyResult({ rating, matches: 0, opponent: 3000, score: 0 }).rating;
    assert.ok(rating >= MIN_RATING, `rating fell below the floor: ${rating}`);
  }
});

test('ratings stay exact integers (no float drift over a season)', () => {
  let rating = START_RATING;
  for (let i = 0; i < 2000; i++) {
    rating = applyResult({ rating, matches: 40, opponent: 1000 + (i % 400), score: i % 2 }).rating;
    assert.ok(Number.isInteger(rating), `rating drifted to a float: ${rating}`);
  }
});

test('a team match rates every participant exactly once', () => {
  const winners = [{ userId: 1, rating: 1200, matches: 5 }, { userId: 2, rating: 1150, matches: 5 }];
  const losers = [{ userId: 3, rating: 1180, matches: 5 }];
  const out = rateTeamMatch({ winners, losers });
  assert.equal(out.length, 3);
  assert.deepEqual(new Set(out.map((o) => o.userId)), new Set([1, 2, 3]));
  for (const p of out.filter((o) => [1, 2].includes(o.userId))) assert.ok(p.delta > 0, 'winners gain');
  for (const p of out.filter((o) => o.userId === 3)) assert.ok(p.delta < 0, 'losers lose');
});

test('teammates are rated individually against the opposing mean', () => {
  // A 1000 player winning alongside a 1600 player against a 1300 mean is a bigger
  // upset than the 1600 player winning, and must therefore pay more. Sharing one
  // delta across a squad would flatten that away.
  const out = rateTeamMatch({
    winners: [{ userId: 1, rating: 1600, matches: 40 }, { userId: 2, rating: 1000, matches: 40 }],
    losers: [{ userId: 3, rating: 1300, matches: 40 }, { userId: 4, rating: 1300, matches: 40 }],
  });
  const strong = out.find((o) => o.userId === 1);
  const weak = out.find((o) => o.userId === 2);
  assert.ok(weak.delta > strong.delta,
    `the weaker teammate should gain more (${weak.delta}) than the stronger (${strong.delta})`);
});

test('an even team match is symmetric', () => {
  const out = rateTeamMatch({
    winners: [{ userId: 1, rating: 1200, matches: 40 }],
    losers: [{ userId: 2, rating: 1200, matches: 40 }],
  });
  const w = out.find((o) => o.userId === 1);
  const l = out.find((o) => o.userId === 2);
  assert.equal(w.delta, -l.delta, 'equal ratings must produce mirrored deltas');
});

test('duplicate participants are refused', () => {
  assert.throws(() => rateTeamMatch({
    winners: [{ userId: 1, rating: 1200, matches: 1 }],
    losers: [{ userId: 1, rating: 1200, matches: 1 }],
  }), /duplicate participant/);
});

test('an empty team is refused', () => {
  assert.throws(() => rateTeamMatch({ winners: [], losers: [{ userId: 1, rating: 1000, matches: 0 }] }));
});

test('invalid input is rejected rather than silently coerced', () => {
  assert.throws(() => applyResult({ rating: NaN, matches: 0, opponent: 1000, score: 1 }), TypeError);
  assert.throws(() => applyResult({ rating: 1000, matches: 0, opponent: null, score: 1 }), TypeError);
  assert.throws(() => applyResult({ rating: 1000, matches: 0, opponent: 1000, score: 0.7 }), RangeError);
});

test('every rating maps to exactly one tier, with no gaps', () => {
  for (const t of TIERS) {
    assert.equal(tierFor(t.min).id, t.id, `boundary ${t.min} should be ${t.id}`);
  }
  for (let r = 0; r <= 2200; r += 1) {
    const t = tierFor(r);
    assert.ok(r >= t.min && r <= t.max, `rating ${r} not contained in its tier ${t.id}`);
  }
  assert.equal(tierFor(START_RATING).id, 'bronze', 'a new account starts in Bronze — they are a beginner');
});

test('the acceptance window widens with wait time but is capped', () => {
  assert.equal(acceptanceWindow(0), 120);
  assert.ok(acceptanceWindow(5000) > acceptanceWindow(0), 'waiting widens the window');
  assert.equal(acceptanceWindow(3600_000), 1200, "the window is capped so queues converge");
});

test('two evenly-rated players are always within each other\'s window', () => {
  const now = Date.now();
  const a = { rating: 1200, joinedAt: now };
  const b = { rating: 1200, joinedAt: now };
  assert.ok(withinWindow(a, b, now));
});

test('far-apart ratings are refused immediately but accepted after waiting', () => {
  const now = Date.now();
  const a = { rating: 1000, joinedAt: now };
  const b = { rating: 1600, joinedAt: now };
  assert.equal(withinWindow(a, b, now), false, 'a 600-point gap must not match instantly');
  assert.equal(withinWindow(a, b, now + 60_000), true, 'but it should after a long wait');
});
