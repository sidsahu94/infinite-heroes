/**
 * Rating persistence — runs against a THROWAWAY database file.
 *
 * Never touches data/infinite-heroes.db. Proves the properties that matter for a
 * competitive ladder: ratings survive a restart, a match cannot rate someone
 * twice, and the history is a complete audit trail.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { openDatabase } from '../../server/db.js';
import Accounts from '../../server/accounts.js';
import { START_RATING } from '../../shared/rating.js';

const DIR = mkdtempSync(path.join(tmpdir(), 'ih-rating-'));
const DB_FILE = path.join(DIR, 'test.db');
const OPEN_DBS = [];
after(() => {
  for (const db of OPEN_DBS) { try { db.close(); } catch {} }
  rmSync(DIR, { recursive: true, force: true });
});

let seq = 0;
function makeUser(accounts, name) {
  seq += 1;
  // register() returns a profile object with userId at the top level.
  const profile = accounts.register({
    username: `${name}${seq}`,
    email: `${name}${seq}@example.test`,
    password: 'correct-horse-battery-staple',
  });
  return profile.userId;
}

function freshAccounts() {
  const db = openDatabase(DB_FILE);
  OPEN_DBS.push(db);
  return new Accounts(db);
}

test('a new account starts at the base rating and is provisional', () => {
  const acc = freshAccounts();
  const id = makeUser(acc, 'rookie');
  const r = acc.getRating(id);
  assert.equal(r.rating, START_RATING);
  assert.equal(r.matches, 0);
  assert.equal(r.provisional, true, 'a brand-new account must be flagged provisional');
  assert.equal(r.tier.id, 'bronze');
});

test('a win raises the winner and lowers the loser', () => {
  const acc = freshAccounts();
  const a = makeUser(acc, 'alphawin');
  const b = makeUser(acc, 'betalose');

  const deltas = acc.applyMatchRating({
    matchKey: 'match-alpha-1',
    winners: [{ userId: a }],
    losers: [{ userId: b }],
  });

  assert.equal(deltas.length, 2);
  const aw = acc.getRating(a);
  const bl = acc.getRating(b);
  assert.ok(aw.rating > START_RATING, `winner ${aw.rating} should exceed ${START_RATING}`);
  assert.ok(bl.rating < START_RATING, `loser ${bl.rating} should be below ${START_RATING}`);
  assert.equal(aw.wins, 1);
  assert.equal(bl.losses, 1);
  assert.equal(aw.peakRating, aw.rating);
});

test('the same match can never rate a player twice (idempotency)', () => {
  const acc = freshAccounts();
  const a = makeUser(acc, 'dupewin');
  const b = makeUser(acc, 'dupclose');

  const first = acc.applyMatchRating({
    matchKey: 'match-idem-1',
    winners: [{ userId: a }], losers: [{ userId: b }],
  });
  assert.equal(first.length, 2);
  const afterFirst = acc.getRating(a).rating;

  // A duplicate result delivery (reconnect, retry) must change nothing.
  const second = acc.applyMatchRating({
    matchKey: 'match-idem-1',
    winners: [{ userId: a }], losers: [{ userId: b }],
  });
  assert.deepEqual(second, [], 'a replayed match returns no deltas');
  assert.equal(acc.getRating(a).rating, afterFirst, 'rating must be unchanged by the replay');
  assert.equal(acc.getRating(a).matches, 1, 'matches played must not double-count');

  // And the history holds exactly one entry, not two.
  assert.equal(acc.getRatingHistory(a).length, 1);
});

test('ratings survive a process restart', () => {
  const acc1 = freshAccounts();
  const a = makeUser(acc1, 'persistwin');
  const b = makeUser(acc1, 'persistlose');
  acc1.applyMatchRating({
    matchKey: 'match_persist_one',
    winners: [{ userId: a }], losers: [{ userId: b }],
  });
  const before = acc1.getRating(a);

  // Reopen the file from scratch — simulates a server restart.
  const acc2 = freshAccounts();
  const after = acc2.getRating(a);
  assert.equal(after.rating, before.rating, 'rating must be durable across restarts');
  assert.equal(after.matches, 1);
  assert.equal(after.wins, 1);
  assert.equal(acc2.getRatingHistory(a).length, 1, 'history must be durable too');
});

test('the history is a complete, ordered audit trail', () => {
  const acc = freshAccounts();
  const a = makeUser(acc, 'histwin');
  const b = makeUser(acc, 'histlose');

  for (let i = 0; i < 5; i++) {
    acc.applyMatchRating({
      matchKey: `match-hist-${i}`,
      winners: [{ userId: a }], losers: [{ userId: b }],
    });
  }
  const hist = acc.getRatingHistory(a, 10);
  assert.equal(hist.length, 5, 'every rated match appears in history');

  // Each entry must chain: the `after` of one match is the `before` of the next.
  const ordered = [...hist].reverse();
  for (let i = 1; i < ordered.length; i++) {
    assert.equal(ordered[i].before, ordered[i - 1].after,
      `history is discontinuous between match ${i - 1} and ${i}`);
  }
  // Every entry records the opponent and the delta consistency.
  for (const h of hist) {
    assert.equal(h.after - h.before, h.delta, 'delta must equal after - before');
    assert.ok(h.opponent_mean > 0);
    assert.equal(h.result, 'win');
  }
});

test('a peer rating is stored as an integer, never a float', () => {
  const acc = freshAccounts();
  const a = makeUser(acc, 'intwin');
  const b = makeUser(acc, 'intlose');
  for (let i = 0; i < 25; i++) {
    acc.applyMatchRating({ matchKey: `int-${i}`, winners: [{ userId: a }], losers: [{ userId: b }] });
  }
  const r = acc.getRating(a);
  assert.ok(Number.isInteger(r.rating), `rating drifted to ${r.rating}`);
  assert.ok(Number.isInteger(r.peakRating));
});

test('the leaderboard ranks by rating and excludes unplayed accounts', () => {
  const acc = freshAccounts();
  const fresh = makeUser(acc, 'neverplayed');
  acc.getRating(fresh); // creates the row, but with 0 matches

  const strong = makeUser(acc, 'strong');
  const weak = makeUser(acc, 'weak');
  for (let i = 0; i < 6; i++) {
    acc.applyMatchRating({ matchKey: `lb-${i}`, winners: [{ userId: strong }], losers: [{ userId: weak }] });
  }

  const board = acc.getRatingLeaderboard(50);
  assert.ok(board.length >= 1, 'leaderboard should contain rated players');
  assert.ok(!board.some((b) => b.username.startsWith('neverplayed')),
    'an account with 0 rated matches must not appear on the ladder');

  const iStrong = board.findIndex((b) => b.username.startsWith('strong'));
  const iWeak = board.findIndex((b) => b.username.startsWith('weak'));
  assert.ok(iStrong >= 0 && iWeak >= 0);
  assert.ok(iStrong < iWeak, 'the winner must rank above the player they beat');
  assert.equal(board[0].rank, 1);
});

test('a 4v4 team match rates all eight participants exactly once', () => {
  const acc = freshAccounts();
  const winners = Array.from({ length: 4 }, (_, i) => ({ userId: makeUser(acc, `tw${i}`) }));
  const losers = Array.from({ length: 4 }, (_, i) => ({ userId: makeUser(acc, `tl${i}`) }));

  const deltas = acc.applyMatchRating({ matchKey: 'match-4v4', winners, losers });
  assert.equal(deltas.length, 8);
  assert.deepEqual(
    new Set(deltas.map((d) => d.userId)),
    new Set([...winners, ...losers].map((p) => p.userId)),
  );
  for (const p of winners) assert.ok(acc.getRating(p.userId).rating > START_RATING);
  for (const p of losers) assert.ok(acc.getRating(p.userId).rating < START_RATING);
});

test('recording a match for an unknown user is refused, not silently ignored', () => {
  const acc = freshAccounts();
  assert.throws(() => acc.applyMatchRating({
    matchKey: 'ghost-match',
    winners: [{ userId: 999999 }],
    losers: [{ userId: 999998 }],
  }), 'a match referencing non-existent users must fail loudly');
});
