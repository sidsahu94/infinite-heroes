/**
 * INFINITE HEROES — HTTP API + authoritative WebSocket game gateway
 * ---------------------------------------------------------------
 * Architecture:
 *   Browser client  ──HTTP(/api/*)──►  accounts + profile REST API
 *                   ──WebSocket(/ws)──► LobbyService ──► Room (20 Hz sim)
 *
 * Security posture of this slice:
 *   - Passwords: scrypt + per-user salt (never stored in plaintext)
 *   - Sessions: opaque random bearer tokens, stored only as SHA-256 hashes
 *   - Gameplay: every damage/cooldown/reward is computed server-side
 *   - Rate limiting: per-IP token bucket on the REST API and per-socket action budget
 *   - Origin allowlist is configurable (IH_ALLOWED_ORIGINS); preview hosts auto-allowed
 */

import express from 'express';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

import { openDatabase } from './db.js';
import { Accounts, AccountError } from './accounts.js';
import { EcosystemService } from './ecosystem.js';
import { CommerceService } from './commerce.js';
import { InternalsService } from './internals.js';
import { sanitizeChatText } from '../shared/moderation.js';
import { LobbyService } from './lobby.js';
import Room from './game/room.js';
import RealmRoom from './game/realmroom.js';
import { REALM } from '../shared/realm.js';
import { generateExpedition } from './game/realmgen.js';
import { GAME, PROTOCOL, HEROES, MISSIONS, HERO_LIST, ARENA_BIOMES, COMPANION_PETS } from '../shared/content.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const db = openDatabase(process.env.IH_DB_PATH || undefined);
const accounts = new Accounts(db);
const ecosystem = new EcosystemService(db, accounts);
const commerce = new CommerceService(db, accounts, ecosystem);
const internals = new InternalsService(db, accounts, ecosystem);
const lobbies = new LobbyService({ accounts });

/* ------------------------------------------------------------------ */
/* Simple per-IP rate limiter                                          */
/* ------------------------------------------------------------------ */

const buckets = new Map();
const MAX_BUCKETS = 25000;
function rateLimit(ip, capacity = 30, refillPerSec = 3) {
  const key = String(ip || 'unknown').slice(0, 96);
  const now = Date.now();
  let b = buckets.get(key);
  if (!b) {
    if (buckets.size >= MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey !== undefined) buckets.delete(oldestKey);
    }
    b = { tokens: capacity, last: now };
    buckets.set(key, b);
  }
  b.tokens = Math.min(capacity, b.tokens + ((now - b.last) / 1000) * refillPerSec);
  b.last = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, b] of buckets) if (now - b.last > 120000) buckets.delete(ip);
}, 60000).unref();

/* ------------------------------------------------------------------ */
/* HTTP API                                                            */
/* ------------------------------------------------------------------ */

const app = express();
app.disable('x-powered-by');
if (process.env.IH_TRUST_PROXY === '1' || process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}
app.use(express.json({ limit: '64kb' }));

function stripForbiddenKeys(val, depth = 0) {
  if (!val || typeof val !== 'object' || depth > 8) return val;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) stripForbiddenKeys(val[i], depth + 1);
    return val;
  }
  for (const k of Object.keys(val)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') delete val[k];
    else stripForbiddenKeys(val[k], depth + 1);
  }
  return val;
}
app.use((req, _res, next) => {
  if (req.body && typeof req.body === 'object') stripForbiddenKeys(req.body);
  next();
});

