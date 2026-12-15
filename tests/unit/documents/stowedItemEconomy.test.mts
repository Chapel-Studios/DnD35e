vi.mock('@documents/combat/bonusRoundItems.mjs', () => ({
  requestBonusItemSettlement: vi.fn(),
}));
vi.mock('@documents/combat/combatant/combatantActionEconomy.mjs', () => ({
  spendAction: vi.fn(),
}));
vi.mock('@items/physical/physicalItem/events/itemActionBudget.mjs', () => ({
  getItemActionBudget: vi.fn(),
}));
vi.mock('@source/dice/index.mjs', () => ({
  buildActionEconomyWarningCard: vi.fn(),
  buildItemActionSpentCard: vi.fn(),
}));

import { spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import { containerItemType } from '@items/itemTypes.mjs';
import { CONTAINER_TYPE } from '@items/physical/container/data/constants.mjs';
import { getItemActionBudget } from '@items/physical/physicalItem/events/itemActionBudget.mjs';
import { checkForStowedItemEvent, ITEM_RETRIEVED_EVENT, registerStowActionEconomyListener } from '@items/physical/physicalItem/events/stowed.mjs';
import type { PhysicalItem } from '@items/physical/physicalItem/PhysicalItem.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

function makeItem (containerType: string) {
  const containerUuid = 'Actor.fixture.Item.container';
  const handlers = new Map<string, (event: unknown) => Promise<void> | void>();
  const item = {
    actor: {
      items: [{
        uuid: containerUuid,
        type: containerItemType,
        system: { containerType },
      }],
    },
    events: {
      on: vi.fn((event: string, handler: (event: unknown) => Promise<void> | void) => {
        handlers.set(event, handler);
      }),
    },
    id: 'item',
    name: 'Test item',
    system: { containerUuid },
    uuid: 'Actor.fixture.Item.item',
  } as unknown as PhysicalItem;
  return { handlers, item };
}

describe('quiver quick-draw item action cost', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('does not treat a destroyed container cleanup as an item retrieval', () => {
    const { item } = makeItem(CONTAINER_TYPE.BAG);
    const result = checkForStowedItemEvent({
      parent: item,
      updateData: { system: { containerUuid: null } },
      containerDestroyed: true,
    });

    expect(result.result).toBe(false);
  });

  it('marks retrieval from a quiver as quick-draw and does not spend a retrieval action', async () => {
    const { handlers, item } = makeItem(CONTAINER_TYPE.QUIVER);
    const result = checkForStowedItemEvent({
      parent: item,
      updateData: { system: { containerUuid: null } },
    });

    expect(result.payload?.isQuickDraw).toBe(true);

    registerStowActionEconomyListener(item);
    await handlers.get(ITEM_RETRIEVED_EVENT)?.({
      payload: result.payload!,
      userId: 'gm',
    });
    expect(spendAction).not.toHaveBeenCalled();
  });

  it('retains the move-action cost for retrieval from an ordinary container', async () => {
    const { handlers, item } = makeItem(CONTAINER_TYPE.BAG);
    const result = checkForStowedItemEvent({
      parent: item,
      updateData: { system: { containerUuid: null } },
    });
    expect(result.payload?.isQuickDraw).toBe(false);

    vi.stubGlobal('game', {
      combat: { started: true },
      i18n: { format: vi.fn(() => 'warning') },
      user: { id: 'gm' },
    });
    const combatant = { name: 'Test combatant' } as unknown as CombatantSrd35e;
    vi.mocked(getItemActionBudget).mockReturnValue({ combatant });
    vi.mocked(spendAction).mockResolvedValue(null);

    registerStowActionEconomyListener(item);
    await handlers.get(ITEM_RETRIEVED_EVENT)?.({
      payload: result.payload!,
      userId: 'gm',
    });

    expect(spendAction).toHaveBeenCalledOnce();
  });
});
