import { Creature } from '@actors/creature/Creature.mjs';
import type { TokenMovementOperation } from '@client/documents/_types.mjs';
import { TOTAL_DEFENSE_CONDITION_ID } from '@constants/conditions.mjs';
import type { TokenDocumentDnd35e } from '@documents/scene/tokenDocument/TokenDocumentDnd35e.mjs';
import {
  CHARGE_MOVEMENT_ACTION,
  DOUBLE_MOVE_MOVEMENT_ACTION,
  FIVE_FOOT_STEP_MOVEMENT_ACTION,
  WALK_MOVEMENT_ACTION,
  WITHDRAW_MOVEMENT_ACTION,
} from '@documents/token/logic/movementActionGating.mjs';
import { areOpposed, getActorMeleeReaches } from '@documents/token/logic/threatHighlights.mjs';
import { registerGmRequest, requestGm } from '@helpers/gmRequests.mjs';
import { WEAPON_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import { useSettingsStore } from '@settings/index.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { parseActionChainId } from '@source/dice/chatCards/attackRollCard/actionChainSteps.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import type { ProneToggleCardFlags } from '@source/dice/chatCards/proneToggleCard/proneToggleCard.mjs';

import { getActiveBonusBudgetId, runBonusRoundTask } from '../bonusRoundStore.mjs';
import { canUseAoO } from '../combatant/combatantActionEconomy.mjs';
import type { CombatDnd35e } from '../CombatDnd35e.mjs';
import {
  type AoOProvocation,
  type AoOReactor,
  appendMovementProvocation,
  getMovementOpportunities,
  getStationaryOpportunities,
  type HistoricalTokenPosition,
  type ProvocationPosition,
  reconcileMovementProvocations,
} from './provocations.mjs';

const AOO_PROVOCATIONS_FLAG = 'aooProvocations';
const RANGED_PROVOCATION_REQUEST = 'rangedProvocation';
const FULL_ROUND_MOVES = new Set([CHARGE_MOVEMENT_ACTION, WITHDRAW_MOVEMENT_ACTION, DOUBLE_MOVE_MOVEMENT_ACTION]);

function getAoOProvocations(combat: CombatDnd35e): readonly AoOProvocation[] {
  const stored = combat.getFlag(SYSTEM_ID, AOO_PROVOCATIONS_FLAG);
  if (stored === undefined) return [];
  if (!Array.isArray(stored)) throw new Error('Invalid AoO provocation state.');
  return stored as AoOProvocation[];
}

function getSquareGrid(token: TokenDocumentDnd35e) {
  const scene = token.parent;
  if (!scene || scene.grid.type !== CONST.GRID_TYPES.SQUARE) return null;
  return new foundry.grid.SquareGrid({ size: scene.grid.size, distance: scene.grid.distance, units: scene.grid.units });
}

function getPosition(token: TokenDocumentDnd35e, position: HistoricalTokenPosition = token): ProvocationPosition {
  const grid = getSquareGrid(token);
  if (!grid) throw new Error('Automated AoOs require a square grid.');
  return {
    position: { x: position.x, y: position.y, elevation: position.elevation, width: position.width, height: position.height },
    footprint: grid.getOffsetRange(new PIXI.Rectangle(
      position.x, position.y, position.width * grid.size, position.height * grid.size
    )),
  };
}

function getReactors(combat: CombatDnd35e, provoker: TokenDocumentDnd35e): AoOReactor[] {
  const reactors: AoOReactor[] = [];
  combat.turns.forEach((combatant, initiativeOrder) => {
    const token = combatant.token;
    const actor = combatant.actor;
    if (!token || token.uuid === provoker.uuid || token.parent?.id !== provoker.parent?.id
      || !(actor instanceof Creature) || !areOpposed(provoker.disposition, token.disposition)
      || actor.system.aooCount <= 0 || actor.statuses.has(TOTAL_DEFENSE_CONDITION_ID) || !canUseAoO(combatant)) return;
    const reaches = getActorMeleeReaches(actor, true);
    if (!reaches.length) return;
    reactors.push({ ...getPosition(token), combatantId: combatant.id, tokenUuid: token.uuid, initiativeOrder, reaches });
  });
  return reactors;
}

function getMovementPath(token: TokenDocumentDnd35e, movement: DeepReadonly<TokenMovementOperation>): ProvocationPosition[] {
  const grid = getSquareGrid(token);
  if (!grid) return [];
  const points: HistoricalTokenPosition[] = [
    { ...movement.origin, width: token.width, height: token.height },
    ...movement.passed.waypoints,
  ];
  const path = [getPosition(token, points[0])];
  for (let index = 1; index < points.length; index++) {
    const origin = points[index - 1];
    const destination = points[index];
    const offsets = grid.getDirectPath([origin, destination]);
    for (let step = 1; step < offsets.length - 1; step++) {
      const { x, y } = grid.getTopLeftPoint(offsets[step]);
      path.push(getPosition(token, {
        ...origin, x, y,
        elevation: origin.elevation + (destination.elevation - origin.elevation) * step / (offsets.length - 1),
      }));
    }
    if (origin.x !== destination.x || origin.y !== destination.y || origin.elevation !== destination.elevation) {
      path.push(getPosition(token, destination));
    }
  }
  return path;
}

async function observeProvokingMovement(
  token: TokenDocumentDnd35e,
  movement: DeepReadonly<TokenMovementOperation>,
  isUndo: boolean
): Promise<void> {
  if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) return;
  const combat = game.combat;
  if (!combat?.started || (combat.scene && combat.scene.id !== token.parent?.id) || !getSquareGrid(token)) return;
  const combatant = combat.getCombatantsByToken(token.id)[0];
  if (!combatant || combatant.token?.uuid !== token.uuid) return;
  const remainingIds = new Set(token.movementHistory.map(waypoint => waypoint.movementId));
  if (isUndo) {
    const removed = new Set(movement.history.recorded.waypoints.map(waypoint => waypoint.movementId)
      .filter(id => !remainingIds.has(id)));
    if (!removed.size) return;
    await runBonusRoundTask(combat, async () => {
      await combat.setFlag(SYSTEM_ID, AOO_PROVOCATIONS_FLAG,
        reconcileMovementProvocations(getAoOProvocations(combat), token.uuid, removed));
    });
    return;
  }
  const action = movement.passed.waypoints.at(-1)?.action;
  if (!action || action === 'displace' || movement.passed.cost <= 0) return;
  const budgetId = getActiveBonusBudgetId(combat, combatant.id);
  if (budgetId === null) return;
  const path = getMovementPath(token, movement);
  if (path.length < 2) return;
  const reactors = getReactors(combat, token);
  const opportunities = getMovementOpportunities(path, reactors, movement.id, action === WITHDRAW_MOVEMENT_ACTION);
  const historyIds = new Set(movement.history.recorded.waypoints.map(waypoint => waypoint.movementId));
  const stepBudget = useSettingsStore().measurement.convertToLocalizedDistance(1);
  await runBonusRoundTask(combat, async () => {
    const records = getAoOProvocations(combat);
    const previousSegments = records.filter(record =>
      record.provokerTokenUuid === token.uuid && record.bonusBudgetId === (budgetId ?? null))
      .flatMap(record => record.segments).filter(segment => historyIds.has(segment.movementId));
    const totalCost = previousSegments.reduce((cost, segment) => cost + segment.cost, movement.passed.cost);
    const protectedStep = (action === WALK_MOVEMENT_ACTION || action === FIVE_FOOT_STEP_MOVEMENT_ACTION)
      && totalCost <= stepBudget && !previousSegments.some(segment => FULL_ROUND_MOVES.has(segment.action));
    const record: AoOProvocation = {
      id: movement.id, kind: 'movement', provokerCombatantId: combatant.id, provokerTokenUuid: token.uuid,
      bonusBudgetId: budgetId ?? null, state: protectedStep ? 'protected' : 'pending',
      segments: [{ movementId: movement.id, pathLength: path.length - 1, cost: movement.passed.cost, action, protected: protectedStep }],
      opportunities,
    };
    await combat.setFlag(SYSTEM_ID, AOO_PROVOCATIONS_FLAG,
      appendMovementProvocation(records, record, historyIds, new Set(reactors.map(reactor => reactor.combatantId))));
  });
}

