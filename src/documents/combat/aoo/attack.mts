import type { ActorSrd35e } from '@actors/baseActor/ActorSrd35e.mjs';
import { Creature } from '@actors/creature/Creature.mjs';
import { TOTAL_DEFENSE_CONDITION_ID } from '@constants/conditions.mjs';
import type { TokenDocumentSrd35e } from '@documents/scene/tokenDocument/TokenDocumentSrd35e.mjs';
import { getMeleeReachResult } from '@documents/token/logic/meleeThreat.mjs';
import { WEAPON_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { IMeleeWeaponAction } from '@items/physical/weapon/actions/WeaponAttack/types.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { parseActionChainId } from '@source/dice/chatCards/attackRollCard/actionChainSteps.mjs';

import type { BonusAttackReceipt } from '../bonusAttackReceipt.mjs';
import type { BonusRound } from '../bonusRounds.mjs';
import type { CombatSrd35e } from '../CombatSrd35e.mjs';
import { getAoOProvocations, isAoOOpportunityAvailable } from './eligibility.mjs';
import { getOpportunityReachResult, getPosition, getSquareGrid } from './positions.mjs';
import type { AoOOpportunity } from './provocations.mjs';

interface AoOAttackSnapshot {
  provocationId: string;
  targetTokenUuid: string;
  opportunity: AoOOpportunity;
}

function getIndexedAoOAction(actor: ActorSrd35e, actionChainId: string): IMeleeWeaponAction | undefined {
  const parsed = parseActionChainId(actionChainId);
  if (!(actor instanceof Creature) || actor.system.aooCount <= 0 || actor.statuses.has(TOTAL_DEFENSE_CONDITION_ID)
    || !parsed || parsed.actorUuid !== actor.uuid) return undefined;
  return Object.values(actor.system.actions).find((action): action is IMeleeWeaponAction =>
    action.itemUuid === parsed.itemUuid && action.id === parsed.actionId && action.type === WEAPON_ACTION_TYPE.MELEE
    && action.isTopLevel && action.canBeUsedAsAoO && 'meleeReach' in action);
}

function isSameAoOAttack(first: AoOAttackSnapshot | undefined, second: AoOAttackSnapshot | undefined): boolean {
  if (!first || !second) return first === second;
  const a = first.opportunity;
  const b = second.opportunity;
  return first.provocationId === second.provocationId && first.targetTokenUuid === second.targetTokenUuid
    && a.combatantId === b.combatantId && a.tokenUuid === b.tokenUuid
    && a.movementId === b.movementId && a.pathIndex === b.pathIndex
    && [[a.position, b.position], [a.reactorPosition, b.reactorPosition]]
      .every(([x, y]) => x.x === y.x && x.y === y.y && x.elevation === y.elevation && x.width === y.width && x.height === y.height);
}

function hasAoOAttack(combat: CombatSrd35e, combatantId: string, budgetId: string, provocationId?: string): boolean {
  const receipts = combat.getFlag(SYSTEM_ID, 'bonusAttackReceipts') as Record<string, BonusAttackReceipt> | undefined;
  return Object.values(receipts ?? {}).some(receipt => receipt.isAoO && receipt.combatantId === combatantId
    && receipt.status !== 'cancelled'
    && (receipt.budgetId === budgetId || (provocationId !== undefined && receipt.aoo?.provocationId === provocationId)));
}

function isCurrentAoOTargetInReach(
  combat: CombatSrd35e,
  combatantId: string,
  actionChainId: string,
  targetTokenUuid: string
): boolean {
  const combatant = combat.combatants.get(combatantId);
  const attacker = combatant?.token;
  const target = foundry.utils.fromUuidSync<TokenDocumentSrd35e>(targetTokenUuid);
  const actor = combatant?.actor;
  const action = actor && getIndexedAoOAction(actor, actionChainId);
  if (!attacker || !target || !target.actor || target.uuid === attacker.uuid
    || target.parent?.id !== attacker.parent?.id || !action || !getSquareGrid(attacker) || !getSquareGrid(target)) return false;
  return getOpportunityReachResultForCurrentPositions(attacker, target, action.meleeReach);
}

function getOpportunityReachResultForCurrentPositions(
  attacker: TokenDocumentSrd35e,
  target: TokenDocumentSrd35e,
  reach: IMeleeWeaponAction['meleeReach']
): boolean {
  const attackerPosition = getPosition(attacker).footprint;
  const targetPosition = getPosition(target).footprint;
  return getMeleeReachResult(attackerPosition, targetPosition, reach) === 'inReach';
}

function getDetectedAoOAttack(combat: CombatSrd35e, round: BonusRound, combatantId: string, actionChainId?: string) {
  const provocationId = round.aoo?.provocationId;
  if (!provocationId) return undefined;
  const record = getAoOProvocations(combat).find(record => record.id === provocationId);
  const opportunity = record?.opportunities.find(opportunity => opportunity.combatantId === combatantId);
  const target = record && combat.combatants.get(record.provokerCombatantId)?.token;
  if (!record || !opportunity || !target?.actor || !getSquareGrid(target)
    || !isAoOOpportunityAvailable(combat, record, opportunity)) return undefined;
  if (actionChainId) {
    const combatant = combat.combatants.get(combatantId);
    const actor = combatant?.actor;
    const action = actor && getIndexedAoOAction(actor, actionChainId);
    if (!action || getOpportunityReachResult(target, opportunity, action.meleeReach) !== 'inReach') return undefined;
  }
  const snapshot: AoOAttackSnapshot = {
    provocationId, targetTokenUuid: target.uuid,
    opportunity: { ...opportunity, position: { ...opportunity.position }, reactorPosition: { ...opportunity.reactorPosition } },
  };
  return { target, snapshot };
}

export { getDetectedAoOAttack, getIndexedAoOAction, hasAoOAttack, isCurrentAoOTargetInReach, isSameAoOAttack };
export type { AoOAttackSnapshot };
