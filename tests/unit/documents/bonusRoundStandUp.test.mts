import { performStandUpOrDropProne } from '@actors/creature/Actions/ChangeProneStatus.mjs';
import type { Creature } from '@actors/creature/Creature.mjs';
import type { BonusRound } from '@documents/combat/bonusRounds.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { getActionEconomy, setActionEconomy } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { TokenDocumentDnd35e } from '@documents/scene/tokenDocument/TokenDocumentDnd35e.mjs';
import { isMovementActionAffordable } from '@documents/token/logic/movementActionGating.mjs';
import type { ProneToggleCardFlags } from '@source/dice/chatCards/proneToggleCard/proneToggleCard.mjs';
import { wireProneToggleCardButton } from '@source/dice/chatCards/proneToggleCard/proneToggleCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@documents/token/logic/proneToggle.mjs', () => ({ applyProneToggle: vi.fn() }));
vi.mock('@source/dice/index.mjs', async () => ({
  buildProneToggleCard: (await import('@source/dice/chatCards/proneToggleCard/proneToggleCard.mjs')).buildProneToggleCard,
}));

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const flags: Record<string, unknown> = {};
  const actor = { id: 'actor' } as Creature;
  const token = { id: 'token' } as TokenDocumentDnd35e;
  const combatant = {
    id: 'combatant', name: 'Fighter', actor, token, isOwner: true,
    getFlag: (_scope: string, key: string) => key.split('.').reduce<unknown>((value, part) => (
      typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[part] : undefined
    ), flags),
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
  } as unknown as CombatantDnd35e;
  const round: BonusRound = {
    id: 'first', status: 'active', currentRound: 0, currentIndex: 0, revision: 0,
    roundIds: ['first', 'second'],
    participants: [{ combatantId: combatant.id, grants: ['move'], statuses: ['pending', 'pending'] }],
  };
  const combat = {
    started: true,
    getFlag: () => [round],
    getCombatantsByToken: (id: string) => id === token.id ? [combatant] : [],
    getCombatantsByActor: () => [combatant],
    combatants: new Map([[combatant.id, combatant]]),
  };
  let cardFlags: ProneToggleCardFlags | undefined;
  const message = {
    id: 'card',
    getFlag: () => cardFlags,
    update: vi.fn(async (data: Record<string, unknown>) => {
      cardFlags = data['flags.dnd35e.proneToggleCard'] as ProneToggleCardFlags;
    }),
  };
  vi.stubGlobal('game', { ...game, user: { isGM: true }, combat });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: async (data: { flags: { dnd35e: { proneToggleCard: ProneToggleCardFlags } } }) => {
      cardFlags = data.flags.dnd35e.proneToggleCard;
      return message;
    },
  });
  return { actor, token, combatant, round, message, getCard: () => cardFlags };
}

describe('standing up in a bonus sequence', () => {
  it('uses the current round grant and refunds that same budget after the sequence ends', async () => {
    const { actor, token, combatant, round, message, getCard } = setup();
    await setActionEconomy(combatant, {
      actions: { move: 0, standard: 0, swift: 0, aoo: 2 },
      bab: { mainHand: 3, offHand: 3 },
      used: { move: true, standard: true, swift: true, standardAttackUsed: false, movedAfterAttack: false, chargedThisTurn: false },
    });
    const normal = getActionEconomy(combatant);
    await initializeBonusRoundBudget(combatant, 'first', ['standard'], 3);
    await initializeBonusRoundBudget(combatant, 'second', ['move'], 3);
    expect(isMovementActionAffordable(actor, 'standUp', token.id)).toBe(true);
    expect(await performStandUpOrDropProne(actor, token, 'standUp')).toBe(true);
    expect(getCard()).toMatchObject({ bonusRoundId: 'first', spentTiers: ['standard'] });
    expect(getActionEconomy(combatant, 'first').actions.standard).toBe(0);
    expect(isMovementActionAffordable(actor, 'standUp', token.id)).toBe(false);
    round.currentRound = 1;
    expect(isMovementActionAffordable(actor, 'standUp', token.id)).toBe(true);
    round.status = 'completed';
    let click: (() => void) | undefined;
    const button = { addEventListener: (_event: string, callback: () => void) => { click = callback; }, remove: vi.fn() };
    wireProneToggleCardButton(message as unknown as ChatMessage, { querySelector: () => button } as unknown as HTMLElement);
    expect(click).toBeDefined();
    click!();
    await vi.waitFor(() => expect(getCard()?.undone).toBe(true));
    expect(getActionEconomy(combatant, 'first').actions.standard).toBe(1);
    expect(getActionEconomy(combatant, 'second').actions.move).toBe(1);
    expect(getActionEconomy(combatant)).toEqual(normal);
  });

  it('rejects non-current participants and exhausted grants without spending normal actions', async () => {
    const { actor, token, combatant, round } = setup();
    await initializeBonusRoundBudget(combatant, 'first', ['move'], 3);
    round.participants[0].combatantId = 'anotherCombatant';
    expect(isMovementActionAffordable(actor, 'standUp', token.id)).toBe(false);
    expect(await performStandUpOrDropProne(actor, token, 'standUp')).toBe(false);
    round.participants[0].combatantId = combatant.id;
    round.currentIndex = null;
    expect(isMovementActionAffordable(actor, 'standUp', token.id)).toBe(false);
    expect(await performStandUpOrDropProne(actor, token, 'standUp')).toBe(false);
    expect(ui.notifications.warn).toHaveBeenCalledWith('dnd35e.COMBAT.BONUS_ROUND.NotCurrentParticipant');
    round.currentIndex = 0;
    expect(await performStandUpOrDropProne(actor, token, 'standUp')).toBe(true);
    expect(await performStandUpOrDropProne(actor, token, 'standUp')).toBe(false);
    expect(ui.notifications.warn).toHaveBeenCalledWith('dnd35e.COMBAT.BONUS_ROUND.NoStandAction');
    expect(getActionEconomy(combatant).actions.move).toBe(1);
  });

  it('still uses the normal budget when no bonus sequence is active', async () => {
    const { actor, token, combatant, round, getCard } = setup();
    round.status = 'completed';
    const normal = getActionEconomy(combatant);
    normal.actions.move = 0;
    await setActionEconomy(combatant, normal);
    expect(isMovementActionAffordable(actor, 'standUp', token.id)).toBe(true);
    expect(await performStandUpOrDropProne(actor, token, 'standUp')).toBe(true);
    expect(getCard()).toMatchObject({ spentTiers: ['standard'] });
    expect(getCard()?.bonusRoundId).toBeUndefined();
    expect(getActionEconomy(combatant).actions.standard).toBe(0);
  });
});