// Allow the sandbox preview host + localhost in dev; require explicit allowlist in production.
const IS_PROD = process.env.NODE_ENV === 'production';
const ALLOWED = process.env.IH_ALLOWED_ORIGINS ? process.env.IH_ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) : null;
function isOriginAllowed(origin) {
  if (!origin) return false;
  if (ALLOWED) return ALLOWED.includes(origin);
  if (IS_PROD) return false;
  try {
    const host = new URL(origin).hostname;
    return host === 'localhost' || host === '127.0.0.1' || /\.e2b\.app$/.test(host);
  } catch {
    return false;
  }
}

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (IS_PROD || req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob:; connect-src 'self' ws: wss:; font-src 'self' data: https://fonts.gstatic.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  );

  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    if (process.env.IH_ALLOW_CORS_CREDENTIALS === '1') {
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

let cachedHealthDbOk = true;
let lastHealthPingMs = 0;
function readHealthPayload(includeInternal = false) {
  const now = Date.now();
  if (now - lastHealthPingMs >= 1000) {
    lastHealthPingMs = now;
    try { cachedHealthDbOk = db.prepare('SELECT 1 AS ok').get()?.ok === 1; } catch { cachedHealthDbOk = false; }
  }
  const base = {
    ok: cachedHealthDbOk,
    dbOk: cachedHealthDbOk,
    version: GAME.version,
    protocol: PROTOCOL.version,
    paymentMode: commerce.paymentMode,
    uptimeSec: Math.round(process.uptime()),
    lobbies: lobbies.lobbies.size,
    queue: lobbies.queue.length,
    activeRooms: [...lobbies.lobbies.values()].filter((l) => l.state === 'in_mission').length,
  };
  if (includeInternal) {
    base.memoryMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  }
  return base;
}

// Health & liveness endpoints exempt from burst IP rate limiter with 1s cached DB check
app.get('/healthz', (_req, res) => {
  const body = readHealthPayload(false);
  res.status(body.ok ? 200 : 503).json(body);
});
app.get('/api/health', (_req, res) => {
  const body = readHealthPayload(true);
  res.status(body.ok ? 200 : 503).json(body);
});

app.use('/api', (req, res, next) => {
  if (!rateLimit(req.ip, 120, 12)) return res.status(429).json({ error: 'rate_limited', message: 'Too many requests. Slow down.' });
  next();
});

function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

function auth(req, res, next) {
  const token = extractBearerToken(req);
  const user = accounts.authenticate(token);
  if (!user) return res.status(401).json({ error: 'unauthorized', message: 'Sign in again.' });
  req.token = token;
  req.user = { userId: user.id, username: user.username, displayName: user.display_name };
  next();
}

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (e) {
    if (e instanceof AccountError) return res.status(e.status).json({ error: e.code, message: e.message });
    console.error('[api]', e);
    res.status(500).json({ error: 'internal_error', message: 'Something went wrong.' });
  }
};

app.get('/api/content', wrap((req, res) => {
  res.json({ heroes: HERO_LIST, missions: MISSIONS, game: GAME, protocol: PROTOCOL.version });
}));

app.post('/api/auth/register', wrap(async (req, res) => {
  if (!rateLimit(`register:${req.ip}`, 25, 2)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Too many registration attempts. Try again shortly.' });
  }
  const { username, password, email } = req.body || {};
  const profile = await accounts.registerAsync({ username, password, email });
  const token = accounts.createSession(profile.userId, req.headers['user-agent'] || '');
  res.status(201).json({ token, profile });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const { username, password } = req.body || {};
  const userKey = String(username || '').trim().toLowerCase().slice(0, 32);
  if (!rateLimit(`login:${req.ip}`, 8, 0.2) || (userKey && !rateLimit(`login:user:${userKey}`, 6, 0.05))) {
    return res.status(429).json({ error: 'rate_limited', message: 'Too many login attempts.' });
  }
  const { token, profile } = await accounts.loginAsync({ username, password, userAgent: req.headers['user-agent'] || '' });
  res.json({ token, profile });
}));

app.post('/api/auth/logout', auth, wrap((req, res) => {
  accounts.logout(req.token);
  res.json({ ok: true });
}));

app.post('/api/auth/guest', wrap(async (req, res) => {
  if (!internals.isFeatureEnabled('guest_play_enabled')) {
    return res.status(503).json({ error: 'feature_disabled', message: 'Guest access is temporarily disabled.' });
  }
  if (!rateLimit(`guest:${req.ip}`, 10, 0.2)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Too many guest session requests.' });
  }
  const { token, profile } = await accounts.createGuestSessionAsync({ userAgent: req.headers['user-agent'] || '' });
  commerce.recordAnalyticsEvent(profile.userId, 'guest_session_created', {});
  res.status(201).json({ token, profile });
}));

app.post('/api/auth/upgrade-guest', auth, wrap(async (req, res) => {
  if (!rateLimit(`upgrade:${req.user.userId}`, 10, 0.5)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Too many upgrade attempts.' });
  }
  const { username, password, email } = req.body || {};
  const profile = await accounts.upgradeGuestAccountAsync(req.user.userId, { username, password, email });
  res.json({ profile });
}));

app.get('/api/pets', auth, wrap((req, res) => {
  const profile = accounts.getProfile(req.user.userId);
  res.json({ pets: Object.values(COMPANION_PETS), owned: profile.pets, equippedPet: profile.equippedPet });
}));

app.post('/api/pets/equip', auth, wrap((req, res) => {
  const { petId } = req.body || {};
  const result = accounts.equipOrBuyPet(req.user.userId, petId);
  res.json({ ...result, profile: accounts.getProfile(req.user.userId) });
}));

app.post('/api/commerce/redeem', auth, wrap((req, res) => {
  if (!internals.isFeatureEnabled('redeem_codes_enabled', { userId: req.user.userId })) {
    return res.status(503).json({ error: 'feature_disabled', message: 'Code redemption is temporarily disabled.' });
  }
  if (!rateLimit(`redeem:${req.user.userId}`, 5, 0.2)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Slow down before trying another code.' });
  }
  const result = commerce.redeemPromoCode(req.user.userId, req.body?.code);
  res.json({ ...result, wallets: commerce.getWallets(req.user.userId), profile: accounts.getProfile(req.user.userId) });
}));

/* ── INTERNAL OS: RUNTIME CONFIG, FLAGS, MAILBOX, TELEMETRY & GM OPS ── */

app.get('/api/config/runtime', wrap((req, res) => {
  const token = extractBearerToken(req);
  const user = token ? accounts.authenticate(token) : null;
  const clientVersion = String(req.headers['x-client-version'] || req.query.clientVersion || GAME.version);
  const region = String(req.query.region || 'global');
  res.json(internals.getRuntimeConfig({ userId: user?.id || 0, region, clientVersion }));
}));

app.get('/api/mail', auth, wrap((req, res) => {
  res.json({ messages: internals.listMailbox(req.user.userId) });
}));

app.post('/api/mail/:id/claim', auth, wrap((req, res) => {
  const out = internals.claimMail(req.user.userId, req.params.id);
  res.json({ ...out, profile: accounts.getProfile(req.user.userId), messages: internals.listMailbox(req.user.userId) });
}));

app.post('/api/telemetry/client', wrap((req, res) => {
  if (!rateLimit(`telemetry:${req.ip}`, 20, 2)) return res.status(429).json({ error: 'rate_limited' });
  const token = extractBearerToken(req);
  const user = token ? accounts.authenticate(token) : null;
  res.status(201).json(internals.recordClientTelemetry(user?.id || null, req.body || {}));
}));

app.get('/api/admin/player/:id', auth, wrap((req, res) => {
  res.json(internals.inspectPlayer(req.user.userId, req.params.id));
}));

app.post('/api/admin/compensate', auth, wrap((req, res) => {
  res.status(201).json(internals.sendCompensation(req.user.userId, req.body || {}));
}));

app.post('/api/admin/flags/killswitch', auth, wrap((req, res) => {
  res.json(internals.setKillSwitch(req.user.userId, req.body?.flagKey, !!req.body?.killSwitched));
}));

app.post('/api/admin/config', auth, wrap((req, res) => {
  res.json(internals.updateRemoteConfig(req.user.userId, req.body?.key, req.body?.value, req.body?.description));
}));

app.post('/api/admin/announcements', auth, wrap((req, res) => {
  res.status(201).json(internals.createAnnouncement(req.user.userId, req.body || {}));
}));

app.get('/api/admin/diagnostics', auth, wrap((req, res) => {
  res.json(internals.getSystemDiagnostics(req.user.userId, rooms));
}));

app.get('/api/profile', auth, wrap((req, res) => {
  res.json(accounts.getProfile(req.user.userId));
}));

app.get('/api/match-history', auth, wrap((req, res) => {
  res.json(accounts.getMatchHistory(req.user.userId, 20));
}));

app.get('/api/leaderboard', wrap((req, res) => {
  res.json(accounts.getLeaderboard(20));
}));

/* ── SKILL RATING (MMR) ────────────────────────────────────────────── */

/** The caller's own rating, tier and recent match deltas. */
app.get('/api/rating', auth, wrap((req, res) => {
  res.json({
    rating: accounts.getRating(req.user.userId),
    history: accounts.getRatingHistory(req.user.userId, 20),
  });
}));

/** Global skill ladder. Public — ratings are not private data. */
app.get('/api/rating/leaderboard', wrap((req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  res.json(accounts.getRatingLeaderboard(limit));
}));

/* ── THE FORBIDDEN REALM ───────────────────────────────────────────── */

/** Realm content (puzzle kinds, hazards, resources, crafting, rewards). */
app.get('/api/realm/content', wrap((req, res) => {
  res.json({
    realm: {
      name: REALM.name, subtitle: REALM.subtitle, location: REALM.location,
      stages: REALM.stages,
      puzzleKinds: Object.entries(REALM.puzzles).map(([id, p]) => ({
        id, name: p.name, category: p.category, instruction: p.instruction,
        requiresPlayers: p.requiresPlayers || 1,
      })),
      difficulties: REALM.puzzleDifficulty,
      hazards: Object.entries(REALM.hazards).map(([id, h]) => ({
        id, name: h.name, counter: h.counter, kind: h.kind,
      })),
      resources: REALM.resources,
      craftables: REALM.craftables,
      warden: {
        name: REALM.warden.name, title: REALM.warden.title,
        phases: REALM.warden.phases, weakness: REALM.warden.weakness,
      },
      verdict: REALM.verdict,
      championRewards: REALM.championRewards,
    },
  });
}));

/** The signed-in player's realm history, journal and unlocks. */
app.get('/api/realm/profile', auth, wrap((req, res) => {
  res.json(accounts.getRealmProfile(req.user.userId));
}));

/** Champion leaderboard. */
app.get('/api/realm/leaderboard', wrap((req, res) => {
  res.json(accounts.getRealmLeaderboard(20));
}));

/** Preview an expedition for a given seed — lets the client show a briefing
 *  WITHOUT ever receiving puzzle solutions. */
app.get('/api/realm/preview', wrap((req, res) => {
  const seed = Number(req.query.seed) || 1;
  const squadSize = Math.max(1, Math.min(4, Number(req.query.squadSize) || 2));
  const difficulty = REALM.puzzleDifficulty[req.query.difficulty] ? req.query.difficulty : 'adept';
  const exp = generateExpedition({ seed, squadSize, difficulty });
  res.json({
    name: exp.name, difficulty: exp.difficulty, squadSize: exp.squadSize, seed: exp.seed,
    modifiers: exp.modifiers,
    puzzleKinds: exp.puzzles.map((p) => p.kind),
    puzzleNames: exp.puzzles.map((p) => REALM.puzzles[p.kind].name),
    discoveries: exp.discoveries.length,
  });
}));

app.post('/api/skills/unlock', auth, wrap((req, res) => {
  const { heroId, skillId } = req.body || {};
  const result = accounts.unlockSkill(req.user.userId, heroId, skillId);
  res.json({ ...result, profile: accounts.getProfile(req.user.userId) });
}));

app.get('/api/lobbies/public', wrap((req, res) => {
  res.json(lobbies.listPublicLobbies());
}));

/* ── ACCOUNT LIFECYCLE & PRIVACY ──────────────────────────────────── */

app.post('/api/account/password', auth, wrap(async (req, res) => {
  if (!rateLimit(`pw:${req.user.userId}`, 8, 0.2)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Too many passphrase attempts.' });
  }
  const { currentPassword, newPassword } = req.body || {};
  const result = await accounts.changePasswordAsync(req.user.userId, currentPassword, newPassword);
  res.json(result);
}));

app.post('/api/account/privacy', auth, wrap((req, res) => {
  const result = accounts.updatePrivacy(req.user.userId, req.body || {});
  res.json(result);
}));

app.get('/api/account/export', auth, wrap((req, res) => {
  res.json(accounts.exportAccountData(req.user.userId));
}));

app.delete('/api/account', auth, wrap(async (req, res) => {
  if (!rateLimit(`del:${req.user.userId}`, 6, 0.1)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Too many deletion attempts.' });
  }
  const { password } = req.body || {};
  const result = await accounts.deleteAccountAsync(req.user.userId, password);
  const conn = connections.get(req.user.userId);
  if (conn) { try { conn.ws.close(4001, 'account_deleted'); } catch {} connections.delete(req.user.userId); }
  res.json(result);
}));

/* ── HERO CUSTOMIZATION & COSMETICS ───────────────────────────────── */

app.post('/api/heroes/cosmetic', auth, wrap((req, res) => {
  const { heroId, cosmeticId } = req.body || {};
  const result = accounts.equipCosmetic(req.user.userId, heroId, cosmeticId ?? null);
  res.json({ ...result, profile: accounts.getProfile(req.user.userId) });
}));

app.post('/api/heroes/customize', auth, wrap((req, res) => {
  const { heroId, config } = req.body || {};
  const result = accounts.saveHeroCustomization(req.user.userId, heroId, config || {});
  res.json({ ...result, profile: accounts.getProfile(req.user.userId) });
}));

/* ── ARMORY, LOADOUT, CRAFTING & STORE ────────────────────────────── */

app.get('/api/armory', auth, wrap((req, res) => {
  res.json(ecosystem.getArmory(req.user.userId));
}));

app.post('/api/armory/loadout', auth, wrap((req, res) => {
  const { heroId, loadout } = req.body || {};
  res.json(ecosystem.equipLoadout(req.user.userId, heroId, loadout || {}));
}));

app.post('/api/armory/craft', auth, wrap((req, res) => {
  const { recipeId } = req.body || {};
  const result = ecosystem.craftArmoryItem(req.user.userId, recipeId);
  res.json({ ...result, armory: ecosystem.getArmory(req.user.userId), profile: accounts.getProfile(req.user.userId) });
}));

app.post('/api/store/buy', auth, wrap((req, res) => {
  const { itemId } = req.body || {};
  const result = ecosystem.buyStoreItem(req.user.userId, itemId);
  res.json({ ...result, armory: ecosystem.getArmory(req.user.userId), profile: accounts.getProfile(req.user.userId) });
}));

/* ── DAILY MISSIONS, BATTLE PASS & QUIZZES ────────────────────────── */

app.get('/api/missions/daily', auth, wrap((req, res) => {
  res.json(ecosystem.getDailyMissions(req.user.userId));
}));

app.post('/api/missions/daily/claim', auth, wrap((req, res) => {
  const result = ecosystem.claimDailyMission(req.user.userId, req.body?.missionKey);
  res.json({ ...result, daily: ecosystem.getDailyMissions(req.user.userId), profile: accounts.getProfile(req.user.userId) });
}));

app.get('/api/battlepass', auth, wrap((req, res) => {
  res.json(ecosystem.getBattlePass(req.user.userId));
}));

app.post('/api/battlepass/unlock', auth, wrap((req, res) => {
  ecosystem.unlockPremiumBattlePass(req.user.userId);
  res.json({ battlePass: ecosystem.getBattlePass(req.user.userId), profile: accounts.getProfile(req.user.userId) });
}));

app.post('/api/battlepass/claim', auth, wrap((req, res) => {
  const { tier, track } = req.body || {};
  const result = ecosystem.claimBattlePassTier(req.user.userId, tier, track);
  res.json({ ...result, battlePass: ecosystem.getBattlePass(req.user.userId), profile: accounts.getProfile(req.user.userId) });
}));

app.post('/api/battlepass/claim-all', auth, wrap((req, res) => {
  const result = ecosystem.claimAllBattlePass(req.user.userId);
  res.json({ ...result, battlePass: ecosystem.getBattlePass(req.user.userId), profile: accounts.getProfile(req.user.userId) });
}));

app.get('/api/quizzes', auth, wrap((req, res) => {
  res.json(ecosystem.getQuizzes(req.user.userId));
}));

app.post('/api/quizzes/answer', auth, wrap((req, res) => {
  const { questionId, choiceIndex } = req.body || {};
  const result = ecosystem.submitQuizAnswer(req.user.userId, questionId, choiceIndex);
  res.json({ ...result, quizzes: ecosystem.getQuizzes(req.user.userId), profile: accounts.getProfile(req.user.userId) });
}));

/* ── SOCIAL, FRIENDS, BLOCKS, REPORTS & MESSAGING ─────────────────── */

app.get('/api/social', auth, wrap((req, res) => {
  const online = new Set(connections.keys());
  res.json(ecosystem.listSocial(req.user.userId, online));
}));

app.post('/api/social/friends/request', auth, wrap((req, res) => {
  res.json(ecosystem.sendFriendRequest(req.user.userId, req.body?.username));
}));

app.post('/api/social/friends/respond', auth, wrap((req, res) => {
  res.json(ecosystem.respondFriendRequest(req.user.userId, req.body?.userId, !!req.body?.accept));
}));

app.post('/api/social/block', auth, wrap((req, res) => {
  res.json(ecosystem.blockPlayer(req.user.userId, req.body?.username));
}));

app.post('/api/social/unblock', auth, wrap((req, res) => {
  res.json(ecosystem.unblockPlayer(req.user.userId, req.body?.userId));
}));

app.post('/api/social/report', auth, wrap((req, res) => {
  res.status(201).json(ecosystem.reportPlayer(req.user.userId, req.body || {}));
}));

app.get('/api/social/messages/:otherId', auth, wrap((req, res) => {
  res.json(ecosystem.getDirectMessages(req.user.userId, req.params.otherId));
}));

app.post('/api/social/messages', auth, wrap((req, res) => {
  const msg = ecosystem.sendDirectMessage(req.user.userId, req.body?.recipientId, req.body?.body);
  const recipConn = connections.get(Number(req.body?.recipientId));
  if (recipConn) send(recipConn.ws, 'dm_received', { message: msg, from: req.user.username });
  res.status(201).json(msg);
}));

app.post('/api/social/notifications/read', auth, wrap((req, res) => {
  res.json(ecosystem.markNotificationsRead(req.user.userId));
}));

/* ── GUILDS & HERO HQ ─────────────────────────────────────────────── */

app.get('/api/guilds', auth, wrap((req, res) => {
  res.json({ myGuild: ecosystem.getMyGuild(req.user.userId), guilds: ecosystem.listGuilds() });
}));

app.post('/api/guilds/create', auth, wrap((req, res) => {
  res.status(201).json(ecosystem.createGuild(req.user.userId, req.body || {}));
}));

app.post('/api/guilds/join', auth, wrap((req, res) => {
  res.json(ecosystem.joinGuildByCode(req.user.userId, req.body?.inviteCode));
}));

app.post('/api/guilds/leave', auth, wrap((req, res) => {
  res.json(ecosystem.leaveGuild(req.user.userId));
}));

app.post('/api/guilds/chat', auth, wrap((req, res) => {
  ecosystem.postGuildMessage(req.user.userId, req.body?.body);
  res.json({ myGuild: ecosystem.getMyGuild(req.user.userId) });
}));

app.get('/api/hq', auth, wrap((req, res) => {
  res.json(ecosystem.getHqLayout(req.user.userId));
}));

app.post('/api/hq', auth, wrap((req, res) => {
  res.json(ecosystem.saveHqLayout(req.user.userId, req.body || {}));
}));

/* ── CREATOR STUDIO ───────────────────────────────────────────────── */

app.get('/api/creator/maps', auth, wrap((req, res) => {
  res.json(ecosystem.listCustomMaps(req.user.userId));
}));

app.get('/api/creator/maps/:id', auth, wrap((req, res) => {
  res.json(ecosystem.getCustomMap(req.params.id, req.user.userId));
}));

app.post('/api/creator/maps', auth, wrap((req, res) => {
  if (!internals.isFeatureEnabled('creator_studio_enabled', { userId: req.user.userId })) {
    return res.status(503).json({ error: 'feature_disabled', message: 'Creator Studio is temporarily disabled.' });
  }
  res.status(201).json(ecosystem.saveCustomMap(req.user.userId, req.body || {}));
}));

app.post('/api/creator/maps/:id/publish', auth, wrap((req, res) => {
  if (!internals.isFeatureEnabled('creator_studio_enabled', { userId: req.user.userId })) {
    return res.status(503).json({ error: 'feature_disabled', message: 'Creator Studio publishing is temporarily disabled.' });
  }
  res.json(ecosystem.publishCustomMap(req.user.userId, req.params.id, req.body?.publish !== false));
}));

app.post('/api/creator/maps/:id/like', auth, wrap((req, res) => {
  res.json(ecosystem.toggleMapLike(req.user.userId, req.params.id));
}));

/* ── SUPPORT & RBAC ADMIN ─────────────────────────────────────────── */

app.get('/api/support/tickets', auth, wrap((req, res) => {
  res.json(ecosystem.listSupportTickets(req.user.userId));
}));

app.post('/api/support/tickets', auth, wrap((req, res) => {
  res.status(201).json(ecosystem.createSupportTicket(req.user.userId, req.body || {}));
}));

app.get('/api/flags', wrap((req, res) => {
  res.json(ecosystem.getPublicFlags());
}));

app.get('/api/admin/overview', auth, wrap((req, res) => {
  res.json(ecosystem.adminOverview(req.user.userId));
}));

app.post('/api/admin/flags', auth, wrap((req, res) => {
  const { key, enabled, description } = req.body || {};
  res.json(ecosystem.adminSetFeatureFlag(req.user.userId, key, enabled, description));
}));

app.post('/api/admin/reports/:id', auth, wrap((req, res) => {
  res.json(ecosystem.adminReviewReport(req.user.userId, req.params.id, req.body?.status));
}));

app.post('/api/admin/ban', auth, wrap((req, res) => {
  const targetId = Number(req.body?.userId);
  const banned = !!req.body?.banned;
  const out = internals.setAccountBan(req.user.userId, targetId, {
    banned, reason: req.body?.reason, durationHours: req.body?.durationHours || 0,
  });
  if (banned && Number.isFinite(targetId)) {
    const conn = connections.get(targetId);
    if (conn) {
      if (conn.roomId) {
        const room = rooms.get(conn.roomId);
        if (room) {
          room.clients = room.clients.filter((c) => c.user.userId !== targetId);
          room.removePlayer(String(targetId));
          room.emit({ type: 'player_left', playerId: String(targetId) });
        }
      }
      if (conn.lobbyId) {
        const resL = lobbies.leaveLobby(targetId);
        if (resL?.lobby) lobbyBroadcast(resL.lobby);
      }
      try { conn.ws.close(4003, 'banned'); } catch {}
      connections.delete(targetId);
    }
  }
  res.json(out);
}));

/* ── COMMERCE, WALLETS, ANALYTICS & ASSET MANIFEST ─────────────────── */

app.get('/api/commerce/catalog', wrap((req, res) => {
  const token = extractBearerToken(req);
  const user = token ? accounts.authenticate(token) : null;
  res.json(commerce.getCatalog(user ? user.id : null));
}));

app.get('/api/commerce/wallets', auth, wrap((req, res) => {
  res.json(commerce.getWallets(req.user.userId));
}));

app.post('/api/commerce/checkout/sandbox', auth, wrap((req, res) => {
  if (!rateLimit(`checkout:${req.user.userId}`, 15, 0.5)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Too many checkout attempts.' });
  }
  const idempotencyKey = req.headers['idempotency-key'] || req.body?.idempotencyKey;
  const out = commerce.checkoutSandbox(req.user.userId, {
    sku: req.body?.sku,
    currency: req.body?.currency || 'INR',
    idempotencyKey,
  });
  res.json({ ...out, profile: accounts.getProfile(req.user.userId) });
}));

app.post('/api/commerce/refund', auth, wrap((req, res) => {
  let isStaff = false;
  try { ecosystem.requireStaff(req.user.userId); isStaff = true; } catch {}
  const out = commerce.refundTransaction(
    req.user.userId,
    req.body?.txUuid,
    req.body?.reason || 'requested_refund',
    isStaff,
  );
  res.json({ ...out, profile: accounts.getProfile(req.user.userId) });
}));

app.post('/api/analytics/event', auth, wrap((req, res) => {
  commerce.recordAnalyticsEvent(req.user.userId, req.body?.eventName, req.body?.meta);
  res.status(201).json({ recorded: true });
}));

app.get('/api/admin/business-analytics', auth, wrap((req, res) => {
  res.json(commerce.getBusinessAnalytics(req.user.userId));
}));

let cachedManifest = null;
app.get('/api/assets/manifest', wrap((req, res) => {
  if (!cachedManifest) {
    const assetDirs = [
      { dir: path.join(ROOT, 'client', 'js'), prefix: 'js/' },
      { dir: path.join(ROOT, 'client', 'css'), prefix: 'css/' },
      { dir: path.join(ROOT, 'shared'), prefix: 'shared/' },
    ];
    const files = [];
    for (const { dir, prefix } of assetDirs) {
      if (!fs.existsSync(dir)) continue;
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        if (!fs.statSync(full).isFile()) continue;
        const buf = fs.readFileSync(full);
        files.push({
          key: `${prefix}${name}`,
          bytes: buf.length,
          sha256: crypto.createHash('sha256').update(buf).digest('hex'),
        });
      }
    }
    cachedManifest = {
      version: GAME.version,
      cdnBase: process.env.IH_CDN_URL || null,
      supportsRangeRequests: true,
      fileCount: files.length,
      files,
    };
  }
  res.json(cachedManifest);
}));

