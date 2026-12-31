import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openDatabase } from '../../server/db.js';
import { Accounts } from '../../server/accounts.js';
import { EcosystemService } from '../../server/ecosystem.js';
import { CommerceService } from '../../server/commerce.js';
import Room from '../../server/game/room.js';

describe('Battle Royale Safe Zone, Loot, Cover, Guest Accounts, Pets & Redeem Codes', () => {
  const dbFile = path.join(os.tmpdir(), `ih-br-unit-${Date.now()}.sqlite`);
  const db = openDatabase(dbFile);
  const accounts = new Accounts(db);
  const ecosystem = new EcosystemService(db, accounts);
  const commerce = new CommerceService(db, accounts, ecosystem);

  after(() => {
    try { db.close(); } catch {}
    for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) {
      try { fs.unlinkSync(f); } catch {}
    }
  });

  it('initializes battle_royale room with safe zone and ground loot, and damages outside-zone players', () => {
    const room = new Room({ missionId: 'battle_royale' });
    const p = room.addPlayer({ userId: 1, username: 'ApexTester', equippedPet: 'aegis_spark' }, 'vector_warden');
    assert.ok(room.safeZone, 'safeZone initialized');
    assert.equal(room.safeZone.radius, 44);
    room.spawnInitialLoot();
    assert.ok(room.loot.size >= 5, 'initial ground loot spawned');

    // Place player outside safe zone and step past storm tick
    p.x = 46;
    p.z = 0;
    p.shield = 0;
    const hpBefore = p.hp;
    room.now = 1500;
    room.updateSafeZone(0.05);
    assert.ok(p.hp < hpBefore, 'storm zone applied server-authoritative tick damage');

    // Shrink phase advancement
    room.now = 15000;
    room.safeZone.radius = 30.02;
    room.updateSafeZone(1.0);
    assert.equal(room.safeZone.phase, 2);
    room.dispose();
  });

  it('picks up loot authoritatively once and deploys Aegis cover barrier on cooldown', () => {
    const room = new Room({ missionId: 'battle_royale' });
    const p = room.addPlayer({ userId: 2, username: 'CoverTester' }, 'bulwark_seven');
    p.hp = 400;
    const crate = room.spawnLoot('medkit', p.x + 1, p.z);
    room.handleAction(p.id, { type: 'interact' });
    assert.ok(p.hp > 400, 'medkit restored HP');
    assert.equal(room.loot.has(crate.id), false, 'crate consumed after pickup');

    room.handleAction(p.id, { type: 'deploy_cover' });
    assert.equal(room.barriers.length, 1, 'Aegis cover wall spawned');
    assert.equal(room.barriers[0].kind, 'cover_wall');
    // Immediate spam should be blocked by 14s cooldown
    room.handleAction(p.id, { type: 'deploy_cover' });
    assert.equal(room.barriers.length, 1, 'cooldown blocks rapid cover wall spam');
    room.dispose();
  });

  it('supports guest sessions, permanent guest account upgrade, companion drones & single-use promo codes', () => {
    const g = accounts.createGuestSession({ userAgent: 'UnitTest' });
    assert.equal(g.profile.isGuest, true);
    assert.equal(g.profile.equippedPet, 'aegis_spark');

    // Redeem CYBERDRONE promo code (+150 CR, +50 TKN, emerald_wisp pet)
    const redeemed = commerce.redeemPromoCode(g.profile.userId, 'cyberdrone');
    assert.equal(redeemed.credits, 150);
    assert.equal(redeemed.tokens, 50);
    assert.equal(redeemed.petId, 'emerald_wisp');

    assert.throws(() => commerce.redeemPromoCode(g.profile.userId, 'CYBERDRONE'), /already redeemed/i);

    const equipPet = accounts.equipOrBuyPet(g.profile.userId, 'emerald_wisp');
    assert.equal(equipPet.equippedPet, 'emerald_wisp');

    const upgraded = accounts.upgradeGuestAccount(g.profile.userId, {
      username: `Upgraded${Date.now().toString().slice(-4)}`,
      password: 'Password123!',
    });
    assert.equal(upgraded.isGuest, false);
    assert.equal(upgraded.equippedPet, 'emerald_wisp');
    assert.ok(upgraded.credits >= 150, 'upgraded account kept redeemed credits');
  });

  it('expands battle_royale_xl & sector9_open_world to 232m multi-district sector with 18 loot crates', () => {
    const xl = new Room({ missionId: 'battle_royale_xl' });
    const p = xl.addPlayer({ userId: 3, username: 'FrontierScout' }, 'vector_warden');
    assert.equal(xl.arenaHalf, 116);
    assert.equal(xl.isExpandedWorld, true);
    assert.equal(xl.safeZone.radius, 108);
    xl.start();
    assert.ok(xl.loot.size >= 18, `expected >=18 district loot crates, got ${xl.loot.size}`);
    // Move hero into North Hangar district beyond old 46m boundary
    xl.setInput(p.id, { mx: 0, mz: -1, sprint: true, yaw: Math.PI }, 1);
    p.x = 0; p.z = -84;
    xl.setInput(p.id, { mx: 0, mz: -1, sprint: true, yaw: Math.PI }, 2);
    assert.ok(p.z < -84, `hero should traverse expanded North Hangar (${p.z})`);
    xl.dispose();

    const ow = new Room({ missionId: 'sector9_open_world' });
    assert.equal(ow.arenaHalf, 116);
    assert.equal(ow.safeZone, null);
    ow.start();
    assert.ok(ow.loot.size >= 18, 'open world frontier spawns outer district supply crates');
    ow.dispose();
  });
});
