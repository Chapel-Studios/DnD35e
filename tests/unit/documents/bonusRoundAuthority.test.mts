import { reserveBonusItemAction, settleBonusItemAction } from '@documents/combat/bonusRoundItems.mjs';
import { reserveBonusMovement, settleBonusMovement } from '@documents/combat/bonusRoundMovement.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { getActionEconomy } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import type { TokenDocumentSrd35e } from '@documents/scene/tokenDocument/TokenDocumentSrd35e.mjs';
import { buildItemActionSpentCard } from '@source/dice/index.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@source/dice/index.mjs', () => ({
  buildActionEconomyWarningCard: vi.fn(),
  buildItemActionSpentCard: vi.fn(),
}));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const flags: Record<string, unknown> = {};
  const actor = { uuid: 'Actor.owner', system: { bab: 0 } };
  const token = { uuid: 'Scene.one.Token.one', testUserPermission: (user: { id: string }) => user.id === 'owner' };
  const item = { uuid: 'Actor.owner.Item.armor', documentName: 'Item', type: 'armor', name: 'Armor', actor, system: { equippedSlotIds: [] as string[] } };
  const combatant = { id: 'one', name: 'Fighter', actor, token } as unknown as CombatantSrd35e;
  const round = { id: 'sequence', status: 'active', currentIndex: 0, currentRound: 0, revision: 1,
    roundIds: ['budget'], participants: [{ combatantId: 'one', grants: ['move'] }] };
  const combat = {
    id: 'combat', started: true, combatants: new Map([['one', combatant]]),
    getFlag: (_scope: string, key: string) => key === 'bonusRounds' ? [round] : foundry.utils.getProperty(flags, key),
    setFlag: async (_scope: string, key: string, value: unknown) => foundry.utils.setProperty(flags, key, structuredClone(value)),
  };
  Object.assign(combatant, { combat });
  const gm = { id: 'gm', isGM: true };
  vi.stubGlobal('game', {
    ...game, user: gm, combat, combats: new Map([['combat', combat]]),
    users: { activeGM: gm, get: (id: string) => id === 'gm' ? gm : { id, isGM: false } },
    i18n: { localize: (key: string) => key, format: (key: string) => key },
  });
  vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuid: async (uuid: string) => uuid === item.uuid ? item : null } });
  vi.stubGlobal('ui', { notifications: { error: vi.fn() } });
  return { actor, item, token, combatant, combat, round, flags };
}

describe('bonus action reservations', () => {
  it('settles an authenticated item change once after verifying both states', async () => {
    const { item, combatant } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['move'], 0);
    const request = {
      actionId: 'item1', combatId: 'combat', combatantId: 'one', roundId: 'sequence', revision: 1, itemUuid: item.uuid,
      change: { kind: 'equip' as const, priorSlotIds: [], slotIds: ['armor'] },
    };
    await expect(reserveBonusItemAction(request, 'intruder')).rejects.toThrow('ActionNotAuthorized');
    await reserveBonusItemAction(request, 'owner');
    await expect(settleBonusItemAction('combat', 'item1', 'intruder')).rejects.toThrow('not authorized');
    await expect(settleBonusItemAction('combat', 'item1', 'owner')).rejects.toThrow('changed before settlement');
    item.system.equippedSlotIds = ['armor'];
    await Promise.all([settleBonusItemAction('combat', 'item1', 'owner'), settleBonusItemAction('combat', 'item1', 'owner')]);
    expect(getActionEconomy(combatant, 'budget').actions.move).toBe(0);
    expect(buildItemActionSpentCard).toHaveBeenCalledOnce();
  });

  it('rejects forged item provenance and stale movement turns', async () => {
    const { item, round } = setup();
    const request = {
      actionId: 'item1', combatId: 'combat', combatantId: 'one', roundId: 'sequence', revision: 1, itemUuid: item.uuid,
      change: { kind: 'equip' as const, priorSlotIds: ['armor'], slotIds: [] },
    };
    await expect(reserveBonusItemAction(request, 'owner')).rejects.toThrow('changed before authorization');
    round.revision++;
    await expect(reserveBonusMovement({
      combatId: 'combat', combatantId: 'one', roundId: 'sequence', revision: 1, movementId: 'move1',
    }, 'owner')).rejects.toThrow('ActionTurnChanged');
  });

  it('settles a reserved movement once and rejects a different initiating user', async () => {
    const { token, combatant } = setup();
    const tokenDocument = token as unknown as TokenDocumentSrd35e;
    await initializeBonusRoundBudget(combatant, 'budget', ['move'], 0);
    await reserveBonusMovement({ combatId: 'combat', combatantId: 'one', roundId: 'sequence', revision: 1, movementId: 'move1' }, 'owner');
    const settle = vi.fn(async () => {});
    await expect(settleBonusMovement(tokenDocument, 'move1', 'intruder', settle)).rejects.toThrow('identity');
    await Promise.all([
      settleBonusMovement(tokenDocument, 'move1', 'owner', settle),
      settleBonusMovement(tokenDocument, 'move1', 'owner', settle),
    ]);
    expect(settle).toHaveBeenCalledOnce();
    expect(settle).toHaveBeenCalledWith(expect.anything(), 'budget');
  });
});
