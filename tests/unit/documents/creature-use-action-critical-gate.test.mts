import { Creature } from '@actors/creature/Creature.mjs';
import { DEX, STR } from '@constants/abilities.mjs';
import { MeleeWeaponAttack } from '@items/physical/weapon/actions/MeleeAttack/MeleeAttackDataModel.mjs';
import { ProjectileAttack } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackDataModel.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@documents/token/logic/getActorToken.mjs', () => ({ getActorToken: () => undefined }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Creature.useAction()', () => {
  it('rejects a critically broken action before building any execution context', async () => {
    const action = { _id: 'atk1', hasCriticalPreparationIssue: true };
    const item = { system: { actions: [action] } };
    const creature = Object.create(Creature.prototype) as Creature;
    (creature as unknown as { items: { get: (id: string) => unknown } }).items = {
      get: (id: string) => (id === 'item1' ? item : undefined),
    };

    const result = await creature.useAction('item1', 'atk1');

    expect(result).toEqual({ cancelled: true, reason: 'actionHasCriticalIssue', warnings: [] });
  });

  describe('concrete context dispatch', () => {
    it.each([
      { Model: MeleeWeaponAttack, ability: STR },
      { Model: ProjectileAttack, ability: DEX },
    ])('uses $Model.name to prepare the attack ability', async ({ Model, ability }) => {
      vi.stubGlobal('game', { ...game, combat: null });
      vi.stubGlobal('foundry', {
        ...foundry,
        canvas: { ...foundry.canvas, placeables: { Token: class {} } },
      });
      const action = new Model({});
      Object.defineProperty(action, '_id', { value: 'attack' });
      const result = { cancelled: true, reason: 'dialogCancelled', warnings: [] };
      const execute = vi.spyOn(action, 'executeAction').mockResolvedValue(result);
      const item = { system: { actions: [action], equippedSlotIds: ['mainHand'] } };
      const creature = Object.create(Creature.prototype) as Creature;
      Object.defineProperties(creature, {
        items: { value: new Map([['weapon', item]]) },
        system: { value: { bab: 6 } },
        events: { value: { emit: vi.fn().mockResolvedValue(undefined) } },
      });

      expect(await creature.useAction('weapon', 'attack', [], { free: true })).toBe(result);
      expect(execute).toHaveBeenCalledWith(expect.objectContaining({
        actor: creature, target: [], attackAbility: ability, damageAbility: STR, isFree: true,
      }));
    });
  });
});