async function recordStationaryProvocation(
  combat: CombatDnd35e,
  token: TokenDocumentDnd35e,
  id: string,
  kind: 'standUp' | 'ranged',
  bonusBudgetId?: string
): Promise<void> {
  const combatant = combat.getCombatantsByToken(token.id)[0];
  if (!combat.started || !combatant || combatant.token?.uuid !== token.uuid
    || (combat.scene && combat.scene.id !== token.parent?.id) || !getSquareGrid(token)) return;
  const opportunities = getStationaryOpportunities(getPosition(token), getReactors(combat, token));
  await runBonusRoundTask(combat, async () => {
    const records = getAoOProvocations(combat);
    if (records.some(record => record.id === id)) return;
    await combat.setFlag(SYSTEM_ID, AOO_PROVOCATIONS_FLAG, [...records, {
      id, kind, provokerCombatantId: combatant.id, provokerTokenUuid: token.uuid,
      bonusBudgetId: bonusBudgetId ?? null, state: 'pending', segments: [], opportunities,
    } satisfies AoOProvocation]);
  });
}

async function consumeRangedProvocation(messageId: string, userId: string): Promise<void> {
  const message = game.messages.get(messageId);
  const flags = message?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
  const user = game.users.get(userId);
  const parsed = flags && parseActionChainId(flags.actionChainId);
  const token = flags?.attackerTokenUuid ? await fromUuid<TokenDocumentDnd35e>(flags.attackerTokenUuid) : null;
  const combat = game.combat;
  const actor = token?.actor;
  if (!message || !user || !parsed || !token || !combat || !(actor instanceof Creature)
    || (!user.isGM && (message.author?.id !== userId || !token.testUserPermission(user, 'OWNER')))
    || parsed.actorUuid !== actor.uuid
    || !Object.values(actor.system.actions).some(action => action.id === parsed.actionId
      && action.itemUuid === parsed.itemUuid && action.type === WEAPON_ACTION_TYPE.PROJECTILE && action.isTopLevel)) {
    throw new Error('Invalid ranged-provocation signal.');
  }
  await recordStationaryProvocation(combat, token, messageId, 'ranged', flags?.bonusSettlement?.budgetId);
}

