import type { Creature } from '@actors/creature/Creature.mjs';
import {
  getAmmoRecoveryCombat,
  getAmmoRecoveryQueue,
  hasRecoverableAmmo,
  queueRecoveryShots,
  unqueueRecoveryShots,
} from '@items/physical/ammo/logic/ammoRecoveryQueue.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeRecoveryCombat } from './fakeRecoveryCombat.mjs';

beforeEach(() => vi.stubGlobal('game', { settings: { get: () => false } }));
afterEach(() => vi.unstubAllGlobals());

const shot = { ownerUuid: 'Actor.archer', itemUuid: 'Actor.archer.Item.arrow', name: 'Arrows', recoveryChance: 50 };

describe('ammunition recovery queue', () => {
  it('only associates party members with their combat token', () => {
    const actor = { uuid: 'Actor.archer', system: { settings: { isPartyMember: true } } };
    const combat = fakeRecoveryCombat([{ actor, token: { uuid: 'Scene.test.Token.archer' } }]);
    vi.stubGlobal('game', { combat });
    expect(getAmmoRecoveryCombat(actor as Creature, 'Scene.test.Token.archer')).toBe(combat);
    expect(getAmmoRecoveryCombat(actor as Creature, 'Scene.test.Token.other')).toBeNull();
    actor.system.settings.isPartyMember = false;
    expect(getAmmoRecoveryCombat(actor as Creature, 'Scene.test.Token.archer')).toBeNull();
  });

  it('keeps simultaneous shots separate and removes exactly the withdrawn shot', async () => {
    const combat = fakeRecoveryCombat();
    await Promise.all([
      queueRecoveryShots(combat, { first: shot }),
      queueRecoveryShots(combat, { second: shot }),
    ]);
    expect(Object.keys(getAmmoRecoveryQueue(combat))).toEqual(['first', 'second']);

    await unqueueRecoveryShots(combat, ['first', 'missing']);
    expect(getAmmoRecoveryQueue(combat)).toEqual({ second: shot });
    await unqueueRecoveryShots(combat, ['second']);
    expect(hasRecoverableAmmo(combat)).toBe(false);
  });

  it('throws when the Combat update is rejected', async () => {
    const combat = fakeRecoveryCombat();
    await queueRecoveryShots(combat, { first: shot });
    combat.update.mockResolvedValueOnce(undefined as never);
    await expect(unqueueRecoveryShots(combat, ['first'])).rejects.toThrow('not accepted');
    combat.update.mockResolvedValueOnce(undefined as never);
    await expect(queueRecoveryShots(combat, { second: shot })).rejects.toThrow('not accepted');
  });

  it('reports nothing to recover while ammunition tracking is disabled', async () => {
    const combat = fakeRecoveryCombat();
    await queueRecoveryShots(combat, { first: shot });
    expect(hasRecoverableAmmo(combat)).toBe(true);
    vi.stubGlobal('game', { settings: { get: () => true } });
    expect(hasRecoverableAmmo(combat)).toBe(false);
  });
});