// Fast cached gzip static delivery for large JS/CSS/HTML bundles
const gzipCache = new Map();
const CLIENT_DIR = path.resolve(ROOT, 'client');
const SHARED_DIR = path.resolve(ROOT, 'shared');
const THREE_DIR = path.resolve(ROOT, 'node_modules', 'three', 'build');
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
  const cleanPath = req.path === '/' ? '/index.html' : req.path;
  if (!/\.(js|mjs|css|html)$/i.test(cleanPath) || !String(req.headers['accept-encoding'] || '').includes('gzip')) {
    return next();
  }
  let baseDir = CLIENT_DIR;
  let relPath = cleanPath;
  if (cleanPath.startsWith('/shared/')) {
    baseDir = SHARED_DIR;
    relPath = cleanPath.slice('/shared/'.length);
  } else if (cleanPath.startsWith('/vendor/three/')) {
    baseDir = THREE_DIR;
    relPath = cleanPath.slice('/vendor/three/'.length);
  } else {
    relPath = cleanPath.replace(/^\/+/, '');
  }
  const resolved = path.resolve(baseDir, relPath);
  if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return next();
  let entry = gzipCache.get(resolved);
  const mtime = fs.statSync(resolved).mtimeMs;
  if (!entry || entry.mtime !== mtime) {
    entry = { mtime, gz: zlib.gzipSync(fs.readFileSync(resolved)) };
    gzipCache.set(resolved, entry);
  }
  const ctype = resolved.endsWith('.css') ? 'text/css; charset=utf-8'
    : resolved.endsWith('.html') ? 'text/html; charset=utf-8'
    : 'application/javascript; charset=utf-8';
  res.setHeader('Content-Type', ctype);
  res.setHeader('Content-Encoding', 'gzip');
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('Cache-Control', baseDir === THREE_DIR ? 'public, max-age=3600' : 'public, max-age=60');
  res.send(entry.gz);
});

