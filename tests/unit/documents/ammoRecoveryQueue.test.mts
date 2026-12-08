import type { Creature } from '@actors/creature/Creature.mjs';
import { changeAmmoRecoveryQueue, getAmmoRecoveryCombat, getAmmoRecoveryQueue } from '@documents/combat/ammoRecoveryQueue.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  let stored: unknown;
  const actor = {
    uuid: 'Actor.archer',
    system: { settings: { isPartyMember: true } },
  };
  const combat = {
    uuid: 'Combat.test',
    started: true,
    combatants: [{ actor, token: { uuid: 'Scene.test.Token.archer' } }],
    getFlag: () => stored,
    setFlag: vi.fn(async (_scope: string, _key: string, value: unknown) => { stored = structuredClone(value); }),
  };
  const gm = { id: 'gm', isGM: true };
  vi.stubGlobal('game', { user: gm, users: { activeGM: gm }, combat });
  return { actor, combat: combat as unknown as CombatSrd35e };
}

describe('ammunition recovery queue', () => {
  it('only associates party members with their combat token', () => {
    const { actor, combat } = fixture();
    expect(getAmmoRecoveryCombat(actor as Creature, 'Scene.test.Token.archer')).toBe(combat);
    expect(getAmmoRecoveryCombat(actor as Creature, 'Scene.test.Token.other')).toBeNull();
    actor.system.settings.isPartyMember = false;
    expect(getAmmoRecoveryCombat(actor as Creature, 'Scene.test.Token.archer')).toBeNull();
  });

  it('groups owner and item, serializes simultaneous shots, and never goes negative', async () => {
    const { combat } = fixture();
    const entry = { ownerUuid: 'Actor.archer', itemUuid: 'Actor.archer.Item.arrow', name: 'Arrows', recoveryChance: 50 };
    const other = { ...entry, ownerUuid: 'Actor.other', itemUuid: 'Actor.other.Item.arrow' };
    await Promise.all([
      changeAmmoRecoveryQueue(combat, entry, 1),
      changeAmmoRecoveryQueue(combat, entry, 1),
      changeAmmoRecoveryQueue(combat, other, 1),
    ]);
    expect(getAmmoRecoveryQueue(combat)).toEqual([
      { ...entry, quantity: 2 },
      { ...other, quantity: 1 },
    ]);
    await changeAmmoRecoveryQueue(combat, entry, -1);
    await changeAmmoRecoveryQueue(combat, entry, -1);
    await changeAmmoRecoveryQueue(combat, entry, -1);
    expect(getAmmoRecoveryQueue(combat)).toEqual([{ ...other, quantity: 1 }]);
  });
});
