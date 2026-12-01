import type { ActorDnd35e } from '@actors/baseActor/index.mjs';
import { syncContainmentAe } from '@documents/activeEffects/containment/logic/containmentAe.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { getActionEconomy, spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import { getItemActionBudget } from '@items/physical/physicalItem/events/itemActionBudget.mjs';
import type { ItemActionSpentCardFlags } from '@source/dice/chatCards/actionSpentCard/actionSpentCard.mjs';
import { wireItemActionSpentCardButton } from '@source/dice/chatCards/actionSpentCard/actionSpentCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@documents/activeEffects/containment/logic/containmentAe.mjs', () => ({ syncContainmentAe: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

describe('item action bonus budget selection', () => {
  it('selects the current linked-token combatant rather than the first actor match', () => {
    const actor = { id: 'actor', uuid: 'Actor.actor' } as unknown as ActorDnd35e;
    const first = { id: 'first', actor };
    const second = { id: 'second', actor };
    const round = { status: 'active', currentIndex: 1, currentRound: 0, participants: [{ combatantId: 'first' }, { combatantId: 'second' }], roundIds: ['round'] };
    vi.stubGlobal('game', {
      combat: { started: true, uuid: 'Combat.original', getCombatantsByActor: () => [first, second], getFlag: () => [round] },
    });
    expect(getItemActionBudget(actor)).toEqual({ combatant: second, bonusRoundId: 'round', combatUuid: 'Combat.original' });
  });

  it('does not charge a different synthetic actor sharing the same actor id', () => {
    const actor = { id: 'actor', uuid: 'Scene.one.Token.one.Actor.actor' } as unknown as ActorDnd35e;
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
    const combatant = {
      id: 'combatant', name: 'Fighter', isOwner: true,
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
    } as unknown as CombatantDnd35e;
    const combat = { combatants: new Map([[combatant.id, combatant]]) };
    const message = {
      getFlag: () => flags,
      update: vi.fn(async (data: Record<string, unknown>) => {
        flags = data['flags.dnd35e.itemActionSpentCard'] as ItemActionSpentCardFlags;
      }),
    };
    vi.stubGlobal('game', {
      ...game, user: { isGM: true },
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
