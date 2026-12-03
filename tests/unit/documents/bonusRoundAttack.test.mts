import { Creature } from '@actors/creature/index.mjs';
import { AOO_ACTION } from '@constants/actionEconomy.mjs';
import { getDetectedAoOAttack, hasAoOAttack } from '@documents/combat/aoo/attack.mjs';
import type { AoOProvocation } from '@documents/combat/aoo/provocations.mjs';
import { reserveBonusAttack, settleBonusAttack } from '@documents/combat/bonusRoundAttack.mjs';
import type { BonusRound } from '@documents/combat/bonusRounds.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { getActionEconomy, resetActionEconomy } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import { WEAPON_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import { ACTION_CHAIN_ID_SEPARATOR } from '@source/dice/chatCards/attackRollCard/actionChainSteps.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { undoBonusAttackResolution } from '@source/dice/chatCards/resolutionCard/resolutionCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@actors/creature/logic/combatConditionAEs.mjs', () => ({
  applyChargedAE: vi.fn(),
  applyDefensiveFightingAE: vi.fn(),
  applyTotalDefenseAE: vi.fn(),
}));
vi.mock('@source/dice/chatCards/moveActionCard/moveActionCard.mjs', () => ({ syncMovementCardSpend: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const stored: Record<string, unknown> = {};
  const actor = {
    uuid: 'Actor.attacker',
    statuses: new Set<string>(),
    system: {
      bab: 6, aooCount: 1,
      actions: {
        weapon_attack: {
          id: 'attack', itemId: 'weapon', itemUuid: 'Actor.attacker.Item.weapon', type: WEAPON_ACTION_TYPE.MELEE,
          name: 'Attack', img: null, isTopLevel: true, wieldedHand: 'mainHand', isSystem: true, canBeUsedAsAoO: true,
          meleeReach: { baseReach: 1, reachLength: 2, hasReach: false, threatensAdjacent: false },
        },
      },
    },
  };
  Object.setPrototypeOf(actor, Creature.prototype);
  const target = { uuid: 'Actor.target', testUserPermission: (user: { id: string }) => user.id === 'targetOwner' };
  const targetToken = { uuid: 'Scene.one.Token.target', actor: target };
  const token = { uuid: 'Scene.one.Token.one', testUserPermission: (user: { id: string }) => user.id === 'owner' };
  const itemUuid = 'Actor.attacker.Item.weapon';
  const actionChainId = [actor.uuid, itemUuid, 'attack'].join(ACTION_CHAIN_ID_SEPARATOR);
  const weapon = {
    actor,
    system: {
      isCarried: true,
      isEquipped: true,
      actions: [{
        _id: 'attack',
        type: WEAPON_ACTION_TYPE.MELEE,
        isTopLevel: true,
        canBeUsedAsAoO: true,
        requiresEquipped: true,
      }],
    },
  };
  const combatant = {
    id: 'one', actor, token,
    getFlag: (_scope: string, key: string) => foundry.utils.getProperty(stored, key),
    setFlag: async (_scope: string, key: string, value: unknown) => foundry.utils.setProperty(stored, key, structuredClone(value)),
  } as unknown as CombatantDnd35e;
  const round = {
    id: 'sequence', status: 'active', currentRound: 0, currentIndex: 0, revision: 3,
    roundIds: ['budget'], participants: [{ combatantId: 'one' }],
    aoo: undefined as BonusRound['aoo'],
  };
  const combatFlags: Record<string, unknown> = {};
  const combat = {
    id: 'original', started: true, uuid: 'Combat.original', combatants: new Map([['one', combatant]]),
    getFlag: (_scope: string, key: string) => key === 'bonusRounds' ? [round] : foundry.utils.getProperty(combatFlags, key),
    setFlag: async (_scope: string, key: string, value: unknown) => foundry.utils.setProperty(combatFlags, key, structuredClone(value)),
  };
  Object.assign(combatant, { combat });
  foundry.utils.setProperty(combatFlags, 'bonusAttackReceipts.card', {
    status: 'reserved', combatantId: 'one', budgetId: 'budget', sequenceId: 'sequence',
    attackerTokenUuid: token.uuid, attackerActorUuid: actor.uuid, isAoO: false,
    actionChainId, targetTokenUuid: targetToken.uuid, spent: null,
  });
  const flags = {
    aooProvocationId: undefined as string | undefined,
    actionChainId, hand: 'mainHand', attackerTokenUuid: token.uuid, actionEconomySpent: null,
    targets: [{ actorUuid: target.uuid, tokenUuid: targetToken.uuid, resolved: true, hit: false }],
    bonusSettlement: {
      combatUuid: combat.uuid, combatantId: 'one', sequenceId: 'sequence', roundRevision: 3, budgetId: 'budget',
      isFree: false, isAoO: false, twoWeaponFighting: false as boolean | null, charge: false, defensiveFighting: false, status: 'pending',
    },
  };
  const message = {
    id: 'card', author: { id: 'owner' }, getFlag: () => flags,
    update: vi.fn(async (data: Record<string, unknown>) => {
      for (const [path, value] of Object.entries(data)) foundry.utils.setProperty(flags, path.replace('flags.dnd35e.attackCard.', ''), value);
    }),
  };
  const gm = { id: 'gm', isGM: true };
  vi.stubGlobal('game', {
    ...game, user: gm, combats: new Map([['original', combat]]), messages: new Map([['card', message]]),
    users: { activeGM: gm, get: (id: string) => id === 'gm' ? gm : { id, isGM: false } },
  });
  vi.stubGlobal('foundry', { ...foundry, utils: {
    ...foundry.utils,
    fromUuidSync: (uuid: string) => uuid === combat.uuid ? combat
      : uuid === actor.uuid ? actor
        : uuid === target.uuid ? target
          : uuid === targetToken.uuid ? targetToken
            : uuid === itemUuid ? weapon
              : null,
  } });
  vi.stubGlobal('ui', { notifications: { error: vi.fn() } });
  return { actor, target, targetToken, token, itemUuid, actionChainId, weapon, combatant, combat, round, flags, message, combatFlags };
}

async function setupDetectedAoO() {
  const fixture = setup();
  const { actor, token, targetToken, round, flags, combatant, combatFlags, combat } = fixture;
  const scene = { id: 'one', grid: { type: 1, size: 100, distance: 5, units: 'ft' } };
  Object.assign(token, { parent: scene, disposition: -1, actor, x: 0, y: 0, width: 1, height: 1, elevation: 0 });
  Object.assign(targetToken, { parent: scene, disposition: 1, x: 1000, y: 0, width: 1, height: 1, elevation: 0 });
  combat.combatants.set('provoker', { id: 'provoker', token: targetToken } as unknown as CombatantDnd35e);
  round.aoo = { provocationId: 'movement', optedIn: ['one'] };
  const record: AoOProvocation = {
    id: 'movement', kind: 'movement', state: 'pending', provokerCombatantId: 'provoker',
    provokerTokenUuid: targetToken.uuid, bonusBudgetId: null, segments: [],
    opportunities: [{
      combatantId: 'one', tokenUuid: token.uuid, movementId: 'segment', pathIndex: 0, initiativeOrder: 1,
      position: { x: 100, y: 0, elevation: 0, width: 1, height: 1 },
      reactorPosition: { x: 0, y: 0, elevation: 10, width: 1, height: 1 },
    }],
  };
  combatFlags.aooProvocations = [record];
  flags.aooProvocationId = record.id;
  flags.bonusSettlement.isAoO = true;
  flags.bonusSettlement.twoWeaponFighting = null;
  actor.system.aooCount = 2;
  await initializeBonusRoundBudget(combatant, 'budget', [AOO_ACTION], 6);
  await resetActionEconomy(combatant, actor as unknown as Creature);
  vi.stubGlobal('PIXI', {
    Rectangle: class {
      constructor(public x: number, public y: number, public width: number, public height: number) {}
    },
  });
  vi.stubGlobal('foundry', { ...foundry, grid: {
    SquareGrid: class {
      size = 100;
      getOffsetRange(rectangle: { x: number; y: number; width: number; height: number }) {
        return [rectangle.y / 100, rectangle.x / 100,
          (rectangle.y + rectangle.height) / 100, (rectangle.x + rectangle.width) / 100];
      }
    },
  } });
  vi.stubGlobal('CONST', { ...CONST, GRID_TYPES: { SQUARE: 1 }, TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1 } });
  const reservation = {
    messageId: 'card', combatId: 'original', combatantId: 'one', roundId: 'sequence',
    revision: 3, budgetId: 'budget', tokenUuid: token.uuid, isFree: false, isAoO: true,
    actionChainId: flags.actionChainId, targetTokenUuid: targetToken.uuid, aooProvocationId: record.id,
  };
  Reflect.deleteProperty(combatFlags.bonusAttackReceipts as object, 'card');
  return { ...fixture, record, reservation, typedCombat: combat as unknown as CombatDnd35e };
}

describe('GM-authoritative bonus attack settlement', () => {
  it('binds a moved-target attack to its historical opportunity and spends one shared AoO exactly once', async () => {
    const { typedCombat, round, record, reservation, combatant, combatFlags, flags } = await setupDetectedAoO();
    const detected = getDetectedAoOAttack(typedCombat, round as BonusRound, combatant.id, flags.actionChainId);
    expect(detected?.snapshot.opportunity.position.x).toBe(100);
    await expect(reserveBonusAttack({ ...reservation, targetTokenUuid: reservation.tokenUuid }, 'owner'))
      .rejects.toThrow('ActionNotAuthorized');
    await expect(reserveBonusAttack({ ...reservation, aooProvocationId: 'another-action' }, 'owner'))
      .rejects.toThrow('ActionNotAuthorized');
    await reserveBonusAttack(reservation, 'owner');
    await Promise.all([settleBonusAttack('card', 'owner'), settleBonusAttack('card', 'owner')]);
    expect(getActionEconomy(combatant).actions).toMatchObject({ aoo: 1, standard: 1, move: 1 });
    expect(getActionEconomy(combatant).bab.mainHand).toBe(6);
    expect(getActionEconomy(combatant, 'budget').bab.mainHand).toBe(6);
    expect(combatFlags.bonusAttackReceipts).toMatchObject({
      card: { status: 'settled', aoo: { provocationId: record.id, opportunity: { position: { x: 100 } } } },
    });
    expect(hasAoOAttack(typedCombat, combatant.id, 'different-budget', record.id)).toBe(true);
    await expect(reserveBonusAttack({ ...reservation, messageId: 'second' }, 'owner')).rejects.toThrow('ActionNotAuthorized');
  });

  it.each(['cancelled', 'index', 'reach', 'pool', 'count', 'defense', 'position', 'target',
    'provokerRemoved', 'reactorRemoved', 'provokerReplaced', 'reactorReplaced', 'targetActor', 'ownership', 'round', 'revision', 'standingUndo'] as const)(
    'revalidates %s changes after reservation without spending an AoO',
    async change => {
      const { record, actor, target, token, targetToken, round, combat, reservation, combatant, flags, message } = await setupDetectedAoO();
      await reserveBonusAttack(reservation, 'owner');
      if (change === 'cancelled') record.state = 'cancelled';
      if (change === 'index') Reflect.deleteProperty(actor.system.actions, 'weapon_attack');
      if (change === 'reach') actor.system.actions.weapon_attack.meleeReach.hasReach = true;
      if (change === 'pool') await combatant.setFlag('dnd35e', 'actionEconomy.actions.aoo', 0);
      if (change === 'count') actor.system.aooCount = 0;
      if (change === 'defense') actor.statuses.add('totalDefense');
      if (change === 'position') record.opportunities[0].reactorPosition.elevation++;
      if (change === 'target') flags.targets[0].tokenUuid = reservation.tokenUuid;
      if (change === 'provokerRemoved') combat.combatants.delete('provoker');
      if (change === 'reactorRemoved') combat.combatants.delete('one');
      if (change === 'provokerReplaced') targetToken.uuid = 'Scene.one.Token.replacement';
      if (change === 'reactorReplaced') token.uuid = 'Scene.one.Token.replacement';
      if (change === 'targetActor') target.uuid = 'Actor.replacement';
      if (change === 'ownership') token.testUserPermission = () => false;
      if (change === 'round') round.status = 'completed';
      if (change === 'revision') round.revision++;
      if (change === 'standingUndo') {
        record.kind = 'standUp';
        vi.stubGlobal('game', {
          ...game, messages: { get: (id: string) => id === record.id ? { getFlag: () => ({ undone: true }) } : message },
        });
      }
      await expect(settleBonusAttack('card', 'owner')).rejects.toThrow();
      expect(getActionEconomy(combatant).actions.aoo).toBe(change === 'pool' ? 0 : 2);
      expect(flags.bonusSettlement.status).toBe('pending');
    }
  );

  it('checks the selected indexed weapon reach rather than the target destination or another weapon', async () => {
    const { record, actor, reservation } = await setupDetectedAoO();
    actor.system.actions.weapon_attack.meleeReach.hasReach = true;
    await expect(reserveBonusAttack(reservation, 'owner')).rejects.toThrow('ActionNotAuthorized');
    record.opportunities[0].position.x = 200;
    await reserveBonusAttack(reservation, 'owner');
  });

  it('settles competing requests once without spending the normal turn', async () => {
    const { combatant, flags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await Promise.all([settleBonusAttack('card', 'owner'), settleBonusAttack('card', 'owner')]);
    expect(flags.bonusSettlement.status).toBe('settled');
    expect(flags.actionEconomySpent).toMatchObject({
      standardActionSpent: true, hand: 'bothHands', babSpent: 5, bonusRoundId: 'budget', combatantId: 'one',
    });
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(0);
    expect(getActionEconomy(combatant, 'budget').bab.mainHand).toBe(1);
    expect(getActionEconomy(combatant).actions.standard).toBe(1);
  });

  it('reserves at most one eligible AoO in a bonus budget', async () => {
    const { actor, targetToken, token, actionChainId, combat, combatant } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', [AOO_ACTION], 6);
    await resetActionEconomy(combatant, actor as unknown as Creature);
    const reservation = {
      messageId: 'attack2', combatId: 'original', combatantId: 'one', roundId: 'sequence',
      revision: 3, budgetId: 'budget', tokenUuid: token.uuid, isFree: false, isAoO: true,
      actionChainId, targetTokenUuid: targetToken.uuid,
    };

    await reserveBonusAttack(reservation, 'owner');
    await expect(reserveBonusAttack({ ...reservation, messageId: 'attack3' }, 'owner'))
      .rejects.toThrow('ActionNotAuthorized');

    const receipts = combat.getFlag('dnd35e', 'bonusAttackReceipts') as Record<string, { status: string }>;
    expect(receipts.attack2.status).toBe('reserved');
    expect(receipts.attack3).toBeUndefined();
  });

  it('rejects an AoO removed from the actor index even when its source weapon remains eligible', async () => {
    const { actor, targetToken, token, actionChainId, combatant } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', [AOO_ACTION], 6);
    await resetActionEconomy(combatant, actor as unknown as Creature);
    Reflect.deleteProperty(actor.system.actions, 'weapon_attack');
    await expect(reserveBonusAttack({
      messageId: 'attack2', combatId: 'original', combatantId: 'one', roundId: 'sequence',
      revision: 3, budgetId: 'budget', tokenUuid: token.uuid, isFree: false, isAoO: true,
      actionChainId, targetTokenUuid: targetToken.uuid,
    }, 'owner')).rejects.toThrow('ActionNotAuthorized');
    expect(getActionEconomy(combatant).actions.aoo).toBe(1);
  });

  it('settles an AoO from the shared pool without spending bonus actions or BAB', async () => {
    const { actor, targetToken, combatant, flags, combatFlags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', [AOO_ACTION], 6);
    await resetActionEconomy(combatant, actor as unknown as Creature);
    flags.bonusSettlement.isAoO = true;
    flags.bonusSettlement.twoWeaponFighting = null;
    flags.targets[0].tokenUuid = targetToken.uuid;
    foundry.utils.setProperty(combatFlags, 'bonusAttackReceipts.card', {
      status: 'reserved', combatantId: 'one', budgetId: 'budget', sequenceId: 'sequence',
      attackerTokenUuid: 'Scene.one.Token.one', attackerActorUuid: actor.uuid, isAoO: true,
      actionChainId: flags.actionChainId, targetTokenUuid: targetToken.uuid, spent: null,
    });

    await settleBonusAttack('card', 'owner');
    await settleBonusAttack('card', 'owner');

    expect(flags.bonusSettlement.status).toBe('settled');
    expect(getActionEconomy(combatant).actions.aoo).toBe(0);
    expect(getActionEconomy(combatant).actions.standard).toBe(1);
    expect(getActionEconomy(combatant).bab.mainHand).toBe(6);
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(0);
    expect(getActionEconomy(combatant, 'budget').bab.mainHand).toBe(6);
  });

  it('rejects non-owners, forged authors, and stale turn revisions', async () => {
    const { combatant, message, round } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await expect(settleBonusAttack('card', 'intruder')).rejects.toThrow('ActionNotAuthorized');
    message.author.id = 'other';
    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('ActionNotAuthorized');
    message.author.id = 'owner';
    round.revision++;
    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('ActionTurnChanged');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(1);
    expect(message.update).not.toHaveBeenCalled();
  });

  it('does not trust a player-authored free attack without an authorized grant', async () => {
    const { combatant, flags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    flags.bonusSettlement.isFree = true;
    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('ActionNotAuthorized');
    await settleBonusAttack('card', 'gm');
    expect(flags.bonusSettlement.status).toBe('settled');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(1);
  });

  it('rejects a new attack after the bonus attack budget is exhausted', async () => {
    const { combatant, flags, combatFlags, targetToken } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard', 'move'], 6);
    await settleBonusAttack('card', 'owner');
    flags.bonusSettlement.status = 'pending';
    flags.actionEconomySpent = null;
    const makeMessage = (id: string) => ({
      id, author: { id: 'owner' }, getFlag: () => flags,
      update: async (data: Record<string, unknown>) => {
        for (const [path, value] of Object.entries(data)) foundry.utils.setProperty(flags, path.replace('flags.dnd35e.attackCard.', ''), value);
      },
    });
    (game.messages as unknown as Map<string, unknown>).set('second', makeMessage('second'));
    foundry.utils.setProperty(combatFlags, 'bonusAttackReceipts.second', {
      status: 'reserved', combatantId: 'one', budgetId: 'budget', sequenceId: 'sequence',
      attackerTokenUuid: flags.attackerTokenUuid, attackerActorUuid: 'Actor.attacker', isAoO: false,
      actionChainId: flags.actionChainId, targetTokenUuid: targetToken.uuid, spent: null,
    });
    await settleBonusAttack('second', 'owner');
    flags.bonusSettlement.status = 'pending';
    flags.actionEconomySpent = null;
    (game.messages as unknown as Map<string, unknown>).set('third', makeMessage('third'));
    foundry.utils.setProperty(combatFlags, 'bonusAttackReceipts.third', {
      status: 'reserved', combatantId: 'one', budgetId: 'budget', sequenceId: 'sequence',
      attackerTokenUuid: flags.attackerTokenUuid, attackerActorUuid: 'Actor.attacker', isAoO: false,
      actionChainId: flags.actionChainId, targetTokenUuid: targetToken.uuid, spent: null,
    });
    await expect(settleBonusAttack('third', 'owner')).rejects.toThrow('NoActionAvailable');
    expect(getActionEconomy(combatant, 'budget').bab.mainHand).toBe(0);
  });

  it('leaves interrupted settlement locked against double spending', async () => {
    const { combatant, flags, message } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    const update = message.update.getMockImplementation()!;
    message.update.mockImplementation(async data => {
      if (data['flags.dnd35e.attackCard.bonusSettlement.status'] === 'settled') throw new Error('card update failed');
      await update(data);
    });

    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('card update failed');
    expect(flags.bonusSettlement.status).toBe('processing');
    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('AttackRecoveryRequired');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(0);
    expect(ui.notifications.error).toHaveBeenCalled();
  });

  it('rejects a forged settled card and a forged spend on a genuine receipt', async () => {
    const { actor, target, combatant, flags, message } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    flags.bonusSettlement.status = 'settled';
    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('AttackRecoveryRequired');
    flags.bonusSettlement.status = 'pending';
    await settleBonusAttack('card', 'owner');
    const source = message.getFlag() as unknown as AttackCardFlags;
    const forgedSpend = { ...source.actionEconomySpent!, babSpent: 20 };
    source.actionEconomySpent = forgedSpend;
    const data = {
      attackerUuid: actor.uuid, attackerTokenUuid: flags.attackerTokenUuid, targetUuid: target.uuid,
      hit: false, applied: false, appliedAmount: 0, undone: false, attackMessageId: message.id,
      actionEconomySpent: forgedSpend,
    };
    (game.messages as unknown as Map<string, unknown>).set('resolution', { getFlag: () => data });
    await expect(undoBonusAttackResolution('resolution', 'targetOwner')).rejects.toThrow('ActionNotAuthorized');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(0);
  });

  it('refunds the source attack only once across multiple resolution cards', async () => {
    const { actor, target, combatant, flags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await settleBonusAttack('card', 'owner');
    function resolution(id: string) {
      const data: Record<string, unknown> = {
        attackerUuid: actor.uuid, attackerTokenUuid: flags.attackerTokenUuid, targetUuid: target.uuid,
        hit: false, applied: false, appliedAmount: 0, undone: false, acBreakdown: [],
        damageTotal: null, damageModifierList: [], attackMessageId: 'card', actionEconomySpent: flags.actionEconomySpent,
      };
      return {
        id, rolls: [], getFlag: () => data,
        update: vi.fn(async (update: Record<string, unknown>) => {
          Object.assign(data, update['flags.dnd35e.resolutionCard']);
        }),
      };
    }
    const first = resolution('resolution1');
    const second = resolution('resolution2');
    (game.messages as unknown as Map<string, unknown>).set(first.id, first);
    (game.messages as unknown as Map<string, unknown>).set(second.id, second);
    await expect(undoBonusAttackResolution(first.id, 'intruder')).rejects.toThrow('ActionNotAuthorized');
    const outcomes = await Promise.allSettled([
      undoBonusAttackResolution(first.id, 'targetOwner'),
      undoBonusAttackResolution(second.id, 'targetOwner'),
    ]);
    expect(outcomes.map(outcome => outcome.status)).toEqual(['fulfilled', 'rejected']);
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(1);
    expect(getActionEconomy(combatant, 'budget').bab.mainHand).toBe(6);
    expect(flags).toMatchObject({ bonusRefundStatus: 'completed' });
    Object.assign(flags, { bonusRefundStatus: null });
    await expect(undoBonusAttackResolution(second.id, 'targetOwner')).rejects.toThrow('ActionNotAuthorized');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(1);
  });
});