// Static client + shared content (consistent cache policy with gzip middleware)
app.use('/shared', express.static(SHARED_DIR, { maxAge: '60s' }));
app.use('/vendor/three', express.static(THREE_DIR, { maxAge: '1h' }));
app.use(express.static(CLIENT_DIR, { maxAge: '60s' }));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
  if (/\.(js|mjs|css|svg|png|jpg|jpeg|webp|json|map|webmanifest|wasm|ico)$/i.test(req.path)) {
    return res.status(404).type('text/plain').send('Not Found');
  }
  res.sendFile(path.join(CLIENT_DIR, 'index.html'));
});

/* ------------------------------------------------------------------ */
/* WEBSOCKET GATEWAY                                                   */
/* ------------------------------------------------------------------ */

const server = http.createServer(app);
function isWsOriginAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // headless CLI / test clients send no browser Origin
  if (isOriginAllowed(origin)) return true;
  try {
    const o = new URL(origin);
    return !!req.headers.host && o.host === req.headers.host;
  } catch {
    return false;
  }
}
const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 64 * 1024,
  verifyClient: (info, done) => {
    if (!isWsOriginAllowed(info.req)) return done(false, 403, 'Forbidden Origin');
    done(true);
  },
});
const wsConnectionsByIp = new Map();
const MAX_WS_PER_IP = 16;

