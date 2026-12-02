import { performBonusStandUp, performStandUpOrDropProne } from '@actors/creature/Actions/ChangeProneStatus.mjs';
import type { Creature } from '@actors/creature/Creature.mjs';
import type { BonusRound } from '@documents/combat/bonusRounds.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { getActionEconomy, setActionEconomy } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import { getMovementSession, setMovementSession } from '@documents/combat/combatant/movementSession.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import type { TokenDocumentDnd35e } from '@documents/scene/tokenDocument/TokenDocumentDnd35e.mjs';
import { isMovementActionAffordable } from '@documents/token/logic/movementActionGating.mjs';
import { applyProneToggle } from '@documents/token/logic/proneToggle.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import type { ProneToggleCardFlags } from '@source/dice/chatCards/proneToggleCard/proneToggleCard.mjs';
import { wireProneToggleCardButton } from '@source/dice/chatCards/proneToggleCard/proneToggleCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@documents/token/logic/proneToggle.mjs', () => ({ applyProneToggle: vi.fn() }));
vi.mock('@helpers/gmRequests.mjs', () => ({ requestGm: vi.fn() }));
vi.mock('@source/dice/index.mjs', async () => ({
  buildProneToggleCard: (await import('@source/dice/chatCards/proneToggleCard/proneToggleCard.mjs')).buildProneToggleCard,
}));

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const flags: Record<string, unknown> = {};
  const actor = { id: 'actor', statuses: new Set(['prone']) } as unknown as Creature;
  const token = { id: 'token', uuid: 'Scene.scene.Token.token', testUserPermission: (user: { id: string }) => user.id === 'owner' } as unknown as TokenDocumentDnd35e;
  vi.mocked(applyProneToggle).mockImplementation(async (_actor, _token, prone) => {
    if (prone) actor.statuses.add('prone');
    else actor.statuses.delete('prone');
  });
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
    id: 'original',
    uuid: 'Combat.original',
    started: true,
    getFlag: (scope: string, key: string) => key === 'bonusRounds' ? [round] : combatant.getFlag(scope, key),
    setFlag: (scope: string, key: string, value: unknown) => combatant.setFlag(scope, key, value),
    getCombatantsByToken: (id: string) => id === token.id ? [combatant] : [],
    getCombatantsByActor: () => [combatant],
    combatants: new Map([[combatant.id, combatant]]),
  };
  Object.assign(combatant, { combat });
  let cardFlags: ProneToggleCardFlags | undefined;
  const message = {
    id: 'card',
    author: { isGM: true },
    getFlag: () => cardFlags,
    update: vi.fn(async (data: Record<string, unknown>) => {
      cardFlags = data['flags.dnd35e.proneToggleCard'] as ProneToggleCardFlags;
    }),
  };
  const gm = { id: 'gm', isGM: true };
  vi.stubGlobal('game', {
    ...game, user: gm, combat, messages: new Map([['card', message]]),
    users: { activeGM: gm, get: (id: string) => id === 'gm' ? gm : { id, isGM: false } },
  });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn(), error: vi.fn() } });
  vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: (uuid: string) => uuid === combat.uuid ? combat : null } });
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: async (data: { flags: { dnd35e: { proneToggleCard: ProneToggleCardFlags } } }) => {
      cardFlags = data.flags.dnd35e.proneToggleCard;
      return message;
    },
  });
  return { actor, token, combatant, combat, round, message, getCard: () => cardFlags };
}

