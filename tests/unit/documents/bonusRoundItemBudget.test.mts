import type { ActorSrd35e } from '@actors/baseActor/index.mjs';
import { syncContainmentAe } from '@documents/activeEffects/containment/logic/containmentAe.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { getActionEconomy, spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import { getItemActionBudget } from '@items/physical/physicalItem/events/itemActionBudget.mjs';
import type { ItemActionSpentCardFlags } from '@source/dice/chatCards/actionSpentCard/actionSpentCard.mjs';
import { undoBonusItemAction, wireItemActionSpentCardButton } from '@source/dice/chatCards/actionSpentCard/actionSpentCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@documents/activeEffects/containment/logic/containmentAe.mjs', () => ({ syncContainmentAe: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

describe('item action bonus budget selection', () => {
  it('selects the current linked-token combatant rather than the first actor match', () => {
    const actor = { id: 'actor', uuid: 'Actor.actor' } as unknown as ActorSrd35e;
    const first = { id: 'first', actor };
    const second = { id: 'second', actor };
    const round = { status: 'active', currentIndex: 1, currentRound: 0, participants: [{ combatantId: 'first' }, { combatantId: 'second' }], roundIds: ['round'] };
    vi.stubGlobal('game', {
      combat: { started: true, uuid: 'Combat.original', getCombatantsByActor: () => [first, second], getFlag: () => [round] },
    });
    expect(getItemActionBudget(actor)).toEqual({ combatant: second, bonusRoundId: 'round', combatUuid: 'Combat.original' });
  });

  it('does not charge a different synthetic actor sharing the same actor id', () => {
    const actor = { id: 'actor', uuid: 'Scene.one.Token.one.Actor.actor' } as unknown as ActorSrd35e;
    const otherActor = { id: 'actor', uuid: 'Scene.one.Token.two.Actor.actor' };
    const combatant = { id: 'other', actor: otherActor };
    const round = { status: 'active', currentIndex: 0, currentRound: 0, participants: [{ combatantId: 'other' }], roundIds: ['round'] };
    const warn = vi.fn();
    vi.stubGlobal('game', {
      combat: { started: true, uuid: 'Combat.original', getCombatantsByActor: () => [combatant], getFlag: () => [round] },
      i18n: { localize: (key: string) => key },
    });
    vi.stubGlobal('ui', { notifications: { warn } });
    expect(getItemActionBudget(actor)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('item action Undo provenance', () => {
  function setup(
    item: { update: () => Promise<void> } | null,
    bonusRoundId?: string,
    revert: ItemActionSpentCardFlags['revert'] = { kind: 'equip', priorSlotIds: [] }
  ) {
    let flags: ItemActionSpentCardFlags = {
      combatantId: 'combatant', combatUuid: 'Combat.original', itemUuid: 'Actor.original.Item.item',
      actionLabel: 'Equip', spent: ['move'], revert, undone: false,
      ...(bonusRoundId ? { bonusRoundId } : {}),
    };
    const stored: Record<string, unknown> = {
      actionEconomy: { actions: { move: 0 }, used: { move: true } },
    };
    const actor = { uuid: 'Actor.original' };
    if (item) Object.assign(item, { actor, system: { containerUuid: null } });
    const combatant = {
      id: 'combatant', name: 'Fighter', isOwner: true,
      actor,
      testUserPermission: (user: { id: string }) => user.id === 'owner',
      getFlag: (_scope: string, key: string) => key.split('.').reduce<unknown>((node, part) =>
        node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined, stored),
      setFlag: async (_scope: string, key: string, value: unknown) => {
        const parts = key.split('.');
        const last = parts.pop()!;
        let node = stored;
        for (const part of parts) {
          node[part] ??= {};
          node = node[part] as Record<string, unknown>;
        }
        node[last] = structuredClone(value);
      },
    } as unknown as CombatantSrd35e;
    const combat = {
      combatants: new Map([[combatant.id, combatant]]),
      getFlag: (scope: string, key: string) => combatant.getFlag(scope, key),
      setFlag: (scope: string, key: string, value: unknown) => combatant.setFlag(scope, key, value),
    };
    Object.assign(combatant, { combat });
    const message = {
      id: 'card',
      author: { isGM: true },
      getFlag: () => flags,
      update: vi.fn(async (data: Record<string, unknown>) => {
        flags = data['flags.srd35e.itemActionSpentCard'] as ItemActionSpentCardFlags;
      }),
    };
    const gm = { id: 'gm', isGM: true };
    vi.stubGlobal('game', {
      ...game, user: gm, users: { activeGM: gm, get: (id: string) => id === 'gm' ? gm : { id, isGM: false } },
      messages: new Map([['card', message]]),
      combat: { combatants: new Map([[combatant.id, { id: combatant.id }]]) },
    });
    vi.stubGlobal('foundry', { ...foundry, utils: {
      ...foundry.utils,
      fromUuidSync: (uuid: string) => uuid === 'Combat.original' ? combat : null,
      fromUuid: async (uuid: string) => uuid === 'Actor.original.Item.item' ? item : null,
    } });
    vi.stubGlobal('ui', { notifications: { error: vi.fn() } });
    let click: (() => void) | undefined;
    const button = { addEventListener: (_event: string, callback: () => void) => { click = callback; }, remove: vi.fn() };
    wireItemActionSpentCardButton(message as unknown as ChatMessage, { querySelector: () => button } as unknown as HTMLElement);
    return { combatant, message, click: () => click!(), getFlags: () => flags };
  }

  it('reverts and refunds the original combatant after switching combat, only once', async () => {
    const item = { update: vi.fn().mockResolvedValue(undefined) };
    const { combatant, click, getFlags } = setup(item);
    click();
    click();
    await vi.waitFor(() => expect(getFlags().undone).toBe(true));
    click();
    expect(item.update).toHaveBeenCalledOnce();
    expect(getActionEconomy(combatant).actions.move).toBe(1);
  });

  it('does not refund or mark the card undone if the original item is missing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { combatant, click, getFlags } = setup(null);
    click();
    await vi.waitFor(() => expect(ui.notifications.error).toHaveBeenCalled());
    expect(getActionEconomy(combatant).actions.move).toBe(0);
    expect(getFlags().undone).toBe(false);
    log.mockRestore();
  });

  it('does not refund or mark the card undone if the equip revert is cancelled', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const item = { update: vi.fn().mockResolvedValue(undefined) };
    const { combatant, click, getFlags } = setup(item, undefined, { kind: 'equip', priorSlotIds: ['mainHand'] });
    click();
    await vi.waitFor(() => expect(ui.notifications.error).toHaveBeenCalled());
    expect(item.update).toHaveBeenCalledOnce();
    expect(getActionEconomy(combatant).actions.move).toBe(0);
    expect(getFlags().undone).toBe(false);
    log.mockRestore();
  });

  it('refunds the original bonus budget without touching the normal turn', async () => {
    const item = { update: vi.fn().mockResolvedValue(undefined) };
    const { combatant, click, getFlags } = setup(item, 'round');
    await initializeBonusRoundBudget(combatant, 'round', ['move'], 3);
    await spendAction(combatant, ['move'], 'round');
    click();
    await vi.waitFor(() => expect(getFlags().undone).toBe(true));
    expect(getActionEconomy(combatant, 'round').actions.move).toBe(1);
    expect(getActionEconomy(combatant).actions.move).toBe(0);
  });

  it('serializes competing player and GM Undo requests and rejects non-owners', async () => {
    let release!: () => void;
    const item = { update: vi.fn(() => new Promise<void>(resolve => { release = resolve; })) };
    const { combatant, getFlags } = setup(item, 'round');
    await initializeBonusRoundBudget(combatant, 'round', ['move'], 3);
    await spendAction(combatant, ['move'], 'round');
    await expect(undoBonusItemAction('card', 'intruder')).rejects.toThrow('cannot undo');
    const first = undoBonusItemAction('card', 'owner');
    const second = undoBonusItemAction('card', 'gm');
    await vi.waitFor(() => expect(item.update).toHaveBeenCalledOnce());
    expect(getFlags().undoPending).toBe(true);
    release();
    await Promise.all([first, second]);
    expect(item.update).toHaveBeenCalledOnce();
    expect(getFlags()).toMatchObject({ undone: true, undoPending: false });
    expect(getActionEconomy(combatant, 'round').actions.move).toBe(1);
  });

  it('rejects player-authored bonus cards without updating or refunding', async () => {
    const item = { update: vi.fn().mockResolvedValue(undefined) };
    const { combatant, message } = setup(item, 'round');
    message.author.isGM = false;
    await initializeBonusRoundBudget(combatant, 'round', ['move'], 3);
    await spendAction(combatant, ['move'], 'round');
    await expect(undoBonusItemAction('card', 'owner')).rejects.toThrow('cannot undo');
    await expect(undoBonusItemAction('card', 'gm')).rejects.toThrow('cannot undo');
    expect(item.update).not.toHaveBeenCalled();
    expect(getActionEconomy(combatant, 'round').actions.move).toBe(0);
  });

  it('does not change an item belonging to a different actor', async () => {
    const item = { update: vi.fn().mockResolvedValue(undefined) };
    const { combatant } = setup(item, 'round');
    Object.assign(item, { actor: { uuid: 'Actor.other' } });
    await initializeBonusRoundBudget(combatant, 'round', ['move'], 3);
    await spendAction(combatant, ['move'], 'round');
    await expect(undoBonusItemAction('card', 'owner')).rejects.toThrow('does not belong');
    expect(item.update).not.toHaveBeenCalled();
    expect(getActionEconomy(combatant, 'round').actions.move).toBe(0);
  });

  it('does not restore an item into another actor\'s container', async () => {
    vi.mocked(syncContainmentAe).mockClear();
    const item = { update: vi.fn().mockResolvedValue(undefined) };
    const { combatant } = setup(item, 'round', { kind: 'stow', priorContainerUuid: 'Actor.other.Item.container' });
    const originalFromUuid = foundry.utils.fromUuid;
    vi.stubGlobal('foundry', { ...foundry, utils: {
      ...foundry.utils,
      fromUuid: async (uuid: string) => uuid === 'Actor.other.Item.container'
        ? { actor: { uuid: 'Actor.other' } }
        : originalFromUuid(uuid),
    } });
    await initializeBonusRoundBudget(combatant, 'round', ['move'], 3);
    await spendAction(combatant, ['move'], 'round');
    await expect(undoBonusItemAction('card', 'owner')).rejects.toThrow('containers owned');
    expect(syncContainmentAe).not.toHaveBeenCalled();
    expect(getActionEconomy(combatant, 'round').actions.move).toBe(0);
  });

  it('retains a recovery lock instead of repeating an interrupted Undo', async () => {
    const item = { update: vi.fn().mockRejectedValue(new Error('item update failed')) };
    const { combatant, getFlags } = setup(item, 'round');
    await initializeBonusRoundBudget(combatant, 'round', ['move'], 3);
    await spendAction(combatant, ['move'], 'round');
    await expect(undoBonusItemAction('card', 'owner')).rejects.toThrow('item update failed');
    expect(getFlags()).toMatchObject({ undone: false, undoPending: true });
    await expect(undoBonusItemAction('card', 'owner')).rejects.toThrow('UndoRecoveryRequired');
    expect(item.update).toHaveBeenCalledOnce();
    expect(getActionEconomy(combatant, 'round').actions.move).toBe(0);
    expect(ui.notifications.error).toHaveBeenCalled();
  });

  it('does not refund or move the item when its previous container is missing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(syncContainmentAe).mockClear();
    const { combatant, click, getFlags } = setup({ update: vi.fn() }, undefined, {
      kind: 'stow', priorContainerUuid: 'Actor.original.Item.missingContainer',
    });
    click();
    await vi.waitFor(() => expect(ui.notifications.error).toHaveBeenCalled());
    expect(getActionEconomy(combatant).actions.move).toBe(0);
    expect(syncContainmentAe).not.toHaveBeenCalled();
    expect(getFlags().undone).toBe(false);
    log.mockRestore();
  });
});