/** rooms currently running, keyed by roomId */
const rooms = new Map();

function send(ws, type, data = {}) {
  if (ws.readyState !== ws.OPEN) return;
  ws.send(JSON.stringify({ type, ...data }));
}

function broadcastRoom(room, type, data = {}) {
  const msg = JSON.stringify({ type, ...data });
  for (const client of room.clients || []) {
    if (client.ws?.readyState === WebSocket.OPEN) client.ws.send(msg);
  }
}

function lobbyBroadcast(lobby) {
  const payload = lobby.serialize();
  for (const m of lobby.members.values()) {
    const conn = connections.get(m.userId);
    if (conn?.ws?.readyState === WebSocket.OPEN) send(conn.ws, PROTOCOL.S.LOBBY_STATE, { lobby: payload });
  }
}

/** userId -> { ws, user, lobbyId, roomId } */
const connections = new Map();

function rateLimitSocket(conn) {
  const now = Date.now();
  if (now - conn.windowStart > 1000) { conn.windowStart = now; conn.msgCount = 0; }
  conn.msgCount++;
  return conn.msgCount <= 120; // 120 messages/sec hard cap per socket
}

function bindAuthenticatedSocket(ws, token) {
  const user = accounts.authenticate(token);
  if (!user) {
    send(ws, 'error', { error: 'unauthorized', message: 'Invalid or expired session token.' });
    ws.close(4001, 'unauthorized');
    return;
  }

  // Only one live connection per account (a reconnect replaces the old socket)
  const existing = connections.get(user.id);
  if (existing && existing.ws !== ws) {
    try { existing.ws.close(4002, 'session_replaced'); } catch {}
  }

  const conn = {
    ws, user: { userId: user.id, username: user.username, displayName: user.display_name },
    lobbyId: existing?.lobbyId || null, roomId: null,
    msgCount: 0, windowStart: Date.now(),
  };
  connections.set(user.id, conn);

  const profile = accounts.getProfile(user.id);
  send(ws, PROTOCOL.S.WELCOME, {
    userId: user.id, username: user.username, displayName: user.display_name,
    protocol: PROTOCOL.version, gameVersion: GAME.version,
    profile,
    online: connections.size,
  });

  // Reconnect handling: if this account was mid-mission, re-attach the socket
  tryReconnect(conn);

  ws.on('message', (raw) => {
    if (!rateLimitSocket(conn)) { send(ws, 'error', { error: 'rate_limited' }); return; }
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return send(ws, 'error', { error: 'bad_json' }); }
    try { handleMessage(conn, msg); }
    catch (e) {
      if (e instanceof AccountError) send(ws, 'error', { error: e.code, message: e.message });
      else { console.error('[ws]', e); send(ws, 'error', { error: 'internal_error' }); }
    }
  });

  ws.on('close', () => {
    if (connections.get(user.id)?.ws === ws) connections.delete(user.id);
    handleDisconnect(conn);
  });
}

