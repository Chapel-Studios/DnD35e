import type { Creature } from '@actors/creature/Creature.mjs';
import { getActiveCombatant, getAoOActionChoices, getCombatManeuverChoices, getWeaponActionChoices, isActiveAoOBonusTurn } from '@documents/token/hud/tokenHudActions.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import type { IWeaponAction } from '@items/physical/weapon/actions/WeaponAttack/types.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const budget = vi.hoisted(() => ({ active: true, aooAvailable: true, canUseAoO: true }));
vi.mock('@documents/combat/bonusRoundStore.mjs', () => ({
  getActiveBonusBudgetId: () => budget.active ? 'budget' : undefined,
  getActiveBonusRound: () => undefined,
}));
vi.mock('@documents/combat/combatant/bonusRoundBudget.mjs', () => ({
  getBonusRoundBudget: () => ({ aooAvailable: budget.aooAvailable }),
}));
vi.mock('@documents/combat/combatant/combatantActionEconomy.mjs', () => ({
  canUseAoO: () => budget.canUseAoO,
  canUseHandAttack: () => true,
  getHandBab: (_combatant: unknown, hand: string) => hand === 'offHand' ? 1 : 6,
  canUseAction: () => 'standard',
}));

function setup() {
  budget.active = true;
  budget.aooAvailable = true;
  budget.canUseAoO = true;
  const entry: IWeaponAction = {
    id: 'attack', itemId: 'sword', itemUuid: 'Actor.hero.Item.sword', type: 'melee_weapon_attack',
    name: 'Indexed attack', img: 'sword.webp', isTopLevel: true, wieldedHand: 'offHand',
    isSystem: true, canBeUsedAsAoO: true,
  };
  const actions: Record<string, IWeaponAction> = {
    sword_attack: entry,
    bow_attack: {
      ...entry, id: 'projectile', itemId: 'bow', itemUuid: 'Actor.hero.Item.bow',
      type: 'projectile_attack', name: 'Indexed shot', canBeUsedAsAoO: false, wieldedHand: 'bothHands',
    },
    sword_chain: { ...entry, id: 'chain', isTopLevel: false },
    sword_ineligible: { ...entry, id: 'ineligible', canBeUsedAsAoO: false },
  };
  const actor: Creature = Object.create(null);
  Object.defineProperties(actor, {
    system: { value: { bab: 6, actions } },
    items: { get: () => { throw new Error('HUD discovery must not read source items.'); } },
  });
  const token: TokenSrd35e = Object.create(null);
  Object.defineProperties(token, {
    id: { value: 'token' },
    document: { value: { uuid: 'Scene.current.Token.token' } },
  });
  const resolveItem = vi.fn(() => { throw new Error('HUD discovery must not resolve source items.'); });
  vi.stubGlobal('fromUuid', resolveItem);
  vi.stubGlobal('game', {
    ...game,
    combat: {
      started: true,
      getCombatantsByToken: () => [{ id: 'combatant', token: { uuid: token.document.uuid } }],
      getFlag: () => undefined,
    },
  });
  return { actor, token, actions, resolveItem };
}

afterEach(() => vi.unstubAllGlobals());

describe('HUD action-index discovery', () => {
  it('builds weapon entries entirely from the prepared index, including hand-specific BAB', async () => {
    const { actor, token, resolveItem } = setup();
    const choices = await getWeaponActionChoices(actor, token);
    expect(choices.map(choice => choice.actionId)).toEqual(['attack', 'projectile', 'ineligible']);
    expect(choices[0]).toMatchObject({
      itemId: 'sword', label: 'Indexed attack (1)', img: 'sword.webp', enabled: true,
    });
    expect(resolveItem).not.toHaveBeenCalled();
  });

  it('uses indexed AoO eligibility and full BAB, and reflects index removals', async () => {
    const { actor, token, actions, resolveItem } = setup();
    expect(await getAoOActionChoices(actor, token)).toEqual([{
      itemId: 'sword', actionId: 'attack', label: 'Indexed attack (6)', img: 'sword.webp', enabled: true,
    }]);
    budget.canUseAoO = false;
    expect(await getAoOActionChoices(actor, token)).toMatchObject([{ enabled: false }]);
    delete actions.sword_attack;
    expect(await getAoOActionChoices(actor, token)).toEqual([]);
    expect(resolveItem).not.toHaveBeenCalled();
  });

  it('does not expose AoOs outside an active AoO grant', async () => {
    const { actor, token } = setup();
    budget.aooAvailable = false;
    expect(await getAoOActionChoices(actor, token)).toEqual([]);
    budget.aooAvailable = true;
    budget.active = false;
    expect(await getAoOActionChoices(actor, token)).toEqual([]);
  });

  it('ignores a foreign-scene combatant with the same token ID for all HUD budgets', async () => {
    const { actor, token } = setup();
    vi.stubGlobal('game', {
      ...game,
      combat: {
        started: true,
        getCombatantsByToken: () => [{ id: 'foreign', token: { uuid: 'Scene.other.Token.token' } }],
        getFlag: () => undefined,
      },
    });
    expect(getActiveCombatant(token)).toBeUndefined();
    expect(isActiveAoOBonusTurn(token)).toBe(false);
    expect(await getAoOActionChoices(actor, token)).toEqual([]);
    expect((await getWeaponActionChoices(actor, token))[0]).toMatchObject({ label: 'Indexed attack (6)', enabled: true });
    expect(getCombatManeuverChoices(token)[0]).toMatchObject({ enabled: true });
  });
});
