import type { BonusRound } from '@documents/combat/bonusRounds.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { getActionEconomy, setActionEconomy, spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { getCombatManeuverChoices } from '@documents/token/hud/tokenHudActions.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

vi.mock('@actors/creature/logic/combatConditionAEs.mjs', () => ({ applyTotalDefenseAE: vi.fn() }));

describe('bonus-round Total Defense availability', () => {
  it('uses the selected token and current round budget instead of normal actions', async () => {
    const flags: Record<string, unknown> = {};
    const combatant = {
      id: 'one',
      token: { uuid: 'Scene.test.Token.token-one' },
      getFlag: (_scope: string, key: string) => foundry.utils.getProperty(flags, key),
      setFlag: async (_scope: string, key: string, value: unknown) => {
        foundry.utils.setProperty(flags, key, structuredClone(value));
      },
    } as unknown as CombatantSrd35e;
    const token = { id: 'token-one', document: { uuid: 'Scene.test.Token.token-one' } } as unknown as TokenSrd35e;
    const otherCombatant = { id: 'two', token: { uuid: 'Scene.test.Token.token-two' } } as unknown as CombatantSrd35e;
    const otherToken = { id: 'token-two', document: { uuid: 'Scene.test.Token.token-two' } } as unknown as TokenSrd35e;
    const round: BonusRound = {
      id: 'first', status: 'active', currentRound: 0, currentIndex: 0, revision: 0,
      roundIds: ['first', 'second'],
      participants: [{ combatantId: combatant.id, grants: ['standard'], statuses: ['pending', 'pending'] }],
    };
    const combat = {
      started: true,
      getFlag: (scope: string, key: string) => key === 'bonusRounds' ? [round] : combatant.getFlag(scope, key),
      setFlag: (scope: string, key: string, value: unknown) => combatant.setFlag(scope, key, value),
      getCombatantsByToken: (id: string) => id === token.id ? [combatant] : [otherCombatant],
    };
    Object.assign(combatant, { combat });
    vi.stubGlobal('game', {
      ...game, combat,
    });

    const normal = getActionEconomy(combatant);
    normal.actions.standard = 0;
    await setActionEconomy(combatant, normal);
    await initializeBonusRoundBudget(combatant, 'first', ['standard'], 3);
    await initializeBonusRoundBudget(combatant, 'second', ['move'], 3);

    expect(getCombatManeuverChoices(token)[0].enabled).toBe(true);
    expect(getCombatManeuverChoices(otherToken)[0].enabled).toBe(false);
    await spendAction(combatant, ['standard'], 'first');
    expect(getCombatManeuverChoices(token)[0].enabled).toBe(false);
    round.currentRound = 1;
    expect(getCombatManeuverChoices(token)[0].enabled).toBe(false);
    round.currentRound = 0;
    expect(getCombatManeuverChoices(token)[0].enabled).toBe(false);
    expect(getActionEconomy(combatant)).toEqual(normal);
    round.status = 'completed';
    expect(getCombatManeuverChoices(token)[0].enabled).toBe(false);
  });
});
describe('GM-authoritative bonus Total Defense', () => {
  function setup() {
    const flags: Record<string, unknown> = {};
    const actor = { statuses: new Set<string>() };
    const token = { testUserPermission: (user: { id: string }) => user.id === 'owner' };
    const combatant = {
      id: 'one', actor, token,
      getFlag: (_scope: string, key: string) => foundry.utils.getProperty(flags, key),
      setFlag: async (_scope: string, key: string, value: unknown) => foundry.utils.setProperty(flags, key, structuredClone(value)),
    } as unknown as CombatantSrd35e;
    const round: BonusRound = {
      id: 'round', status: 'active', currentRound: 0, currentIndex: 0, revision: 3,
      roundIds: ['round'], participants: [{ combatantId: 'one', grants: ['standard'], statuses: ['pending'] }],
    };
    const combat = {
      started: true, combatants: new Map([['one', combatant]]),
      getFlag: (scope: string, key: string) => key === 'bonusRounds' ? [round] : combatant.getFlag(scope, key),
      setFlag: (scope: string, key: string, value: unknown) => combatant.setFlag(scope, key, value),
    } as unknown as CombatSrd35e;
    Object.assign(combatant, { combat });
    const gm = { id: 'gm', isGM: true };
    vi.stubGlobal('game', {
      ...game, user: gm, users: { activeGM: gm, get: (id: string) => id === 'gm' ? gm : { id, isGM: false } },
    });
    vi.stubGlobal('ui', { notifications: { error: vi.fn() } });
    vi.mocked(applyTotalDefenseAE).mockImplementation(async () => { actor.statuses.add('totalDefense'); });
    return { actor, combatant, combat, round };
  }

  it('authenticates the token owner, rejects stale turns and spends only once', async () => {
    const { actor, combatant, combat, round } = setup();
    await initializeBonusRoundBudget(combatant, 'round', ['fullRound', 'standard'], 3);
    await expect(performBonusTotalDefense(combat, 'one', 'round', 3, 'intruder')).rejects.toThrow('ActionNotAuthorized');
    await expect(performBonusTotalDefense(combat, 'one', 'round', 2, 'owner')).rejects.toThrow('ActionTurnChanged');
    const results = await Promise.allSettled([
      performBonusTotalDefense(combat, 'one', 'round', 3, 'owner'),
      performBonusTotalDefense(combat, 'one', 'round', 3, 'owner'),
    ]);
    expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(actor.statuses.has('totalDefense')).toBe(true);
    expect(getActionEconomy(combatant, 'round').actions.standard).toBe(1);
    expect(getActionEconomy(combatant).actions.standard).toBe(1);
    round.currentIndex = null;
    await expect(performBonusTotalDefense(combat, 'one', 'round', 3, 'owner')).rejects.toThrow('ActionTurnChanged');
  });

  it('warns the GM if applying the effect fails after spending', async () => {
    const { combatant, combat } = setup();
    await initializeBonusRoundBudget(combatant, 'round', ['standard'], 3);
    vi.mocked(applyTotalDefenseAE).mockRejectedValueOnce(new Error('effect update failed'));
    await expect(performBonusTotalDefense(combat, 'one', 'round', 3, 'owner')).rejects.toThrow('effect update failed');
    expect(getActionEconomy(combatant, 'round').actions.standard).toBe(0);
    expect(ui.notifications.error).toHaveBeenCalledWith('srd35e.COMBAT.BONUS_ROUND.DefensePartialFailure');
  });
});
import { applyTotalDefenseAE } from '@actors/creature/logic/combatConditionAEs.mjs';
import { performBonusTotalDefense } from '@documents/combat/bonusRoundActions.mjs';