wss.on('connection', (ws, req) => {
  const remoteIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
  const activeCount = wsConnectionsByIp.get(remoteIp) || 0;
  if (activeCount >= MAX_WS_PER_IP) {
    send(ws, 'error', { error: 'too_many_connections', message: 'Too many concurrent connections.' });
    ws.close(4008, 'too_many_connections');
    return;
  }
  wsConnectionsByIp.set(remoteIp, activeCount + 1);
  ws.once('close', () => {
    const cur = wsConnectionsByIp.get(remoteIp) || 1;
    if (cur <= 1) wsConnectionsByIp.delete(remoteIp);
    else wsConnectionsByIp.set(remoteIp, cur - 1);
  });
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  // Support both first-frame { type: 'auth', token } (preferred: avoids proxy URL log leaks)
  // and ?token= query parameter for legacy/integration clients.
  const url = new URL(req.url, 'http://localhost');
  const queryToken = url.searchParams.get('token') || '';
  if (queryToken) {
    bindAuthenticatedSocket(ws, queryToken);
    return;
  }

  const authTimer = setTimeout(() => {
    send(ws, 'error', { error: 'unauthorized', message: 'Authentication timed out.' });
    ws.close(4001, 'unauthorized');
  }, 5000);

  const onFirstMessage = (raw) => {
    clearTimeout(authTimer);
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { msg = null; }
    if (!msg || msg.type !== 'auth' || !msg.token) {
      send(ws, 'error', { error: 'unauthorized', message: 'Invalid or expired session token.' });
      ws.close(4001, 'unauthorized');
      return;
    }
    bindAuthenticatedSocket(ws, msg.token);
  };
  ws.once('message', onFirstMessage);
  ws.once('close', () => clearTimeout(authTimer));
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
}, 30000).unref();

/* ------------------------------------------------------------------ */
/* MESSAGE HANDLERS                                                    */
/* ------------------------------------------------------------------ */

function checkMissionKillSwitch(conn, missionId) {
  if (missionId === 'battle_royale' && !internals.isFeatureEnabled('battle_royale_enabled', { userId: conn.user.userId })) {
    send(conn.ws, 'error', { error: 'feature_disabled', message: 'Battle Royale is temporarily disabled by Live-Ops.' });
    return false;
  }
  if (missionId === 'forbidden_realm' && !internals.isFeatureEnabled('forbidden_realm_enabled', { userId: conn.user.userId })) {
    send(conn.ws, 'error', { error: 'feature_disabled', message: 'The Forbidden Realm is temporarily disabled by Live-Ops.' });
    return false;
  }
  return true;
}

function handleMessage(conn, msg) {
  const C = PROTOCOL.C;
  switch (msg.type) {
    case C.PING: return send(conn.ws, PROTOCOL.S.PONG, { t: msg.t, serverTime: Date.now() });

    case C.HELLO: return send(conn.ws, 'hello_ack', { protocol: PROTOCOL.version, online: connections.size });

    case C.LOBBY_CREATE: {
      const mId = msg.missionId || 'hollow_signal';
      if (!checkMissionKillSwitch(conn, mId)) return;
      const biome = ARENA_BIOMES[msg.biome] ? msg.biome : null;
      const customMapId = msg.customMapId ? Number(msg.customMapId) : null;
      const lobby = lobbies.createLobby(conn.user, {
        missionId: mId,
        mode: msg.mode || 'coop',
        biome,
        customMapId,
        visibility: msg.visibility === 'public' ? 'public' : 'private',
      });
      conn.lobbyId = lobby.id;
      return lobbyBroadcast(lobby);
    }

    case C.LOBBY_JOIN: {
      const res = lobbies.joinByCode(conn.user, msg.code);
      if (res.error) return send(conn.ws, 'error', { error: res.error, message: 'That lobby could not be joined.' });
      // Join-in-progress: if the lobby is already in a mission, attach to the live room
      if (res.lobby.state === 'in_mission' && res.lobby.roomId) {
        const room = rooms.get(res.lobby.roomId);
        if (room) {
          conn.lobbyId = res.lobby.id;
          attachToRoom(conn, room);
          return lobbyBroadcast(res.lobby);
        }
      }
      conn.lobbyId = res.lobby.id;
      return lobbyBroadcast(res.lobby);
    }

    case C.LOBBY_LEAVE: {
      const lobby = lobbies.leaveLobby(conn.user.userId);
      conn.lobbyId = null;
      if (lobby) lobbyBroadcast(lobby);
      if (conn.roomId) detachFromRoom(conn);
      return send(conn.ws, 'left_lobby');
    }

    case C.PICK_HERO: {
      const hero = HEROES[msg.heroId];
      if (!hero) return send(conn.ws, 'error', { error: 'unknown_hero' });
      const profile = accounts.getProfile(conn.user.userId);
      const owned = profile.heroes.find((h) => h.heroId === msg.heroId && h.unlocked);
      if (!owned) return send(conn.ws, 'error', { error: 'hero_locked', message: `${hero.name} unlocks at level ${hero.unlockLevel}.` });
      const lobby = lobbies.setHero(conn.user.userId, msg.heroId);
      if (lobby) lobbyBroadcast(lobby);
      return send(conn.ws, 'hero_equipped', { heroId: msg.heroId });
    }

    case C.READY: {
      const lobby = lobbies.setReady(conn.user.userId, msg.ready);
      if (lobby) lobbyBroadcast(lobby);
      return;
    }

    case C.LOBBY_START: {
      const lobby = lobbies.getLobbyForUser(conn.user.userId);
      if (!lobby) return send(conn.ws, 'error', { error: 'no_lobby' });
      if (lobby.hostId !== conn.user.userId) return send(conn.ws, 'error', { error: 'not_host', message: 'Only the squad leader can deploy.' });
      const check = lobbies.canStart(lobby);
      if (!check.ok) return send(conn.ws, 'error', { error: check.error, message: 'Every hero must be selected before deploying.' });
      return startRoom(lobby);
    }

    case C.MATCHMAKE: {
      const mId = msg.missionId || 'hollow_signal';
      if (!checkMissionKillSwitch(conn, mId)) return;
      const found = lobbies.enqueue(conn.user, mId);
      if (found) {
        lobbies.markInMission(found, null); // will be set on start
        for (const m of found.members.values()) {
          const c = connections.get(m.userId);
          if (c) c.lobbyId = found.id;
        }
        // Auto-assign a default unlocked hero for each member
        for (const m of found.members.values()) {
          if (!m.heroId) {
            const prof = accounts.getProfile(m.userId);
            const starter = prof.heroes.find((h) => h.unlocked);
            if (starter) m.heroId = starter.heroId;
          }
        }
        // Auto start the matchmade lobby immediately (all players matched)
        return startRoom(found);
      }
      return send(conn.ws, PROTOCOL.S.EVENT, { event: { type: 'matchmaking', status: 'searching', queue: lobbies.queueStatus().length } });
    }

    case C.CANCEL_MATCHMAKE: {
      lobbies.dequeue(conn.user.userId);
      return send(conn.ws, PROTOCOL.S.EVENT, { event: { type: 'matchmaking', status: 'cancelled' } });
    }

    case C.INPUT: {
      const room = getRoomForConn(conn);
      if (!room) return;
      room.setInput(conn.user.userId, msg.input || {}, msg.seq);
      return;
    }

    case C.ACTION: {
      const room = getRoomForConn(conn);
      if (!room) return;
      if (msg.action?.type === 'revive') {
        const reviver = room.players.get(String(conn.user.userId));
        const target = room.players.get(String(msg.action.targetId));
        if (reviver && target) room.revivePlayer(reviver, target);
        return;
      }
      room.handleAction(conn.user.userId, msg.action || {});
      return;
    }

    case C.RESPAWN_REQUEST: {
      const room = getRoomForConn(conn);
      if (room) room.handleAction(conn.user.userId, { type: 'respawn' });
      return;
    }

    case C.EMOTE: {
      const room = getRoomForConn(conn);
      if (room) room.emit({ type: 'emote', playerId: String(conn.user.userId), emote: String(msg.emote || 'wave').slice(0, 20) });
      return;
    }

    case C.CHAT: {
      const text = sanitizeChatText(msg.text || '', 200);
      if (!text) return;
      const room = getRoomForConn(conn);
      if (room) {
        room.emit({ type: 'chat', playerId: String(conn.user.userId), username: conn.user.username, text });
        return;
      }
      const lobby = lobbies.getLobbyForUser(conn.user.userId);
      if (lobby) for (const m of lobby.members.values()) {
        const c = connections.get(m.userId);
        if (c) send(c.ws, PROTOCOL.S.CHAT, { username: conn.user.username, text });
      }
      return;
    }

    case C.SKILL_UNLOCK: {
      const result = accounts.unlockSkill(conn.user.userId, msg.heroId, msg.skillId);
      const profile = accounts.getProfile(conn.user.userId);
      return send(conn.ws, PROTOCOL.S.PROGRESSION, { skill: result, profile });
    }

    default:
      // The Forbidden Realm routes its own action vocabulary to the realm room,
      // which validates every one against authoritative state.
      if (REALM_ACTIONS.has(msg.type)) return handleRealmMessage(conn, msg);
      return send(conn.ws, 'error', { error: 'unknown_message', type: msg.type });
  }
}