describe('bonus movement HUD affordability', () => {
  it('uses the current round budget and movement session instead of the normal turn', async () => {
    const { actor, token, combatant, round } = setup();
    const normal = getActionEconomy(combatant);
    normal.actions.move = 0;
    normal.actions.standard = 0;
    await setActionEconomy(combatant, normal);
    await setMovementSession(combatant, { ...getMovementSession(combatant), category: 'normal', cumulativeCost: 20 });
    await initializeBonusRoundBudget(combatant, 'first', ['fullRound'], 3);
    await initializeBonusRoundBudget(combatant, 'second', ['move'], 3);

    expect(isMovementActionAffordable(actor, 'fiveFootStep', token.id)).toBe(true);
    expect(isMovementActionAffordable(actor, 'run', token.id)).toBe(true);
    expect(isMovementActionAffordable(actor, 'charge', token.id)).toBe(true);
    await setMovementSession(combatant, { ...getMovementSession(combatant, 'first'), category: 'step', cumulativeCost: 5 }, 'first');
    expect(isMovementActionAffordable(actor, 'run', token.id)).toBe(false);
    expect(isMovementActionAffordable(actor, 'charge', token.id)).toBe(false);

    round.currentRound = 1;
    expect(isMovementActionAffordable(actor, 'run', token.id)).toBe(true);
    expect(isMovementActionAffordable(actor, 'charge', token.id)).toBe(false);
    expect(getActionEconomy(combatant)).toEqual(normal);
    expect(getMovementSession(combatant).cumulativeCost).toBe(20);
  });

  it('uses the HUD token combatant for linked actors and disables other bonus participants', async () => {
    const { actor, token, combatant, combat, round } = setup();
    await initializeBonusRoundBudget(combatant, 'first', ['fullRound'], 3);
    const other = { id: 'other', actor } as unknown as CombatantDnd35e;
    combat.getCombatantsByActor = () => [other, combatant];
    combat.getCombatantsByToken = (id: string) => id === token.id ? [combatant] : [other];
    expect(isMovementActionAffordable(actor, 'charge', token.id)).toBe(true);
    expect(isMovementActionAffordable(actor, 'charge', 'otherToken')).toBe(false);
    round.currentIndex = null;
    expect(isMovementActionAffordable(actor, 'run', token.id)).toBe(false);
    expect(isMovementActionAffordable(actor, 'fiveFootStep', token.id)).toBe(false);
  });

  it('lets a standard grant cover movement but does not grant movement for AoO alone', async () => {
    const { actor, token, combatant, round } = setup();
    await initializeBonusRoundBudget(combatant, 'first', ['standard'], 3);
    round.participants[0].grants = ['standard'];
    expect(isMovementActionAffordable(actor, 'run', token.id)).toBe(true);
    expect(isMovementActionAffordable(actor, 'charge', token.id)).toBe(false);
    await initializeBonusRoundBudget(combatant, 'second', ['aoo'], 3);
    round.currentRound = 1;
    round.participants[0].grants = ['aoo'];
    expect(isMovementActionAffordable(actor, 'run', token.id)).toBe(false);
    expect(isMovementActionAffordable(actor, 'fiveFootStep', token.id)).toBe(false);
  });
});

