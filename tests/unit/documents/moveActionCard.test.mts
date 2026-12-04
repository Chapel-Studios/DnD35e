import type { ActorSrd35e } from '@actors/baseActor/index.mjs';
import { getActionEconomy } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import { getMovementSession } from '@documents/combat/combatant/movementSession.mjs';
import type { MoveActionCardFlags } from '@source/dice/chatCards/moveActionCard/moveActionCard.mjs';
import { syncMovementCardSpend, upsertMoveActionCard, wireMoveActionCardButton } from '@source/dice/chatCards/moveActionCard/moveActionCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@settings/index.mjs', () => ({
  useSettingsStore: () => ({ measurement: { distanceDisplayShortLabel: { value: 'ft' } } }),
}));
afterEach(() => vi.unstubAllGlobals());

describe('movement-card full attack bookkeeping', () => {
  it('retains a free step origin and allows Undo without refunding the full attack', async () => {
    const origin = { x: 100, y: 200, elevation: 0 };
    let cardFlags: MoveActionCardFlags | undefined;
    const update = vi.fn(async (data: Record<string, unknown>) => {
      cardFlags = data['flags.srd35e.moveActionCard'] as MoveActionCardFlags;
    });
    const message = { id: 'step-card', update };
    const flags: Record<string, unknown> = {
      actionEconomy: { actions: { standard: 0, move: 0 }, used: { standardAttackUsed: true, fullAttackUsed: true } },
      movementSession: { category: 'step', cumulativeCost: 5, spentTiers: [], messageId: 'step-card' },
    };
    const revertRecordedMovement = vi.fn().mockResolvedValue(true);
    const combatant = {
      id: 'combatant', name: 'Attacker', combat: { uuid: 'Combat.original' },
      token: { movementHistory: [{ movementId: 'step' }], revertRecordedMovement }, isOwner: true,
      getFlag: (_scope: string, key: string) => flags[key],
      setFlag: async (_scope: string, key: string, value: unknown) => { flags[key] = value; },
    } as unknown as CombatantSrd35e;
    const create = vi.fn(async (data: { flags: { srd35e: { moveActionCard: MoveActionCardFlags } } }) => {
      cardFlags = data.flags.srd35e.moveActionCard;
      return message;
    });
    vi.stubGlobal('CONFIG', { Token: { movement: { actions: { fiveFootStep: { label: 'Step' } } } } });
    vi.stubGlobal('ChatMessage', { create, getSpeaker: () => ({}) });
    vi.stubGlobal('game', {
      ...game, combat: { combatants: { get: () => combatant } },
    });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: () => game.combat } });
    await upsertMoveActionCard(combatant, {} as ActorSrd35e, 'fiveFootStep',
      { spent: [], cost: 5, budget: 5, overBudget: false, provokes: false, movementIds: ['step'] }, origin, null);
    expect(cardFlags?.priorPosition).toEqual(origin);

    let click: (() => void) | undefined;
    const button = { addEventListener: (_event: string, callback: () => void) => { click = callback; }, remove: vi.fn() };
    const html = { querySelector: () => button } as unknown as HTMLElement;
    const chatMessage = { ...message, getFlag: () => cardFlags } as unknown as ChatMessage;
    wireMoveActionCardButton(chatMessage, html);
    expect(click).toBeDefined();
    click!();
    await vi.waitFor(() => expect(revertRecordedMovement).toHaveBeenCalledWith('step'));
    expect(getMovementSession(combatant).category).toBe('step');
    expect(getActionEconomy(combatant).actions).toMatchObject({ standard: 0, move: 0 });
  });

  it('refuses chat Undo if later movement belongs to another budget', async () => {
    const warn = vi.fn();
    const revertRecordedMovement = vi.fn();
    const flags = {
      combatantId: 'combatant', combatUuid: 'Combat.original', movementIds: ['first'], undone: false, isSessionCard: true,
    } as MoveActionCardFlags;
    const combatant = {
      id: 'combatant', isOwner: true,
      token: { movementHistory: [{ movementId: 'first' }, { movementId: 'later' }], revertRecordedMovement },
    } as unknown as CombatantSrd35e;
    vi.stubGlobal('game', { ...game, combat: { combatants: { get: () => combatant } } });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: () => game.combat } });
    vi.stubGlobal('ui', { notifications: { warn } });
    let click: (() => void) | undefined;
    const button = { addEventListener: (_event: string, callback: () => void) => { click = callback; }, remove: vi.fn() };
    wireMoveActionCardButton({ getFlag: () => flags } as unknown as ChatMessage, { querySelector: () => button } as unknown as HTMLElement);
    click!();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(revertRecordedMovement).not.toHaveBeenCalled();
  });

  it('resolves Undo against the original combat after combat selection changes', async () => {
    const revertRecordedMovement = vi.fn().mockResolvedValue(true);
    const combatant = {
      id: 'combatant', isOwner: true,
      token: { movementHistory: [{ movementId: 'original' }], revertRecordedMovement },
    } as unknown as CombatantSrd35e;
    const original = { combatants: { get: () => combatant } };
    vi.stubGlobal('game', { ...game, combat: { combatants: { get: () => undefined } } });
    const fromUuidSync = vi.fn(() => original);
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync } });
    let click: (() => void) | undefined;
    const button = { addEventListener: (_event: string, callback: () => void) => { click = callback; }, remove: vi.fn() };
    const flags = { combatUuid: 'Combat.original', combatantId: 'combatant', movementIds: ['original'] } as MoveActionCardFlags;
    wireMoveActionCardButton({ getFlag: () => flags } as unknown as ChatMessage, { querySelector: () => button } as unknown as HTMLElement);
    click!();
    await vi.waitFor(() => expect(revertRecordedMovement).toHaveBeenCalledWith('original'));
    expect(fromUuidSync).toHaveBeenCalledWith('Combat.original');
  });

  it('updates the card ledger when the step reservation is reassigned', async () => {
    const flags = {
      spent: ['move'], isSessionCard: true, undone: false, priorPosition: { x: 0, y: 0, elevation: 0 },
    } as MoveActionCardFlags;
    const message = { getFlag: () => flags, update: vi.fn() };
    const combatant = {
      name: 'Attacker',
      getFlag: () => ({ category: 'step', cumulativeCost: 5, spentTiers: [], messageId: 'step-card' }),
    } as unknown as CombatantSrd35e;
    vi.stubGlobal('game', { ...game, messages: { get: () => message } });
    await syncMovementCardSpend(combatant);
    expect(message.update).toHaveBeenCalledWith(expect.objectContaining({
      'flags.srd35e.moveActionCard': expect.objectContaining({ spent: [], priorPosition: flags.priorPosition }),
    }));
  });
});
