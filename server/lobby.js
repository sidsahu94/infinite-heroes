/**
 * INFINITE HEROES — Lobby & Matchmaking
 * -------------------------------------
 * Real, in-memory lobby service. Supports private lobbies (join by code),
 * public matchmaking queues, ready-up, squad of up to 4, and join-in-progress
 * for running missions (room must have space).
 *
 * No bots are ever presented as players. If a lobby has fewer than 2 humans
 * the mission still runs (solo), but the lobby UI always shows the true count.
 */

import crypto from 'node:crypto';
import { GAME } from '../shared/content.js';
import { withinWindow, tierFor, START_RATING } from '../shared/rating.js';

let LOBBY_SEQ = 0;

export class Lobby {
  constructor({ hostId, hostName, missionId = 'hollow_signal', mode = 'coop', biome = null, customMapId = null, visibility = 'private' }) {
    this.id = `lobby_${++LOBBY_SEQ}`;
    this.code = crypto.randomBytes(3).toString('hex').toUpperCase();
    this.hostId = hostId;
    this.hostName = hostName;
    this.missionId = missionId;
    this.mode = mode;
    this.biome = biome;
    this.customMapId = customMapId;
    this.visibility = visibility; // private | public
    this.members = new Map();     // userId -> { userId, username, heroId, ready, isHost }
    this.createdAt = Date.now();
    this.state = 'forming';       // forming | starting | in_mission
    this.roomId = null;
    this.region = 'auto';
  }

  get size() { return this.members.size; }
  get isFull() { return this.members.size >= GAME.maxSquad; }

  addMember(user) {
    if (this.isFull) return { error: 'lobby_full' };
    if (this.members.has(user.userId)) return { error: 'already_member' };
    this.members.set(user.userId, {
      userId: user.userId, username: user.username, heroId: null,
      ready: false, isHost: user.userId === this.hostId,
    });
    return { ok: true };
  }

  removeMember(userId) {
    this.members.delete(userId);
    if (this.members.size && ![...this.members.values()].some((m) => m.isHost)) {
      // Promote new host
      const next = [...this.members.values()][0];
      next.isHost = true;
      this.hostId = next.userId;
      this.hostName = next.username;
    }
    return this.members.size === 0;
  }

  serialize() {
    return {
      id: this.id, code: this.code, hostId: this.hostId, hostName: this.hostName,
      missionId: this.missionId, mode: this.mode, biome: this.biome, customMapId: this.customMapId,
      visibility: this.visibility,
      state: this.state, roomId: this.roomId,
      maxSquad: GAME.maxSquad,
      members: [...this.members.values()],
    };
  }
}

export class LobbyService {
  /**
   * @param {object} [opts]
   * @param {import('./accounts.js').default} [opts.accounts] Accounts service, used
   *   to read skill ratings. Optional so unit tests can construct a bare service;
   *   without it matchmaking falls back to join order (the old behaviour).
   */
  constructor({ accounts = null } = {}) {
    this.accounts = accounts;
    this.lobbies = new Map();     // lobbyId -> Lobby
    this.byCode = new Map();      // code -> lobbyId
    this.userLobby = new Map();   // userId -> lobbyId
    // [{ userId, username, missionId, joinedAt, rating }]
    this.queue = [];
  }

  /** Current skill rating for a queued player, or a neutral default. */
  ratingOf(userId) {
    if (!this.accounts) return null;
    try {
      return this.accounts.getRating(userId).rating;
    } catch {
      // A missing profile must not eject someone from the queue; treat as new.
      return null;
    }
  }

  createLobby(user, opts = {}) {
    if (this.userLobby.has(user.userId)) this.leaveLobby(user.userId);
    const lobby = new Lobby({ hostId: user.userId, hostName: user.username, ...opts });
    lobby.addMember(user);
    this.lobbies.set(lobby.id, lobby);
    this.byCode.set(lobby.code, lobby.id);
    this.userLobby.set(user.userId, lobby.id);
    return lobby;
  }

  joinByCode(user, code) {
    const lobbyId = this.byCode.get(String(code || '').toUpperCase());
    if (!lobbyId) return { error: 'lobby_not_found' };
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { error: 'lobby_not_found' };
    if (lobby.state === 'in_mission') return { error: 'lobby_in_mission' };
    if (lobby.isFull) return { error: 'lobby_full' };
    if (this.userLobby.has(user.userId)) this.leaveLobby(user.userId);
    const res = lobby.addMember(user);
    if (res.error) return res;
    this.userLobby.set(user.userId, lobby.id);
    return { lobby };
  }

  listPublicLobbies() {
    return [...this.lobbies.values()].filter((l) => l.visibility === 'public' && l.state === 'forming' && !l.isFull)
      .map((l) => l.serialize());
  }

  leaveLobby(userId) {
    const lobbyId = this.userLobby.get(userId);
    if (!lobbyId) return null;
    const lobby = this.lobbies.get(lobbyId);
    this.userLobby.delete(userId);
    if (!lobby) return null;
    const empty = lobby.removeMember(userId);
    if (empty) {
      this.lobbies.delete(lobbyId);
      this.byCode.delete(lobby.code);
    }
    return lobby;
  }

  getLobbyForUser(userId) {
    const id = this.userLobby.get(userId);
    return id ? this.lobbies.get(id) : null;
  }

  setHero(userId, heroId) {
    const lobby = this.getLobbyForUser(userId);
    if (!lobby) return null;
    const m = lobby.members.get(userId);
    if (m) m.heroId = heroId;
    return lobby;
  }

