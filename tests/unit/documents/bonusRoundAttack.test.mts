import { Creature } from '@actors/creature/index.mjs';
import { AOO_ACTION } from '@constants/actionEconomy.mjs';
import { getDetectedAoOAttack, hasAoOAttack } from '@documents/combat/aoo/attack.mjs';
import * as provocationDetection from '@documents/combat/aoo/detection.mjs';
import type { AoOProvocation } from '@documents/combat/aoo/provocations.mjs';
import { changeResolutionClaim, resolutionSnapshot } from '@documents/combat/attackResolutionLock.mjs';
import { getBonusAttackReceipt } from '@documents/combat/bonusAttackReceipt.mjs';
import { replayAttack, reserveBonusAttack, settleBonusAttack } from '@documents/combat/bonusRoundAttack.mjs';
import type { BonusRound } from '@documents/combat/bonusRounds.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { getActionEconomy, resetActionEconomy, spendAoO, spendAttackAction, spendHandBab } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { WEAPON_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import { settleProjectileAmmo } from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import { ACTION_CHAIN_ID_SEPARATOR } from '@source/dice/chatCards/attackRollCard/actionChainSteps.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { retargetAoOAttack } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { applyAttackResolutionDamage, undoBonusAttackResolution } from '@source/dice/chatCards/resolutionCard/resolutionCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@actors/creature/logic/combatConditionAEs.mjs', () => ({
  applyChargedAE: vi.fn(),
  applyDefensiveFightingAE: vi.fn(),
  applyTotalDefenseAE: vi.fn(),
}));
vi.mock('@source/dice/chatCards/moveActionCard/moveActionCard.mjs', () => ({ syncMovementCardSpend: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const stored: Record<string, unknown> = {};
  const actor = {
    uuid: 'Actor.attacker',
    statuses: new Set<string>(),
    system: {
      bab: 6, aooCount: 1, settings: { isPartyMember: false },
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
  } as unknown as CombatantSrd35e;
  const turnSnapshot = { round: 1, turn: 0, activeCombatantId: 'one' };
  const round = {
    id: 'sequence', status: 'active', currentRound: 0, currentIndex: 0, revision: 3,
    roundIds: ['budget'], participants: [{ combatantId: 'one' }],
    aoo: undefined as BonusRound['aoo'],
  };
  const combatFlags: Record<string, unknown> = {};
  const combat = {
    id: 'original', started: true, uuid: 'Combat.original', round: 1, turn: 0, turns: [combatant],
    combatants: new Map([['one', combatant]]),
    getFlag: (_scope: string, key: string) => key === 'bonusRounds' ? [round] : foundry.utils.getProperty(combatFlags, key),
    setFlag: async (_scope: string, key: string, value: unknown) => foundry.utils.setProperty(combatFlags, key, structuredClone(value)),
  };
  Object.assign(combatant, { combat });
  foundry.utils.setProperty(combatFlags, 'bonusAttackReceipts.card', {
    status: 'reserved', attemptId: 'card', turnSnapshot, combatantId: 'one', budgetId: 'budget', sequenceId: 'sequence',
    attackerTokenUuid: token.uuid, attackerActorUuid: actor.uuid, isAoO: false,
    actionChainId, targetTokenUuid: targetToken.uuid, spent: null,
  });
  const flags = {
    attackAttemptId: 'card', replayAvailable: false,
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
      for (const [path, value] of Object.entries(data)) foundry.utils.setProperty(flags, path.replace('flags.srd35e.attackCard.', ''), value);
      return message;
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
  vi.stubGlobal('ui', { notifications: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } });
  return { actor, target, targetToken, token, itemUuid, actionChainId, weapon, combatant, combat, round, flags, message, combatFlags };
}

async function setupDetectedAoO() {
  const fixture = setup();
  const { actor, token, targetToken, round, flags, combatant, combatFlags, combat } = fixture;
  const scene = { id: 'one', grid: { type: 1, size: 100, distance: 5, units: 'ft' } };
  Object.assign(token, { parent: scene, disposition: -1, actor, x: 0, y: 0, width: 1, height: 1, elevation: 0 });
  Object.assign(targetToken, { parent: scene, disposition: 1, x: 1000, y: 0, width: 1, height: 1, elevation: 0 });
  combat.combatants.set('provoker', { id: 'provoker', token: targetToken } as unknown as CombatantSrd35e);
  round.aoo = { provocationId: 'movement', optedIn: ['one'] };
  const record: AoOProvocation = {
    id: 'movement', kind: 'movement', round: 1, state: 'pending', provokerCombatantId: 'provoker',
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
    messageId: 'card', attemptId: 'card', combatId: 'original', combatantId: 'one', roundId: 'sequence',
    revision: 3, budgetId: 'budget', tokenUuid: token.uuid, isFree: false, isAoO: true,
    actionChainId: flags.actionChainId, targetTokenUuid: targetToken.uuid, aooProvocationId: record.id,
  };
  Reflect.deleteProperty(combatFlags.bonusAttackReceipts as object, 'card');
  return { ...fixture, record, reservation, typedCombat: combat as unknown as CombatSrd35e };
}

describe('GM-authoritative bonus attack settlement', () => {
  it('serializes competing defense resolutions and preserves an existing resolution', async () => {
    const { flags } = setup();
    Reflect.deleteProperty(flags, 'bonusSettlement');
    flags.targets[0].resolved = false;
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    const outcomes = await Promise.allSettled([
      changeResolutionClaim('card', 'Actor.target', 'claim1', 'targetOwner', false, resolutionSnapshot(flags as unknown as AttackCardFlags)),
      changeResolutionClaim('card', 'Actor.target', 'claim2', 'targetOwner', false, resolutionSnapshot(flags as unknown as AttackCardFlags)),
    ]);
    expect(outcomes.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
    await changeResolutionClaim('card', 'Actor.target', 'claim1', 'targetOwner', true, '');
    const source = flags as unknown as AttackCardFlags;
    source.targets[0].resolved = true;
    source.targets[0].resolutionMessageId = 'previous';
    await expect(changeResolutionClaim('card', 'Actor.target', 'claim3', 'targetOwner', false, resolutionSnapshot(source))).rejects.toThrow('UndoFirst');
    expect(source.targets[0].resolutionMessageId).toBe('previous');
  });

  it('does not release a resolution claim during an interrupted replay', async () => {
    const { flags } = setup();
    Reflect.deleteProperty(flags, 'bonusSettlement');
    flags.targets[0].resolved = false;
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    await changeResolutionClaim('card', 'Actor.target', 'claim', 'targetOwner', false, resolutionSnapshot(flags as unknown as AttackCardFlags));
    Object.assign(flags, { replayStatus: 'processing' });
    await expect(changeResolutionClaim('card', 'Actor.target', 'claim', 'targetOwner', true, '')).rejects.toThrow('recovery');
    await expect(changeResolutionClaim('card', 'Actor.target', 'other', 'targetOwner', false, resolutionSnapshot(flags as unknown as AttackCardFlags))).rejects.toThrow('progress');
    Object.assign(flags, { replayStatus: null });
    await changeResolutionClaim('card', 'Actor.target', 'claim', 'targetOwner', true, '');
  });
  it('serializes an unbudgeted replay requested by the owning player', async () => {
    const { flags } = setup();
    Reflect.deleteProperty(flags, 'bonusSettlement');
    Object.assign(flags, { lastResolutionMessageId: 'resolution-replay', replayAvailable: true });
    vi.stubGlobal('foundry', {
      ...foundry,
      utils: { ...foundry.utils, randomID: () => 'replay-attempt' },
    });
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    const previous = {
      getFlag: () => ({ attackAttemptId: 'card', undone: true }),
    };
    (game.messages as unknown as Map<string, unknown>).set('resolution-replay', previous);

    const outcomes = await Promise.allSettled([
      replayAttack('card', 'targetOwner', 'Actor.target'),
      replayAttack('card', 'targetOwner', 'Actor.target'),
    ]);

    expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(flags.attackAttemptId).not.toBe('card');
    expect(flags.replayAvailable).toBe(false);
  });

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

  it('keeps a refunded AoO reserved for its original provocation', async () => {
    const { reservation, typedCombat, combatant, record } = await setupDetectedAoO();
    await reserveBonusAttack(reservation, 'owner');
    const receipt = getBonusAttackReceipt(typedCombat, 'card')!;
    await typedCombat.setFlag('srd35e', 'bonusAttackReceipts.card', { ...receipt, status: 'refunded' });
    expect(hasAoOAttack(typedCombat, combatant.id, 'different-budget', record.id)).toBe(true);
    await expect(reserveBonusAttack({ ...reservation, messageId: 'second' }, 'owner')).rejects.toThrow();
  });

  it('rejects an AoO target override forged on the attack card', async () => {
    const { reservation, flags, targetToken, combatant } = await setupDetectedAoO();
    await reserveBonusAttack(reservation, 'owner');
    Object.assign(targetToken, { x: 100, y: 0 });
    Object.assign(flags, { aooOverrideTargetTokenUuid: targetToken.uuid });
    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow();
    expect(getActionEconomy(combatant).actions.aoo).toBe(2);
  });

  it('records an authorized GM override in the receipt and rejects a non-GM', async () => {
    const { reservation, flags, targetToken, message, typedCombat } = await setupDetectedAoO();
    await reserveBonusAttack(reservation, 'owner');
    await settleBonusAttack('card', 'owner');
    flags.targets[0].resolved = false;
    Object.assign(targetToken, { x: 100, y: 0 });
    Object.assign(flags, { modifierList: [], expectedDamageModifierList: [], expectedDamageFormula: '1d6', warnings: [], critRange: 20 });
    Object.assign(message, { rolls: [{ getTooltip: async () => '', isCriticalThreat: () => false }] });
    await expect(retargetAoOAttack('card', targetToken.uuid, 'owner')).rejects.toThrow('Only a GM');
    await retargetAoOAttack('card', targetToken.uuid, 'gm');
    expect(getBonusAttackReceipt(typedCombat, 'card')?.aooOverrideTargetTokenUuid).toBe(targetToken.uuid);
  });

  it.each(['active', 'completed'] as const)('replays the reserved AoO after reaction status becomes %s', async reactionStatus => {
    const { actor, target, combatant, flags, reservation, typedCombat, record, round, combat } = await setupDetectedAoO();
    await reserveBonusAttack(reservation, 'owner');
    await settleBonusAttack('card', 'owner');
    const data: Record<string, unknown> = {
      attackerUuid: actor.uuid, targetUuid: target.uuid, hit: false, applied: false, undone: false,
      attackMessageId: 'card', attackAttemptId: 'card', actionEconomySpent: null,
      operationStatus: 'idle', acBreakdown: [], damageModifierList: [], damageTotal: null, resourceSpent: true,
    };
    const message = {
      id: 'resolution', rolls: [], getFlag: () => data,
      update: vi.fn(async (changes: Record<string, unknown>) => Object.assign(data, changes['flags.srd35e.resolutionCard'])),
    };
    (game.messages as unknown as Map<string, unknown>).set(message.id, message);
    const source = flags as unknown as AttackCardFlags;
    source.targets[0].resolutionMessageId = message.id;
    source.lastResolutionMessageId = message.id;
    await undoBonusAttackResolution(message.id, 'targetOwner');
    round.status = reactionStatus;
    expect(getActionEconomy(combatant).actions.aoo).toBe(2);
    expect(hasAoOAttack(typedCombat, combatant.id, 'another', record.id)).toBe(true);
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, randomID: () => 'newAttempt' } });
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    await expect(replayAttack('card', 'intruder', target.uuid)).rejects.toThrow();
    await spendAoO(combatant);
    await spendAoO(combatant);
    await expect(replayAttack('card', 'targetOwner', target.uuid)).rejects.toThrow();
    expect(getActionEconomy(combatant).actions.aoo).toBe(0);
    await resetActionEconomy(combatant, actor as unknown as Creature);
    combat.combatants.delete('one');
    await expect(replayAttack('card', 'targetOwner', target.uuid)).rejects.toThrow();
    combat.combatants.set('one', combatant);
    const replays = await Promise.allSettled([
      replayAttack('card', 'targetOwner', target.uuid),
      replayAttack('card', 'targetOwner', target.uuid),
    ]);
    expect(replays.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(getActionEconomy(combatant).actions.aoo).toBe(1);
    expect(getBonusAttackReceipt(typedCombat, 'card')).toMatchObject({ status: 'settled', attemptId: 'newAttempt' });
    await expect(reserveBonusAttack({ ...reservation, messageId: 'other' }, 'owner')).rejects.toThrow();
  });

  it('does not spend a new turn pool if the turn changes during AoO replay preparation', async () => {
    const { actor, target, combatant, flags, reservation, typedCombat, combat, message } = await setupDetectedAoO();
    await reserveBonusAttack(reservation, 'owner');
    await settleBonusAttack('card', 'owner');
    const data: Record<string, unknown> = {
      attackerUuid: actor.uuid, targetUuid: target.uuid, hit: false, applied: false, undone: false,
      attackMessageId: 'card', attackAttemptId: 'card', actionEconomySpent: null,
      operationStatus: 'idle', acBreakdown: [], damageModifierList: [], damageTotal: null, resourceSpent: true,
    };
    const resolution = {
      id: 'resolution', rolls: [], getFlag: () => data,
      update: vi.fn(async (changes: Record<string, unknown>) => Object.assign(data, changes['flags.srd35e.resolutionCard'])),
    };
    (game.messages as unknown as Map<string, unknown>).set(resolution.id, resolution);
    const source = flags as unknown as AttackCardFlags;
    source.targets[0].resolutionMessageId = resolution.id;
    source.lastResolutionMessageId = resolution.id;
    await undoBonusAttackResolution(resolution.id, 'targetOwner');
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, randomID: () => 'newAttempt' } });
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    const originalUpdate = message.update.getMockImplementation()!;
    message.update.mockImplementation(async changes => {
      await originalUpdate(changes);
      if (changes['flags.srd35e.attackCard.replayStatus'] === 'processing') combat.round = 2;
      return message;
    });
    await expect(replayAttack('card', 'targetOwner', target.uuid)).rejects.toThrow();
    expect(getActionEconomy(combatant).actions.aoo).toBe(2);
    expect(getBonusAttackReceipt(typedCombat, 'card')?.status).toBe('settling');
    await expect(replayAttack('card', 'targetOwner', target.uuid)).rejects.toThrow();
  });

  it.each(['same', 'later'] as const)('replays an ended AoO against a GM-approved target in reach on a %s turn', async turn => {
    const { actor, target, combatant, flags, reservation, typedCombat, round, combat, message: attackMessage } = await setupDetectedAoO();
    await reserveBonusAttack(reservation, 'owner');
    await settleBonusAttack('card', 'owner');
    const data: Record<string, unknown> = {
      attackerUuid: actor.uuid, targetUuid: target.uuid, hit: false, applied: false, undone: false,
      attackMessageId: 'card', attackAttemptId: 'card', actionEconomySpent: null,
      operationStatus: 'idle', acBreakdown: [], damageModifierList: [], damageTotal: null, resourceSpent: true,
    };
    const resolution = {
      id: 'resolution', rolls: [], getFlag: () => data,
      update: vi.fn(async (changes: Record<string, unknown>) => Object.assign(data, changes['flags.srd35e.resolutionCard'])),
    };
    (game.messages as unknown as Map<string, unknown>).set(resolution.id, resolution);
    const source = flags as unknown as AttackCardFlags;
    source.targets[0].resolutionMessageId = resolution.id;
    source.lastResolutionMessageId = resolution.id;
    if (turn === 'later') {
      combat.round = 2;
      await resetActionEconomy(combatant, actor as unknown as Creature);
    }
    await undoBonusAttackResolution(resolution.id, 'targetOwner');
    round.status = 'completed';
    const otherActor = { uuid: 'Actor.other', img: '' };
    const otherToken = { uuid: 'Scene.one.Token.other', actor: otherActor, parent: combatant.token!.parent, x: 100, y: 0, width: 1, height: 1, elevation: 0 };
    const resolve = foundry.utils.fromUuidSync;
    vi.stubGlobal('foundry', { ...foundry, utils: {
      ...foundry.utils, randomID: () => 'newAttempt',
      fromUuidSync: (uuid: string) => uuid === otherToken.uuid ? otherToken : uuid === otherActor.uuid ? otherActor : resolve(uuid),
    } });
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    Object.assign(flags, { modifierList: [], expectedDamageModifierList: [], expectedDamageFormula: '1d6', warnings: [], critRange: 20 });
    Object.assign(attackMessage, { rolls: [{ getTooltip: async () => '', isCriticalThreat: () => false }] });
    await retargetAoOAttack('card', otherToken.uuid, 'gm');
    source.aooOverrideTargetTokenUuid = 'Scene.one.Token.forged';
    await expect(replayAttack('card', 'gm', otherActor.uuid)).rejects.toThrow();
    source.aooOverrideTargetTokenUuid = otherToken.uuid;
    otherToken.x = 1000;
    await expect(replayAttack('card', 'gm', otherActor.uuid)).rejects.toThrow();
    expect(getActionEconomy(combatant).actions.aoo).toBe(2);
    otherToken.x = 100;
    await replayAttack('card', 'gm', otherActor.uuid);
    expect(getActionEconomy(combatant).actions.aoo).toBe(1);
    expect(getBonusAttackReceipt(typedCombat, 'card')).toMatchObject({
      status: 'settled', attemptId: 'newAttempt', aooOverrideTargetTokenUuid: otherToken.uuid,
    });
  });

  it('replays a later-turn AoO by spending the current shared pool without refunding it during Undo', async () => {
    const { actor, target, combatant, flags, reservation, typedCombat, round, combat } = await setupDetectedAoO();
    await reserveBonusAttack(reservation, 'owner');
    await settleBonusAttack('card', 'owner');
    const data: Record<string, unknown> = {
      attackerUuid: actor.uuid, targetUuid: target.uuid, hit: false, applied: false, undone: false,
      attackMessageId: 'card', attackAttemptId: 'card', actionEconomySpent: null,
      operationStatus: 'idle', acBreakdown: [], damageModifierList: [], damageTotal: null, resourceSpent: true,
    };
    const resolution = {
      id: 'resolution', rolls: [], getFlag: () => data,
      update: vi.fn(async (changes: Record<string, unknown>) => Object.assign(data, changes['flags.srd35e.resolutionCard'])),
    };
    (game.messages as unknown as Map<string, unknown>).set(resolution.id, resolution);
    const source = flags as unknown as AttackCardFlags;
    source.targets[0].resolutionMessageId = resolution.id;
    source.lastResolutionMessageId = resolution.id;
    round.status = 'completed';
    combat.round = 2;
    await resetActionEconomy(combatant, actor as unknown as Creature);
    await undoBonusAttackResolution(resolution.id, 'targetOwner');
    expect(getActionEconomy(combatant).actions.aoo).toBe(2);
    expect(data.actionRefunded).toBe(false);
    expect(getBonusAttackReceipt(typedCombat, 'card')?.status).toBe('unrefunded');
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, randomID: () => 'newAttempt' } });
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    const receipt = getBonusAttackReceipt(typedCombat, 'card')!;
    await typedCombat.setFlag('srd35e', 'bonusAttackReceipts.card', { ...receipt, status: 'settled' });
    await expect(replayAttack('card', 'targetOwner', target.uuid)).rejects.toThrow();
    await typedCombat.setFlag('srd35e', 'bonusAttackReceipts.card', receipt);
    await spendAoO(combatant);
    await spendAoO(combatant);
    await expect(replayAttack('card', 'targetOwner', target.uuid)).rejects.toThrow();
    expect(getActionEconomy(combatant).actions.aoo).toBe(0);
    await resetActionEconomy(combatant, actor as unknown as Creature);
    await replayAttack('card', 'targetOwner', target.uuid);
    expect(getActionEconomy(combatant).actions.aoo).toBe(1);
    expect(getBonusAttackReceipt(typedCombat, 'card')).toMatchObject({
      status: 'settled', attemptId: 'newAttempt', turnSnapshot: { round: 2, turn: 0 },
    });
    data.attackAttemptId = 'newAttempt';
    data.undone = false;
    data.operationStatus = 'idle';
    source.targets[0].resolutionMessageId = resolution.id;
    source.lastResolutionMessageId = resolution.id;
    await undoBonusAttackResolution(resolution.id, 'targetOwner');
    expect(getActionEconomy(combatant).actions.aoo).toBe(2);
  });

  it('permits the selected target owner to replay when self-defense is enabled', async () => {
    const { flags } = setup();
    Reflect.deleteProperty(flags, 'bonusSettlement');
    Object.assign(flags, { lastResolutionMessageId: 'resolution-replay', replayAvailable: true });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, randomID: () => 'attempt2' } });
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    (game.messages as unknown as Map<string, unknown>).set('resolution-replay', {
      getFlag: () => ({ attackAttemptId: 'card', undone: true }),
    });
    await expect(replayAttack('card', 'targetOwner', 'Actor.target')).resolves.toBeUndefined();
    expect(flags.attackAttemptId).toBe('attempt2');
  });

  it('rejects replay for a non-owner, a disabled self-defense setting, or a target not on the card', async () => {
    const { flags } = setup();
    Reflect.deleteProperty(flags, 'bonusSettlement');
    Object.assign(flags, { lastResolutionMessageId: 'resolution-replay', replayAvailable: true });
    (game.messages as unknown as Map<string, unknown>).set('resolution-replay', {
      getFlag: () => ({ attackAttemptId: 'card', undone: true }),
    });
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    await expect(replayAttack('card', 'intruder', 'Actor.target')).rejects.toThrow('ActionNotAuthorized');
    await expect(replayAttack('card', 'targetOwner', 'Actor.other')).rejects.toThrow('ActionNotAuthorized');
    vi.stubGlobal('game', { ...game, settings: { get: () => false } });
    await expect(replayAttack('card', 'targetOwner', 'Actor.target')).rejects.toThrow('ActionNotAuthorized');
    expect(flags.replayAvailable).toBe(true);
  });

  it('lets the target owner replay a refunded bonus attack and spends its budget again', async () => {
    const { actor, target, combatant, flags, combat } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await settleBonusAttack('card', 'owner');
    const data: Record<string, unknown> = {
      attackerUuid: actor.uuid, targetUuid: target.uuid, hit: false, applied: false, undone: false,
      attackMessageId: 'card', attackAttemptId: 'card', actionEconomySpent: flags.actionEconomySpent,
      operationStatus: 'idle', acBreakdown: [], damageModifierList: [], damageTotal: null, resourceSpent: true,
    };
    const message = {
      id: 'resolution', rolls: [], getFlag: () => data,
      update: vi.fn(async (changes: Record<string, unknown>) => Object.assign(data, changes['flags.srd35e.resolutionCard'])),
    };
    (game.messages as unknown as Map<string, unknown>).set(message.id, message);
    const source = flags as unknown as AttackCardFlags;
    source.targets[0].resolutionMessageId = message.id;
    source.lastResolutionMessageId = message.id;
    await undoBonusAttackResolution(message.id, 'targetOwner');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(1);
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, randomID: () => 'newAttempt' } });
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    await replayAttack('card', 'targetOwner', target.uuid);
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(0);
    expect(getBonusAttackReceipt(combat as unknown as CombatSrd35e, 'card')).toMatchObject({
      status: 'settled', attemptId: 'newAttempt',
    });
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
      if (change === 'pool') await combatant.setFlag('srd35e', 'actionEconomy.actions.aoo', 0);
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

    const receipts = combat.getFlag('srd35e', 'bonusAttackReceipts') as Record<string, { status: string }>;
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
      status: 'reserved', attemptId: 'card', turnSnapshot: { round: 1, turn: 0, activeCombatantId: 'one' },
      combatantId: 'one', budgetId: 'budget', sequenceId: 'sequence',
      attackerTokenUuid: 'Scene.one.Token.one', attackerActorUuid: actor.uuid, isAoO: true,
      actionChainId: flags.actionChainId, targetTokenUuid: targetToken.uuid, targetActorUuid: targetToken.actor.uuid, spent: null,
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
        for (const [path, value] of Object.entries(data)) foundry.utils.setProperty(flags, path.replace('flags.srd35e.attackCard.', ''), value);
      },
    });
    (game.messages as unknown as Map<string, unknown>).set('second', makeMessage('second'));
    foundry.utils.setProperty(combatFlags, 'bonusAttackReceipts.second', {
      status: 'reserved', attemptId: 'card', turnSnapshot: { round: 1, turn: 0, activeCombatantId: 'one' },
      combatantId: 'one', budgetId: 'budget', sequenceId: 'sequence',
      attackerTokenUuid: flags.attackerTokenUuid, attackerActorUuid: 'Actor.attacker', isAoO: false,
      actionChainId: flags.actionChainId, targetTokenUuid: targetToken.uuid, spent: null,
    });
    await settleBonusAttack('second', 'owner');
    flags.bonusSettlement.status = 'pending';
    flags.actionEconomySpent = null;
    (game.messages as unknown as Map<string, unknown>).set('third', makeMessage('third'));
    foundry.utils.setProperty(combatFlags, 'bonusAttackReceipts.third', {
      status: 'reserved', attemptId: 'card', turnSnapshot: { round: 1, turn: 0, activeCombatantId: 'one' },
      combatantId: 'one', budgetId: 'budget', sequenceId: 'sequence',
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
      if (data['flags.srd35e.attackCard.bonusSettlement.status'] === 'settled') throw new Error('card update failed');
      await update(data);
      return message;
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
    await expect(undoBonusAttackResolution('resolution', 'targetOwner')).rejects.toThrow('stale');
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
        damageTotal: null, damageModifierList: [], attackMessageId: 'card', attackAttemptId: flags.attackAttemptId,
        resourceSpent: true, damageChanges: null, operationStatus: 'idle', actionRefunded: false,
        actionEconomySpent: flags.actionEconomySpent,
      };
      return {
        id, rolls: [], getFlag: () => data,
        update: vi.fn(async (update: Record<string, unknown>) => {
          Object.assign(data, update['flags.srd35e.resolutionCard']);
        }),
      };
    }
    const first = resolution('resolution1');
    const second = resolution('resolution2');
    const sourceFlags = flags as unknown as AttackCardFlags;
    sourceFlags.lastResolutionMessageId = first.id;
    sourceFlags.targets[0].resolutionMessageId = first.id;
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
    await expect(undoBonusAttackResolution(second.id, 'targetOwner')).rejects.toThrow('stale');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(1);
  });

  it('refuses multi-target correction before changing damage or refunding a shared spend', async () => {
    const { actor, target, combatant, flags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await settleBonusAttack('card', 'owner');
    const data = {
      attackerUuid: actor.uuid, targetUuid: target.uuid, hit: false, applied: false, undone: false,
      attackMessageId: 'card', attackAttemptId: 'card', actionEconomySpent: flags.actionEconomySpent,
      operationStatus: 'idle',
    };
    const source = flags as unknown as AttackCardFlags;
    source.targets[0].resolutionMessageId = 'first';
    source.targets.push({ actorUuid: 'Actor.other', tokenUuid: null, targetImage: '', resolved: true, hit: true, resolutionMessageId: 'second' });
    (game.messages as unknown as Map<string, unknown>).set('first', { getFlag: () => data });
    await expect(undoBonusAttackResolution('first', 'targetOwner')).rejects.toThrow('MultiTargetManual');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(0);
    expect(flags.replayAvailable).toBe(false);
  });

  it.each(['apply', 'undo'] as const)('keeps the card retryable without refund when the %s HP update is rejected', async operation => {
    const { actor, target, combatant, flags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await settleBonusAttack('card', 'owner');
    Object.assign(target, {
      system: { hp: { current: 5, max: 20, temp: 0, nonlethal: 0 } },
      updateHP: vi.fn().mockResolvedValue(false),
      update: vi.fn().mockResolvedValue(null),
      events: { emit: vi.fn() },
    });

    const data: Record<string, unknown> = {
      attackerUuid: actor.uuid, targetUuid: target.uuid, hit: true, applied: operation === 'undo', undone: false,
      attackMessageId: 'card', attackAttemptId: 'card', actionEconomySpent: flags.actionEconomySpent,
      operationStatus: 'idle', damageChanges: { current: -5, temp: 0, nonlethal: 0 },
      appliedAmount: 5, damageType: [], nonLethal: false, acBreakdown: [], damageTotal: 5, damageModifierList: [],
    };
    const message = {
      id: 'resolution', rolls: [], getFlag: () => data,
      update: vi.fn(async (changes: Record<string, unknown>) => Object.assign(data, changes['flags.srd35e.resolutionCard'])),
    };
    (game.messages as unknown as Map<string, unknown>).set(message.id, message);
    (flags as unknown as AttackCardFlags).targets[0].resolutionMessageId = message.id;
    await expect(operation === 'apply'
      ? applyAttackResolutionDamage(message.id, 'targetOwner')
      : undoBonusAttackResolution(message.id, 'targetOwner')).rejects.toThrow();
    expect(data).toMatchObject({ operationStatus: 'idle', undone: false, applied: operation === 'undo' });
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(0);
    expect(getBonusAttackReceipt(combatant.combat!, 'card')?.status).toBe('settled');
  });

  it.each(['apply', 'undo'] as const)('locks %s for manual recovery when an HP update may already have mutated', async operation => {
    const { actor, target, combatant, flags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await settleBonusAttack('card', 'owner');
    const hp = { current: 5, max: 20, temp: 0, nonlethal: 0 };
    const failAfterMutation = vi.fn(async () => { hp.current = operation === 'apply' ? 0 : 10; throw new Error('uncertain'); });
    Object.assign(target, { system: { hp }, updateHP: failAfterMutation, update: failAfterMutation, events: { emit: vi.fn() } });
    const data: Record<string, unknown> = {
      attackerUuid: actor.uuid, targetUuid: target.uuid, hit: true, applied: operation === 'undo', undone: false,
      attackMessageId: 'card', attackAttemptId: 'card', actionEconomySpent: flags.actionEconomySpent,
      operationStatus: 'idle', damageChanges: { current: -5, temp: 0, nonlethal: 0 },
      appliedAmount: 5, damageType: [], nonLethal: false, acBreakdown: [], damageTotal: 5, damageModifierList: [],
    };
    const message = {
      id: 'resolution', rolls: [], getFlag: () => data,
      update: vi.fn(async (changes: Record<string, unknown>) => Object.assign(data, changes['flags.srd35e.resolutionCard'])),
    };
    (game.messages as unknown as Map<string, unknown>).set(message.id, message);
    (flags as unknown as AttackCardFlags).targets[0].resolutionMessageId = message.id;
    const run = () => operation === 'apply'
      ? applyAttackResolutionDamage(message.id, 'targetOwner')
      : undoBonusAttackResolution(message.id, 'targetOwner');
    await expect(run()).rejects.toThrow('uncertain');
    expect(data).toMatchObject({
      operationStatus: operation === 'apply' ? 'applying' : 'undoing',
      recoveryHpBefore: { current: 5, temp: 0, nonlethal: 0 }, undone: false,
    });
    await expect(run()).rejects.toThrow();
    expect(failAfterMutation).toHaveBeenCalledTimes(1);
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(0);
  });

  it('undoes measured HP changes and refunds a bonus attack within the original combat turn', async () => {
    const { actor, target, combatant, flags, combatFlags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await settleBonusAttack('card', 'owner');
    const hpTarget = target as typeof target & { system: { hp: { current: number; max: number; temp: number; nonlethal: number } } };
    Object.assign(hpTarget, {
      system: { hp: { current: 1, max: 20, temp: 2, nonlethal: 0 } },
      update: vi.fn(async (changes: Record<string, number>) => {
        for (const [path, value] of Object.entries(changes)) foundry.utils.setProperty(target, path, value);
        return target;
      }),
      events: { emit: vi.fn() },
    });
    const data: Record<string, unknown> = {
      attackerUuid: actor.uuid, attackerTokenUuid: flags.attackerTokenUuid, targetUuid: target.uuid,
      hit: true, applied: true, appliedAmount: 7, undone: false, acBreakdown: [],
      damageTotal: 7, damageModifierList: [], attackMessageId: 'card', attackAttemptId: 'card',
      resourceSpent: true, damageChanges: { current: -5, temp: -2, nonlethal: 0 },
      operationStatus: 'idle', actionRefunded: false, actionEconomySpent: flags.actionEconomySpent,
      damageType: [], nonLethal: false,
    };
    const resolution = {
      id: 'resolution', rolls: [], getFlag: () => data,
      update: vi.fn(async (update: Record<string, unknown>) => {
        Object.assign(data, update['flags.srd35e.resolutionCard']);
      }),
    };
    (game.messages as unknown as Map<string, unknown>).set(resolution.id, resolution);
    const sourceFlags = flags as unknown as AttackCardFlags;
    sourceFlags.targets[0].resolutionMessageId = resolution.id;
    sourceFlags.lastResolutionMessageId = resolution.id;
    await undoBonusAttackResolution(resolution.id, 'targetOwner');
    expect(hpTarget.system.hp).toEqual({ current: 6, max: 20, temp: 4, nonlethal: 0 });
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(1);
    expect(getActionEconomy(combatant, 'budget').bab.mainHand).toBe(6);
    expect(data).toMatchObject({ undone: true, actionRefunded: true });
    expect(combatFlags.bonusAttackReceipts).toMatchObject({ card: { status: 'refunded' } });
  });

  it.each([
    { mode: 'bonus', author: 'lost ownership', disabled: false },
    { mode: 'normal', author: 'lost ownership', disabled: false },
    { mode: 'unbudgeted', author: 'lost ownership', disabled: false },
    { mode: 'bonus', author: 'missing', disabled: false },
    { mode: 'normal', author: 'missing', disabled: false },
    { mode: 'unbudgeted', author: 'missing', disabled: false },
    { mode: 'unbudgeted', author: 'lost ownership', disabled: true },
  ])('replays $mode ammunition with author $author and tracking disabled=$disabled', async ({ mode, author, disabled }) => {
    const { actor, target, combatant, flags, weapon, combat, message } = setup();
    const receipts: Record<string, string> = {};
    const ammo = {
      uuid: 'Actor.attacker.Item.arrows', type: 'ammo', _source: { system: { quantity: 2 } },
      getFlag: (_scope: string, key: string) => receipts[key],
      update: vi.fn(async (changes: Record<string, unknown>) => {
        ammo._source.system.quantity = changes['system.quantity'] as number;
        const key = Object.keys(changes).find(path => path.startsWith('flags.srd35e.ammoExpenditures.'))!;
        receipts[key.slice('flags.srd35e.'.length)] = changes[key] as string;
        option.quantity = ammo._source.system.quantity;
        return ammo;
      }),
    };
    const option = { itemUuid: ammo.uuid, ammoType: 'Arrow', quantity: 2 };
    Object.assign(actor, { items: [ammo], testUserPermission: () => true });
    Object.assign(actor.system, { attacks: { ammoOptions: [option] } });
    Object.assign(weapon.system.actions[0], {
      type: WEAPON_ACTION_TYPE.PROJECTILE, isAmmoRequired: true, allowedAmmoBaseTypes: new Set(['Arrow']),
    });
    const sourceFlags = flags as unknown as AttackCardFlags;
    sourceFlags.selectedAmmo = { itemUuid: ammo.uuid, name: 'Arrows' };
    sourceFlags.ammoSpend = { status: 'pending', itemUuid: ammo.uuid };
    sourceFlags.warnings = [];
    sourceFlags.provokesRanged = true;
    if (mode === 'bonus') {
      await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
      await settleBonusAttack('card', 'owner');
    } else if (mode === 'normal') {
      Reflect.deleteProperty(flags, 'bonusSettlement');
      await resetActionEconomy(combatant, actor as unknown as Creature);
      const spent = await spendAttackAction(combatant);
      if (!spent) throw new Error('Test attack action was not spent.');
      await spendHandBab(combatant, 'mainHand', 5);
      sourceFlags.actionEconomySpent = {
        ...spent, hand: 'mainHand', babSpent: 5, combatUuid: combat.uuid, combatantId: combatant.id,
        turnSnapshot: { round: 1, turn: 0, activeCombatantId: combatant.id },
      };
    } else {
      Reflect.deleteProperty(flags, 'bonusSettlement');
    }
    await settleProjectileAmmo('card', 'owner');
    expect(ammo._source.system.quantity).toBe(1);

    const data: Record<string, unknown> = {
      attackerUuid: actor.uuid, attackerTokenUuid: flags.attackerTokenUuid, targetUuid: target.uuid,
      hit: false, applied: false, appliedAmount: 0, undone: false, acBreakdown: [],
      damageTotal: null, damageModifierList: [], attackMessageId: 'card', attackAttemptId: 'card',
      resourceSpent: true, damageChanges: null, operationStatus: 'idle', actionRefunded: false,
      actionEconomySpent: flags.actionEconomySpent, damageType: [], nonLethal: false,
    };
    const resolution = {
      id: 'resolution', rolls: [], getFlag: () => data,
      update: vi.fn(async (update: Record<string, unknown>) => Object.assign(data, update['flags.srd35e.resolutionCard'])),
    };
    (game.messages as unknown as Map<string, unknown>).set(resolution.id, resolution);
    sourceFlags.targets[0].resolutionMessageId = resolution.id;
    sourceFlags.lastResolutionMessageId = resolution.id;

    await undoBonusAttackResolution(resolution.id, 'targetOwner');
    expect(ammo._source.system.quantity).toBe(2);
    if (author === 'missing') Object.assign(message, { author: null });
    else Object.assign(actor, { testUserPermission: (user: { isGM: boolean }) => user.isGM });
    vi.stubGlobal('game', { ...game, combat, settings: { get: (_scope: string, key: string) => key === 'disableAmmoTracking' && disabled } });
    const signal = vi.spyOn(provocationDetection, 'consumeRangedProvocation').mockResolvedValue();
    await replayAttack('card', 'gm', target.uuid);
    expect(ammo._source.system.quantity).toBe(disabled ? 2 : 1);
    expect(sourceFlags.ammoSpend?.status).toBe(disabled ? 'waived' : 'spent');
    expect(sourceFlags.replayStatus).toBeNull();
    expect(sourceFlags.attackAttemptId).not.toBe('card');
    expect(signal).toHaveBeenCalledWith('card', 'gm', sourceFlags.attackAttemptId);
  });
  it('undoes damage after the normal turn changes without increasing its new action pool', async () => {
    const { actor, target, combatant, flags, combat, combatFlags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await settleBonusAttack('card', 'owner');
    const hpTarget = target as typeof target & { system: { hp: { current: number; max: number; temp: number; nonlethal: number } } };
    Object.assign(hpTarget, {
      system: { hp: { current: 2, max: 20, temp: 0, nonlethal: 0 } },
      update: vi.fn(async (changes: Record<string, number>) => {
        for (const [path, value] of Object.entries(changes)) foundry.utils.setProperty(target, path, value);
        return target;
      }),
      events: { emit: vi.fn() },
    });
    const data: Record<string, unknown> = {
      attackerUuid: actor.uuid, attackerTokenUuid: flags.attackerTokenUuid, targetUuid: target.uuid,
      hit: true, applied: true, appliedAmount: 5, undone: false, acBreakdown: [],
      damageTotal: 5, damageModifierList: [], attackMessageId: 'card', attackAttemptId: 'card',
      resourceSpent: true, damageChanges: { current: -5, temp: 0, nonlethal: 0 },
      operationStatus: 'idle', actionRefunded: false, actionEconomySpent: flags.actionEconomySpent,
      damageType: [], nonLethal: false,
    };
    const resolution = {
      id: 'resolution-old-turn', rolls: [], getFlag: () => data,
      update: vi.fn(async (update: Record<string, unknown>) => {
        Object.assign(data, update['flags.srd35e.resolutionCard']);
      }),
    };
    (game.messages as unknown as Map<string, unknown>).set(resolution.id, resolution);
    const sourceFlags = flags as unknown as AttackCardFlags;
    sourceFlags.targets[0].resolutionMessageId = resolution.id;
    sourceFlags.lastResolutionMessageId = resolution.id;
    combat.turns.push({ id: 'other' } as unknown as CombatantSrd35e);
    combat.turn = 1;
    const before = getActionEconomy(combatant, 'budget');

    await undoBonusAttackResolution(resolution.id, 'targetOwner');

    expect(hpTarget.system.hp.current).toBe(7);
    expect(getActionEconomy(combatant, 'budget')).toEqual(before);
    expect(data).toMatchObject({ undone: true, actionRefunded: false });
    expect(combatFlags.bonusAttackReceipts).toMatchObject({ card: { status: 'settled' } });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, randomID: () => 'newAttempt' } });
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    await expect(replayAttack('card', 'targetOwner', target.uuid)).rejects.toThrow('ActionTurnChanged');
    expect(getActionEconomy(combatant, 'budget')).toEqual(before);
    expect(combatFlags.bonusAttackReceipts).toMatchObject({ card: { status: 'settled' } });
  });

  it('refunds an AoO from the shared pool, not the isolated bonus-round budget', async () => {
    const { actor, target, combatant, flags, typedCombat, reservation } = await setupDetectedAoO();
    await reserveBonusAttack(reservation, 'owner');
    await settleBonusAttack('card', 'owner');
    const hpTarget = target as typeof target & { system: { hp: { current: number; max: number; temp: number; nonlethal: number } } };
    Object.assign(hpTarget, {
      system: { hp: { current: 3, max: 20, temp: 0, nonlethal: 0 } },
      update: vi.fn(async (changes: Record<string, number>) => {
        for (const [path, value] of Object.entries(changes)) foundry.utils.setProperty(target, path, value);
        return target;
      }),
      events: { emit: vi.fn() },
    });
    const data: Record<string, unknown> = {
      attackerUuid: actor.uuid, attackerTokenUuid: flags.attackerTokenUuid, targetUuid: target.uuid,
      hit: true, applied: true, appliedAmount: 2, undone: false, acBreakdown: [],
      damageTotal: 2, damageModifierList: [], attackMessageId: 'card', attackAttemptId: 'card',
      resourceSpent: true, damageChanges: { current: -2, temp: 0, nonlethal: 0 },
      operationStatus: 'idle', actionRefunded: false, actionEconomySpent: null,
      damageType: [], nonLethal: false,
    };
    const resolution = {
      id: 'resolution-aoo', rolls: [], getFlag: () => data,
      update: vi.fn(async (update: Record<string, unknown>) => {
        Object.assign(data, update['flags.srd35e.resolutionCard']);
      }),
    };
    (game.messages as unknown as Map<string, unknown>).set(resolution.id, resolution);
    const sourceFlags = flags as unknown as AttackCardFlags;
    sourceFlags.targets[0].resolutionMessageId = resolution.id;
    sourceFlags.lastResolutionMessageId = resolution.id;
    const bonusBudget = getActionEconomy(combatant, 'budget');

    await undoBonusAttackResolution(resolution.id, 'targetOwner');

    expect(data).toMatchObject({ actionRefunded: true });
    expect(getActionEconomy(combatant).actions.aoo).toBe(2);
    expect(getActionEconomy(combatant, 'budget')).toEqual(bonusBudget);
    expect(getBonusAttackReceipt(typedCombat, 'card')?.status).toBe('refunded');
  });
});