/* ------------------------------------------------------------------ */
/* ROOM MANAGEMENT                                                     */
/* ------------------------------------------------------------------ */

function getRoomForConn(conn) {
  if (!conn.roomId) return null;
  return rooms.get(conn.roomId) || null;
}

function startRoom(lobby) {
  if (lobby.state === 'in_mission' && lobby.roomId && rooms.has(lobby.roomId)) return;

  let customMap = null;
  if (lobby.customMapId) {
    try {
      const m = ecosystem.getCustomMap(lobby.customMapId, lobby.hostId);
      customMap = { id: m.id, title: m.title, biome: m.biome, objects: m.data.objects };
    } catch (e) {
      console.warn(`[room] custom map ${lobby.customMapId} unavailable:`, e.message);
    }
  }

  // The Forbidden Realm runs the extended expedition state machine.
  const RoomClass = lobby.missionId === 'forbidden_realm' ? RealmRoom : Room;
  const room = new RoomClass({
    missionId: lobby.missionId,
    mode: lobby.mode,
    biome: customMap?.biome || lobby.biome || null,
    customMap,
    seed: lobby.realmSeed || undefined,
    difficulty: lobby.realmDifficulty || 'adept',
    accounts,
    onEnd: (payload) => {
      // Give clients a moment to receive the final events, then tear down
      const teardown = () => {
        try {
          if (room.snapshotTimer) { clearInterval(room.snapshotTimer); room.snapshotTimer = null; }
          for (const m of lobby.members.values()) {
            const c = connections.get(m.userId);
            if (c && c.roomId === room.id) c.roomId = null;
          }
          rooms.delete(room.id);
          room.dispose();
          // If nobody is still connected, drop every member cleanly from the lobby
          if (![...lobby.members.keys()].some((uid) => connections.has(uid))) {
            for (const uid of [...lobby.members.keys()]) lobbies.leaveLobby(uid);
            return;
          }
          lobbies.markForming(lobby);
          lobbyBroadcast(lobby);
        } catch (e) { console.error('[room] teardown failed:', e.message); }
      };
      setTimeout(teardown, 9000);
    },
  });

  // Attach players
  for (const m of lobby.members.values()) {
    const prof = accounts.getProfile(m.userId);
    const heroProg = prof.heroes.find((h) => h.heroId === m.heroId);
    const skills = heroProg?.unlockedSkills || [];
    const appearance = {
      equippedCosmetic: heroProg?.equippedCosmetic || null,
      customization: prof.customizations?.[m.heroId] || null,
    };
    room.addPlayer({ userId: m.userId, username: m.username, displayName: m.username, equippedPet: prof.equippedPet || 'aegis_spark' }, m.heroId, skills, appearance);
  }

  rooms.set(room.id, room);
  room.clients = [];
  lobbies.markInMission(lobby, room.id);

  for (const m of lobby.members.values()) {
    const c = connections.get(m.userId);
    if (c) {
      c.roomId = room.id;
      room.clients.push(c);
      send(c.ws, PROTOCOL.S.MATCH_FOUND, { roomId: room.id, lobby: lobby.serialize(), missionId: room.missionId });
    }
  }
  lobbyBroadcast(lobby);

  // Fixed-rate snapshot broadcaster
  room.snapshotTimer = setInterval(() => {
    const snapshot = room.snapshot();
    const events = room.drainEvents();
    const msg = JSON.stringify({ type: PROTOCOL.S.SNAPSHOT, snapshot, events });
    for (const c of room.clients) {
      if (c.ws?.readyState === WebSocket.OPEN) c.ws.send(msg);
    }
    if (room.state === 'won' || room.state === 'lost' || room.state === 'ended') {
      if (room.resultPayload && !room.resultSent) {
        room.resultSent = true;
        const resMsg = JSON.stringify({ type: PROTOCOL.S.RESULT, result: room.resultPayload });
        for (const c of room.clients) if (c.ws?.readyState === WebSocket.OPEN) c.ws.send(resMsg);
      }
    }
  }, 1000 / GAME.snapshotRate);

  room.start();
  console.log(`[room] started ${room.id} mission=${room.missionId} players=${room.players.size}`);
}

