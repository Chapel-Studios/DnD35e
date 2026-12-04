import type { Creature } from '@actors/creature/index.mjs';
import { BOTH_HANDS_EQUIP_SLOT } from '@constants/equipmentSlots.mjs';
import { getBonusRoundBudget, initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import {
  canUseAction,
  getActionEconomy,
  getHandBab,
  getTwoWeaponFightingChoice,
  refundAction,
  refundAttackAction,
  refundHandBab,
  resetActionEconomy,
  setTwoWeaponFightingChoice,
  spendAction,
  spendAttackAction,
  spendHandBab,
} from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import { getMovementSession, setMovementSession } from '@documents/combat/combatant/movementSession.mjs';
import { describe, expect, it } from 'vitest';

function buildCombatant(): CombatantSrd35e {
  const flags: Record<string, unknown> = {};
  const combatFlags: Record<string, unknown> = {};
  function get(path: string, root: Record<string, unknown> = flags): unknown {
    return path.split('.').reduce<unknown>((value, key) => (
      typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined
    ), root);
  }
  const combat = {
    getFlag: (_scope: string, key: string) => get(key, combatFlags),
    setFlag: async (_scope: string, key: string, value: unknown) => {
      const parts = key.split('.');
      const last = parts.pop()!;
      let node = combatFlags;
      for (const part of parts) {
        node[part] ??= {};
        node = node[part] as Record<string, unknown>;
      }
      node[last] = structuredClone(value);
    },
  };
  return {
    id: 'combatant',
    combat,
    getFlag: (_scope: string, key: string) => get(key),
    setFlag: async (_scope: string, key: string, value: unknown) => {
      const parts = key.split('.');
      const last = parts.pop()!;
      let node = flags;
      for (const part of parts) {
        node[part] ??= {};
        node = node[part] as Record<string, unknown>;
      }
      node[last] = structuredClone(value);
    },
    unsetFlag: async (_scope: string, key: string) => { delete flags[key]; },
  } as unknown as CombatantSrd35e;
}

const actor = { system: { bab: 6, aooCount: 2 } } as Creature;

describe('bonus-round budgets', () => {
  it('spends a full-round grant without changing the normal economy or movement session', async () => {
    const combatant = buildCombatant();
    await resetActionEconomy(combatant, actor);
    await spendAction(combatant, ['move']);
    await setMovementSession(combatant, { ...getMovementSession(combatant), cumulativeCost: 15, category: 'normal' });
    const normalEconomy = getActionEconomy(combatant);
    const normalMovement = getMovementSession(combatant);

    await initializeBonusRoundBudget(combatant, 'round1', ['fullRound', 'aoo'], actor.system.bab);
    expect(getBonusRoundBudget(combatant, 'round1').aooAvailable).toBe(true);
    expect(getActionEconomy(combatant, 'round1').actions.aoo).toBe(0);
    expect(await spendAction(combatant, ['fullRound'], 'round1')).toEqual(['move', 'standard']);
    expect(canUseAction(combatant, ['fullRound'], 'round1')).toBeNull();
    await setMovementSession(combatant, { ...getMovementSession(combatant, 'round1'), cumulativeCost: 30 }, 'round1');

    expect(getActionEconomy(combatant)).toEqual(normalEconomy);
    expect(getMovementSession(combatant)).toEqual(normalMovement);
    expect(getMovementSession(combatant, 'round1').cumulativeCost).toBe(30);
  });

  it('downgrades a bonus standard action to move and refunds only its original round', async () => {
    const combatant = buildCombatant();
    await resetActionEconomy(combatant, actor);
    await initializeBonusRoundBudget(combatant, 'first', ['standard'], actor.system.bab);
    expect(await spendAction(combatant, ['move'], 'first')).toEqual(['standard']);
    expect(canUseAction(combatant, ['standard'], 'first')).toBeNull();
    await initializeBonusRoundBudget(combatant, 'second', ['move'], actor.system.bab);
    await spendAction(combatant, ['move'], 'second');
    const normal = getActionEconomy(combatant);
    await refundAction(combatant, ['standard'], 'first');
    expect(getActionEconomy(combatant, 'first').actions.standard).toBe(1);
    expect(getActionEconomy(combatant, 'second').actions.move).toBe(0);
    expect(getActionEconomy(combatant)).toEqual(normal);
  });

  it('keeps attack-sequence and BAB refunds in the specified bonus round', async () => {
    const combatant = buildCombatant();
    await resetActionEconomy(combatant, actor);
    await initializeBonusRoundBudget(combatant, 'round', ['standard'], actor.system.bab);
    const spent = await spendAttackAction(combatant, 'round');
    expect(spent).not.toBeNull();
    await spendHandBab(combatant, BOTH_HANDS_EQUIP_SLOT, 5, 'round');
    expect(getHandBab(combatant, BOTH_HANDS_EQUIP_SLOT, 'round')).toBe(1);
    await refundAttackAction(combatant, spent!, 'round');
    await refundHandBab(combatant, BOTH_HANDS_EQUIP_SLOT, 5, actor, 'round');
    expect(getActionEconomy(combatant, 'round').actions.standard).toBe(1);
    expect(getHandBab(combatant, BOTH_HANDS_EQUIP_SLOT, 'round')).toBe(6);
    expect(getActionEconomy(combatant).actions).toEqual({ standard: 1, move: 1, swift: 1, aoo: 2 });
  });

  it('resolves repeated move requests against distinct pools', async () => {
    const combatant = buildCombatant();
    await initializeBonusRoundBudget(combatant, 'round', ['fullRound'], actor.system.bab);
    expect(await spendAction(combatant, ['move', 'move'], 'round')).toEqual(['move', 'standard']);
    expect(getActionEconomy(combatant, 'round').actions).toEqual({ standard: 0, move: 0, swift: 0, aoo: 0 });
  });

  it('keeps two-weapon choices separate across normal and bonus rounds', async () => {
    const combatant = buildCombatant();
    await setTwoWeaponFightingChoice(combatant, true);
    await initializeBonusRoundBudget(combatant, 'first', ['standard'], actor.system.bab);
    await initializeBonusRoundBudget(combatant, 'second', ['standard'], actor.system.bab);
    expect(getTwoWeaponFightingChoice(combatant, 'first')).toBeUndefined();
    await setTwoWeaponFightingChoice(combatant, false, 'first');
    expect(getTwoWeaponFightingChoice(combatant, 'first')).toBe(false);
    expect(getTwoWeaponFightingChoice(combatant, 'second')).toBeUndefined();
    expect(getTwoWeaponFightingChoice(combatant)).toBe(true);
  });

  it('rejects missing budgets, reinitialization, and generic AoO spending', async () => {
    const combatant = buildCombatant();
    expect(() => getActionEconomy(combatant, 'missing')).toThrow('Missing bonus-round budget');
    expect(() => getActionEconomy(combatant, '')).toThrow('Invalid bonus-round budget identity');
    expect(() => getActionEconomy(combatant, 'invalid.path')).toThrow('Invalid bonus-round budget identity');
    await initializeBonusRoundBudget(combatant, 'round', ['aoo'], actor.system.bab);
    await expect(initializeBonusRoundBudget(combatant, 'round', ['move'], actor.system.bab)).rejects.toThrow('already exists');
    expect(() => canUseAction(combatant, ['aoo'], 'round')).toThrow('shared AoO pool');
    await combatant.combat!.setFlag('srd35e', 'bonusRoundBudgets.combatant.invalid', { aooAvailable: true });
    expect(() => getActionEconomy(combatant, 'invalid')).toThrow('Invalid bonus-round budget');
  });

  it('does not trust an owner-edited combatant budget flag', async () => {
    const combatant = buildCombatant();
    await initializeBonusRoundBudget(combatant, 'round', ['move'], 3);
    await spendAction(combatant, ['move'], 'round');
    await combatant.setFlag('srd35e', 'bonusRoundBudgets.combatant.round', {
      economy: { actions: { move: 99 } },
    });
    expect(getActionEconomy(combatant, 'round').actions.move).toBe(0);
  });
});