/** Story F calls this after committing a provoking ranged attack; detection does not emit that signal itself. */
async function requestRangedProvocation(messageId: string): Promise<void> {
  if (!game.user?.id) throw new Error('Ranged provocation requires a user.');
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) await consumeRangedProvocation(messageId, game.user.id);
  else await requestGm(RANGED_PROVOCATION_REQUEST, { messageId });
}

function registerProvocationDetection(): void {
  registerGmRequest(RANGED_PROVOCATION_REQUEST, async (payload, userId) => {
    if (!payload || typeof payload !== 'object' || !('messageId' in payload) || typeof payload.messageId !== 'string') {
      throw new Error('Invalid ranged-provocation request.');
    }
    await consumeRangedProvocation(payload.messageId, userId);
  });
  Hooks.on('createChatMessage', message => {
    if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) return;
    if (!(message instanceof ChatMessage)) throw new TypeError('Invalid standing-provocation message.');
    const flags = message.getFlag(SYSTEM_ID, 'proneToggleCard') as ProneToggleCardFlags | undefined;
    if (!flags || flags.droppedProne || !flags.priorActive || flags.undone) return;
    const combat = fromUuidSync<CombatDnd35e>(flags.combatUuid);
    const token = combat?.combatants.get(flags.combatantId)?.token;
    if (!combat || !token || !message.author
      || (!message.author.isGM && !token.testUserPermission(message.author, 'OWNER'))) {
      reportProvocationError(new Error('Standing provocation lost its authorized combatant.'));
      return;
    }
    void recordStationaryProvocation(combat, token, message.id, 'standUp', flags.bonusRoundId).catch(reportProvocationError);
  });
}

function reportProvocationError(error: unknown): void {
  console.error('dnd35e | Could not record attack-of-opportunity detection', error);
  ui.notifications.error('dnd35e.COMBAT.AoODetectionFailed', { localize: true });
}

export {
  consumeRangedProvocation,
  getAoOProvocations,
  observeProvokingMovement,
  recordStationaryProvocation,
  registerProvocationDetection,
  reportProvocationError,
  requestRangedProvocation,
};
