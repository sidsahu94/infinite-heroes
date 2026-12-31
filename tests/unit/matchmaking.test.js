/**
 * Skill-aware matchmaking.
 *
 * The old queue was FIFO: `waiting.slice(0, 4)`. These tests exist because that
 * behaviour is invisible in a code review — it only shows up when a beginner is
 * dropped into a lobby of veterans because they clicked at the same moment.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { LobbyService } from '../../server/lobby.js';
import { START_RATING } from '../../shared/rating.js';

/** Accounts stub exposing only what matchmaking reads. */
function stubAccounts(ratings) {
  return {
    getRating: (userId) => ({ rating: ratings[userId] ?? START_RATING }),
  };
}

function players(...ids) {
  return ids.map((id) => ({ userId: id, username: `p${id}` }));
}

test('queued players record their rating at enqueue time', () => {
  const svc = new LobbyService({ accounts: stubAccounts({ 1: 1600, 2: 1000 }) });
  svc.enqueue(players(1)[0], 'hollow_signal');
  assert.equal(svc.queue.length, 1);
  assert.equal(svc.queue[0].rating, 1600, 'the rating must be captured when queueing');
});

test('a beginner is paired with a beginner, not the waiting veteran', () => {
  const svc = new LobbyService({ accounts: stubAccounts({ 1: 1900, 2: 1000, 3: 1010 }) });
  // The veteran arrives FIRST, so a FIFO queue would pair 1 with 2.
  svc.enqueue(players(1)[0], 'hollow_signal');
  svc.enqueue(players(2)[0], 'hollow_signal');
  const lobby = svc.enqueue(players(3)[0], 'hollow_signal');

  assert.ok(lobby, 'a lobby should form');
  const ids = [...lobby.members.keys()];
  assert.ok(ids.includes(2) && ids.includes(3),
    `expected the two beginners (2,3) to be paired, got ${JSON.stringify(ids)}`);
  assert.ok(!ids.includes(1),
    'a 1900-rated player must not be dropped into a beginner lobby on arrival');
  assert.equal(svc.queue.length, 1, 'the veteran stays queued for a fairer match');
  assert.equal(svc.queue[0].userId, 1);
});

test('with only mismatched ratings waiting, the window widens rather than deadlocking', () => {
  const svc = new LobbyService({ accounts: stubAccounts({ 1: 1900, 2: 1000 }) });
  svc.enqueue(players(1)[0], 'hollow_signal');
  svc.enqueue(players(2)[0], 'hollow_signal');
  // Immediately: no match, because the gap is far outside the base window.
  assert.equal(svc.queue.length, 2, 'a 900-point gap must not match instantly');

  // After a long wait both sides accept a wider window; the queue must drain
  // rather than hold two players forever.
  svc.queue[0].joinedAt = Date.now() - 120_000;
  svc.queue[1].joinedAt = Date.now() - 120_000;
  const lobby = svc.tryMatchmake('hollow_signal');
  assert.ok(lobby, 'after a long wait the queue must still pair them');
  assert.equal(lobby.members.size, 2);
});

test('matchmaking never mixes missions', () => {
  const svc = new LobbyService({ accounts: stubAccounts({}) });
  svc.enqueue(players(1)[0], 'hollow_signal');
  const lobby = svc.enqueue(players(2)[0], 'survival_trial');
  assert.equal(lobby, null, 'players waiting for different missions must not be grouped');
  assert.equal(svc.queue.length, 2);
});

test('a solo player is never matched with nobody', () => {
  const svc = new LobbyService({ accounts: stubAccounts({ 1: 1000 }) });
  const lobby = svc.enqueue(players(1)[0], 'hollow_signal');
  assert.equal(lobby, null);
  assert.equal(svc.queue.length, 1, 'they keep waiting');
});

test('a lobby never exceeds maxSquad, and later players keep waiting', () => {
  const svc = new LobbyService({ accounts: stubAccounts({ 1: 1000, 2: 1005, 3: 1010, 4: 1015, 5: 1020, 6: 1025 }) });
  const formed = [];
  for (const id of [1, 2, 3, 4, 5, 6]) {
    const lobby = svc.enqueue(players(id)[0], 'hollow_signal');
    if (lobby) formed.push(lobby);
  }
  assert.ok(formed.length >= 1, 'at least one lobby should form from six waiting players');
  for (const l of formed) {
    assert.ok(l.members.size <= 4, `lobby exceeded maxSquad: ${l.members.size}`);
    assert.ok(l.members.size >= 2, 'a lobby is never formed for one player');
  }
  // Every player ends up either matched or still queued — never dropped.
  const matched = formed.reduce((n, l) => n + l.members.size, 0);
  assert.equal(matched + svc.queue.length, 6, 'no player may be lost by matchmaking');
});

test('closely-rated players are matched promptly', () => {
  const svc = new LobbyService({ accounts: stubAccounts({ 1: 1200, 2: 1210 }) });
  svc.enqueue(players(1)[0], 'hollow_signal');
  const lobby = svc.enqueue(players(2)[0], 'hollow_signal');
  assert.ok(lobby, 'a 10-point gap must match immediately');
  assert.equal(lobby.members.size, 2);
});

test('without an accounts service the queue still works (graceful degradation)', () => {
  const svc = new LobbyService();
  svc.enqueue(players(1)[0], 'hollow_signal');
  const lobby = svc.enqueue(players(2)[0], 'hollow_signal');
  assert.ok(lobby, 'matchmaking must not break when ratings are unavailable');
  assert.equal(lobby.members.size, 2);
});

test('a rating lookup failure does not eject a player from the queue', () => {
  const svc = new LobbyService({
    accounts: { getRating: () => { throw new Error('db offline'); } },
  });
  assert.doesNotThrow(() => svc.enqueue(players(1)[0], 'hollow_signal'));
  assert.equal(svc.queue.length, 1, 'the player is still queued despite the lookup failure');
  assert.equal(svc.queue[0].rating, null);
});