/* ── THE FORBIDDEN REALM :: client → authoritative room actions ───────── */
const REALM_ACTIONS = new Set([
  'realm_interact', 'realm_puzzle_begin', 'realm_puzzle_answer', 'realm_puzzle_hint',
  'realm_seal_press', 'realm_craft', 'realm_share', 'realm_verdict_ready',
]);

function handleRealmMessage(conn, msg) {
  const room = conn.roomId ? rooms.get(conn.roomId) : null;
  if (!room || !room.isRealm) return send(conn.ws, 'error', { error: 'not_in_realm' });
  const player = room.players.get(String(conn.user.userId));
  if (!player) return send(conn.ws, 'error', { error: 'not_in_room' });

  const type = msg.type || msg.action?.type;

  switch (type) {
    case 'realm_puzzle_begin': {
      const r = room.beginPuzzle(player, msg.puzzleId);
      return send(conn.ws, 'realm_action_result', { action: type, puzzleId: msg.puzzleId, ...r });
    }
    case 'realm_puzzle_hint': {
      const r = room.requestHint(player, msg.puzzleId);
      return send(conn.ws, 'realm_action_result', { action: type, puzzleId: msg.puzzleId, ...r });
    }
    case 'realm_puzzle_answer': {
      const r = room.submitPuzzleAnswer(player, msg.puzzleId, msg.answer);
      return send(conn.ws, 'realm_action_result', { action: type, puzzleId: msg.puzzleId, ...r });
    }
    case 'realm_seal_press': {
      const r = room.pressCoordinationSeal(player, msg.puzzleId, !!msg.pressing);
      return send(conn.ws, 'realm_action_result', { action: type, puzzleId: msg.puzzleId, ...r });
    }
    case 'realm_craft': {
      const r = room.craft(player, msg.craftId);
      return send(conn.ws, 'realm_action_result', { action: type, craftId: msg.craftId, ...r });
    }
    case 'realm_share': {
      const r = room.shareResources(player, String(msg.toPlayerId), msg.resource, msg.amount);
      return send(conn.ws, 'realm_action_result', { action: type, ...r });
    }
    case 'realm_interact': {
      // Generic proximity interact — used for artifact/document reads.
      return send(conn.ws, 'realm_action_result', { action: type, ok: true });
    }
    default:
      return send(conn.ws, 'error', { error: 'unknown_realm_action' });
  }
}

function attachToRoom(conn, room) {
  conn.roomId = room.id;
  const player = room.players.get(String(conn.user.userId));
  if (!player) {
    // Join-in-progress: add the player mid-mission
    const lobby = lobbies.getLobbyForUser(conn.user.userId);
    const member = lobby?.members.get(conn.user.userId);
    if (!member?.heroId) return send(conn.ws, 'error', { error: 'heroes_not_picked' });
    const prof = accounts.getProfile(conn.user.userId);
    const heroProg = prof.heroes.find((h) => h.heroId === member.heroId);
    const appearance = {
      equippedCosmetic: heroProg?.equippedCosmetic || null,
      customization: prof.customizations?.[member.heroId] || null,
    };
    room.addPlayer(
      { userId: conn.user.userId, username: conn.user.username, displayName: conn.user.displayName, equippedPet: prof.equippedPet || 'aegis_spark' },
      member.heroId,
      heroProg?.unlockedSkills || [],
      appearance,
    );
  }
  if (!room.clients.some((c) => c.user.userId === conn.user.userId)) room.clients.push(conn);
  send(conn.ws, PROTOCOL.S.MATCH_FOUND, {
    roomId: room.id, missionId: room.missionId, joinInProgress: true,
    lobby: lobbies.getLobbyForUser(conn.user.userId)?.serialize() || null,
  });
}

function detachFromRoom(conn) {
  const room = conn.roomId ? rooms.get(conn.roomId) : null;
  if (room) {
    room.clients = room.clients.filter((c) => c.user.userId !== conn.user.userId);
    room.removePlayer(String(conn.user.userId));
  }
  conn.roomId = null;
}

function handleDisconnect(conn) {
  // Keep the lobby membership for a grace period so the player can reconnect
  conn.disconnectedAt = Date.now();
  if (conn.roomId) {
    const room = rooms.get(conn.roomId);
    if (room) {
      room.clients = room.clients.filter((c) => c.user.userId !== conn.user.userId);
      const player = room.players.get(String(conn.user.userId));
      if (player) {
        player.disconnected = true;
        room.emit({ type: 'player_disconnected', playerId: player.id });
        // Grace window: give 30s to reconnect before removing from the sim
        setTimeout(() => {
          const stillGone = !connections.has(conn.user.userId);
          if (stillGone && rooms.has(conn.roomId)) {
            room.emit({ type: 'player_left', playerId: player.id });
            room.removePlayer(String(conn.user.userId));
          }
        }, 30000);
      }
    }
  }
}

// Periodic lobby & expired session reaper (prevents unbounded growth)
setInterval(() => {
  try {
    const r = lobbies.reap((roomId) => rooms.has(roomId));
    const pruned = db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Math.floor(Date.now() / 1000)).changes;
    if (r.lobbyRemoved || r.queueRemoved || pruned) {
      console.log(`[reaper] cleared ${r.lobbyRemoved} lobbies, ${r.queueRemoved} queued players, ${pruned} expired sessions`);
    }
  } catch (e) { console.error('[reaper] error', e.message); }
}, 60 * 1000).unref();

// On reconnect, re-attach to an in-progress room if the player still has one
function tryReconnect(conn) {
  const lobby = lobbies.getLobbyForUser(conn.user.userId);
  if (lobby && lobby.state === 'in_mission' && lobby.roomId) {
    const room = rooms.get(lobby.roomId);
    if (room) {
      attachToRoom(conn, room);
      const player = room.players.get(String(conn.user.userId));
      if (player) { player.disconnected = false; room.emit({ type: 'player_reconnected', playerId: player.id }); }
    }
  }
}

/* ------------------------------------------------------------------ */
/* BOOT                                                                */
/* ------------------------------------------------------------------ */

server.listen(PORT, HOST, () => {
  console.log(`\n  INFINITE HEROES  v${GAME.version}`);
  console.log(`  ───────────────────────────────────────────`);
  console.log(`  Server listening on http://${HOST}:${PORT}`);
  console.log(`  Protocol v${PROTOCOL.version}  ·  ${GAME.tickRate}Hz sim  ·  ${GAME.snapshotRate}Hz snapshots`);
  console.log(`  Database: ${process.env.IH_DB_PATH || 'data/infinite-heroes.db'}\n`);
});

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
function shutdown() {
  console.log('\n[server] shutting down…');
  for (const room of rooms.values()) { room.stop(); room.dispose(); }
  try { wss.close(); } catch {}
  try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch {}
  try { db.close(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000);
}

export { app, server, accounts, ecosystem, lobbies, rooms };


/* ------------------------------------------------------------------ */
/* PROCESS-LEVEL SAFETY NETS                                           */
/* A single malformed room/client fault must never take down the whole */
/* authoritative server. Log loudly, keep serving.                     */
/* ------------------------------------------------------------------ */
process.on('uncaughtException', (err) => {
  console.error('[fatal-guard] uncaught exception:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[fatal-guard] unhandled rejection:', reason);
});