  setReady(userId, ready) {
    const lobby = this.getLobbyForUser(userId);
    if (!lobby) return null;
    const m = lobby.members.get(userId);
    if (m) m.ready = !!ready;
    return lobby;
  }

  canStart(lobby) {
    if (!lobby) return { ok: false, error: 'no_lobby' };
    if (lobby.size < GAME.minSquadToStart) return { ok: false, error: 'lobby_empty' };
    const allPicked = [...lobby.members.values()].every((m) => m.heroId);
    if (!allPicked) return { ok: false, error: 'heroes_not_picked' };
    return { ok: true };
  }

  markInMission(lobby, roomId) {
    lobby.state = 'in_mission';
    lobby.roomId = roomId;
  }

  markForming(lobby) {
    lobby.state = 'forming';
    lobby.roomId = null;
    for (const m of lobby.members.values()) m.ready = false;
  }

  /* ---------------- matchmaking ---------------- */

  enqueue(user, missionId) {
    this.leaveLobby(user.userId);
    this.dequeue(user.userId);
    this.queue.push({
      userId: user.userId,
      username: user.username,
      missionId,
      joinedAt: Date.now(),
      rating: this.ratingOf(user.userId),
    });
    return this.tryMatchmake(missionId);
  }

  dequeue(userId) {
    const i = this.queue.findIndex((q) => q.userId === userId);
    if (i >= 0) this.queue.splice(i, 1);
  }

  /**
   * Form a lobby from queued players on the same mission, preferring opponents of
   * similar skill.
   *
   * Previously this was `waiting.slice(0, 4)` — pure join order. A brand-new player
   * could be dropped into a squad of veterans purely because they happened to click
   * at the same moment, and the result was not a game.
   *
   * Seeding rule: try EACH waiting player as the seed, oldest first, and take the
   * first seed that can build a group of at least two. Seeding only by the oldest
   * player deadlocks the queue — one long-waiting outlier can never be paired with
   * anyone nearby, and because it is always first it blocks everyone behind it from
   * ever being considered. Trying successive seeds lets the compatible players
   * behind it match up while the outlier keeps waiting.
   */
  tryMatchmake(missionId) {
    const waiting = this.queue.filter((q) => q.missionId === missionId);
    if (waiting.length < 2) return null;

    const now = Date.now();
    const ratingOf = (q) => q.rating ?? START_RATING;

    const buildGroup = (seed) => {
      const group = [seed];
      const pool = waiting.filter((q) => q.userId !== seed.userId);
      while (group.length < GAME.maxSquad && pool.length) {
        const acceptable = pool
          .map((q) => ({ q, gap: Math.abs(ratingOf(q) - ratingOf(seed)) }))
          .filter(({ q }) => withinWindow(
            { rating: ratingOf(q), joinedAt: q.joinedAt },
            { rating: ratingOf(seed), joinedAt: seed.joinedAt },
            now,
          ))
          .sort((a, b) => a.gap - b.gap);
        if (!acceptable.length) break;
        const pick = acceptable[0].q;
        group.push(pick);
        pool.splice(pool.findIndex((q) => q.userId === pick.userId), 1);
      }
      return group;
    };

    // Candidates in arrival order; the first that yields a real group wins.
    let group = null;
    for (const seed of waiting) {
      const candidate = buildGroup(seed);
      if (candidate.length >= 2) { group = candidate; break; }
    }
    if (!group) return null;

    // Restore arrival order within the group so the oldest member hosts.
    group.sort((a, b) => waiting.findIndex((w) => w.userId === a.userId) - waiting.findIndex((w) => w.userId === b.userId));
    const first = group[0];
    const lobby = new Lobby({
      hostId: first.userId, hostName: first.username,
      missionId, mode: 'coop', visibility: 'public',
    });
    for (const q of group) {
      this.dequeue(q.userId);
      lobby.addMember({ userId: q.userId, username: q.username });
      this.userLobby.set(q.userId, lobby.id);
    }
    this.lobbies.set(lobby.id, lobby);
    this.byCode.set(lobby.code, lobby.id);
    return lobby;
  }

  queueStatus() {
    return this.queue.map((q) => ({ username: q.username, missionId: q.missionId, waitMs: Date.now() - q.joinedAt }));
  }

  /**
   * Reaper: drop lobbies that have outlived their usefulness so the in-memory
   * map cannot grow without bound in a long-running server process.
   *  - forming lobbies idle for 30 min
   *  - in_mission lobbies idle for 2 h
   *  - any lobby with zero members
   */
  reap(roomsProvider) {
    const now = Date.now();
    let removed = 0;
    for (const [id, lobby] of this.lobbies) {
      const roomId = lobby.roomId;
      const roomAlive = roomId ? !!roomsProvider?.(roomId) : false;
      const stale = lobby.state === 'in_mission'
        ? (now - lobby.createdAt > 2 * 60 * 60 * 1000 && !roomAlive)
        : (now - lobby.createdAt > 30 * 60 * 1000);
      const empty = lobby.members.size === 0;
      const ghosted = lobby.state === 'in_mission' && !roomAlive; // room torn down
      if (empty || stale || ghosted) {
        for (const [uid, lid] of this.userLobby) if (lid === id) this.userLobby.delete(uid);
        this.lobbies.delete(id);
        this.byCode.delete(lobby.code);
        removed++;
      }
    }
    // Drop queued players older than 10 minutes
    const before = this.queue.length;
    this.queue = this.queue.filter((q) => now - q.joinedAt < 10 * 60 * 1000);
    return { lobbyRemoved: removed, queueRemoved: before - this.queue.length };
  }
}

export default LobbyService;