describe('standing up in a bonus sequence', () => {
  it('uses the current round grant and refunds that same budget after the sequence ends', async () => {
    const { actor, token, combatant, combat, round, message, getCard } = setup();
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
    expect(getCard()).toMatchObject({ combatUuid: combat.uuid, bonusRoundId: 'first', spentTiers: ['standard'] });
    expect(getActionEconomy(combatant, 'first').actions.standard).toBe(0);
    expect(isMovementActionAffordable(actor, 'standUp', token.id)).toBe(false);
    round.currentRound = 1;
    expect(isMovementActionAffordable(actor, 'standUp', token.id)).toBe(true);
    round.status = 'completed';
    const otherCombatant = { id: combatant.id };
    vi.stubGlobal('game', { ...game, combat: { combatants: new Map([[combatant.id, otherCombatant]]) } });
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
    actor.statuses.add('prone');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await performStandUpOrDropProne(actor, token, 'standUp')).toBe(false);
    expect(ui.notifications.error).toHaveBeenCalledWith('dnd35e.COMBAT.BONUS_ROUND.NoStandAction');
    vi.restoreAllMocks();
    expect(getActionEconomy(combatant).actions.move).toBe(1);
  });

  it('authorizes and serializes player requests against the active bonus turn', async () => {
    const { actor, combatant, combat, round } = setup();
    await initializeBonusRoundBudget(combatant, 'first', ['fullRound', 'move'], 3);
    await expect(performBonusStandUp(combat as unknown as CombatDnd35e, combatant.id, round.id, 0, 'intruder')).rejects.toThrow('ActionNotAuthorized');
    const results = await Promise.allSettled([
      performBonusStandUp(combat as unknown as CombatDnd35e, combatant.id, round.id, 0, 'owner'),
      performBonusStandUp(combat as unknown as CombatDnd35e, combatant.id, round.id, 0, 'owner'),
    ]);
    expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(actor.statuses.has('prone')).toBe(false);
    expect(getActionEconomy(combatant, 'first').actions.move).toBe(1);
    expect(getActionEconomy(combatant).actions.move).toBe(1);
    await expect(performBonusStandUp(combat as unknown as CombatDnd35e, combatant.id, round.id, 1, 'owner')).rejects.toThrow('ActionTurnChanged');
  });

  it('requests player stand-up without spending locally and reports an unavailable GM', async () => {
    const { actor, token, combatant, round } = setup();
    vi.mocked(requestGm).mockClear();
    vi.mocked(applyProneToggle).mockClear();
    await initializeBonusRoundBudget(combatant, 'first', ['move'], 3);
    vi.stubGlobal('game', { ...game, user: { id: 'owner', isGM: false } });
    vi.mocked(requestGm).mockResolvedValueOnce();
    expect(await performStandUpOrDropProne(actor, token, 'standUp')).toBe(true);
    expect(requestGm).toHaveBeenCalledWith('bonusStandUp', {
      combatId: 'original', combatantId: combatant.id, roundId: round.id, revision: 0,
    });
    expect(getActionEconomy(combatant, 'first').actions.move).toBe(1);
    expect(applyProneToggle).not.toHaveBeenCalled();
    vi.mocked(requestGm).mockRejectedValueOnce(new Error('No active GM'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await performStandUpOrDropProne(actor, token, 'standUp')).toBe(false);
    expect(ui.notifications.error).toHaveBeenCalledWith('No active GM');
    vi.restoreAllMocks();
  });

  it('warns the GM if standing fails after spending the bonus action', async () => {
    const { combatant, combat, round } = setup();
    await initializeBonusRoundBudget(combatant, 'first', ['move'], 3);
    vi.mocked(applyProneToggle).mockRejectedValueOnce(new Error('condition write failed'));
    await expect(performBonusStandUp(combat as unknown as CombatDnd35e, combatant.id, round.id, 0, 'owner'))
      .rejects.toThrow('condition write failed');
    expect(ui.notifications.error).toHaveBeenCalledWith('dnd35e.COMBAT.BONUS_ROUND.StandPartialFailure');
    expect(getActionEconomy(combatant, 'first').actions.move).toBe(0);
  });

  it('rejects a token with the same id from another scene', async () => {
    const { actor, token, combatant } = setup();
    vi.mocked(applyProneToggle).mockClear();
    await initializeBonusRoundBudget(combatant, 'first', ['move'], 3);
    const otherToken = { ...token, uuid: 'Scene.other.Token.token' } as unknown as TokenDocumentDnd35e;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await performStandUpOrDropProne(actor, otherToken, 'standUp')).toBe(false);
    expect(getActionEconomy(combatant, 'first').actions.move).toBe(1);
    expect(applyProneToggle).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('refuses Undo before changing the condition if the original bonus budget is unavailable', async () => {
    const { actor, token, combatant, message, getCard } = setup();
    await initializeBonusRoundBudget(combatant, 'first', ['move'], 3);
    await performStandUpOrDropProne(actor, token, 'standUp');
    vi.mocked(applyProneToggle).mockClear();
    const getFlag = combatant.getFlag.bind(combatant);
    combatant.getFlag = ((scope: string, key: string) => key.startsWith('bonusRoundBudgets.') ? undefined : getFlag(scope, key)) as typeof combatant.getFlag;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    let click: (() => void) | undefined;
    const button = { addEventListener: (_event: string, callback: () => void) => { click = callback; }, remove: vi.fn() };
    wireProneToggleCardButton(message as unknown as ChatMessage, { querySelector: () => button } as unknown as HTMLElement);
    click!();
    await vi.waitFor(() => expect(ui.notifications.error).toHaveBeenCalled());
    expect(applyProneToggle).not.toHaveBeenCalled();
    expect(getCard()?.undone).toBe(false);
    log.mockRestore();
  });

  it('does not process a second Undo click while the first is still pending', async () => {
    const { actor, token, combatant, message, getCard } = setup();
    await initializeBonusRoundBudget(combatant, 'first', ['move'], 3);
    await performStandUpOrDropProne(actor, token, 'standUp');
    vi.mocked(applyProneToggle).mockClear();
    let release!: () => void;
    vi.mocked(applyProneToggle).mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    let click: (() => void) | undefined;
    const button = { addEventListener: (_event: string, callback: () => void) => { click = callback; }, remove: vi.fn() };
    wireProneToggleCardButton(message as unknown as ChatMessage, { querySelector: () => button } as unknown as HTMLElement);
    click!();
    click!();
    await vi.waitFor(() => expect(applyProneToggle).toHaveBeenCalledTimes(1));
    release();
    await vi.waitFor(() => expect(getCard()?.undone).toBe(true));
    click!();
    expect(getActionEconomy(combatant, 'first').actions.move).toBe(1);
    expect(applyProneToggle).toHaveBeenCalledTimes(1);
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
