import type { BonusRound } from '@documents/combat/bonusRounds.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { getActionEconomy, setActionEconomy, spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import { getCombatManeuverChoices } from '@documents/token/hud/tokenHudActions.mjs';
import type { TokenDnd35e } from '@documents/token/TokenDnd35e.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

describe('bonus-round Total Defense availability', () => {
  it('uses the selected token and current round budget instead of normal actions', async () => {
    const flags: Record<string, unknown> = {};
    const combatant = {
      id: 'one',
      getFlag: (_scope: string, key: string) => foundry.utils.getProperty(flags, key),
      setFlag: async (_scope: string, key: string, value: unknown) => {
        foundry.utils.setProperty(flags, key, structuredClone(value));
      },
    } as unknown as CombatantDnd35e;
    const token = { id: 'token-one' } as TokenDnd35e;
    const otherCombatant = { id: 'two' } as CombatantDnd35e;
    const otherToken = { id: 'token-two' } as TokenDnd35e;
    const round: BonusRound = {
      id: 'first', status: 'active', currentRound: 0, currentIndex: 0, revision: 0,
      roundIds: ['first', 'second'],
      participants: [{ combatantId: combatant.id, grants: ['standard'], statuses: ['pending', 'pending'] }],
    };
    vi.stubGlobal('game', {
      ...game,
      combat: {
        started: true,
        getFlag: () => [round],
        getCombatantsByToken: (id: string) => id === token.id ? [combatant] : [otherCombatant],
      },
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
