import type { Creature } from '@actors/creature/Creature.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { isActiveGm, registerGmRequest, requestGm } from '@helpers/gmRequests.mjs';
import { RANGED_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { Ammo } from '@items/physical/ammo/Ammo.mjs';
import type { ProjectileAttack } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackDataModel.mjs';
import type { Weapon } from '@items/physical/weapon/Weapon.mjs';
import { COMBAT_KEYS } from '@settings/combat/constants.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { getSystemSetting } from '@settings/shared/systemSettings.mjs';
import { parseActionChainId } from '@source/dice/chatCards/attackRollCard/actionChainSteps.mjs';
import type { AmmoSpendRecovery, AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { updateAttackCardAmmoSpend } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';

import { getAmmoRecoveryCombat, getAmmoRecoveryQueue, queueRecoveryShots, unqueueRecoveryShots } from './ammoRecoveryQueue.mjs';
import { rollAmmoRecovery } from './ammoRecoveryRoll.mjs';
import { adjustAmmoQuantity, findOwnedAmmo, readSourceQuantity } from './ammoStack.mjs';

const AMMO_EXPENDITURE_REQUEST = 'settleProjectileAmmo';
const AMMO_HIT_REQUEST = 'settleProjectileHit';

/** Ordinary ammunition that hits is destroyed; 100% ammunition is recoverable either way. */
function isRecoverableOutcome(hit: boolean, recoveryChance: number): boolean {
  return !hit || recoveryChance === 100;
}

type SettlementPlan =
  | { status: 'waived' | 'unavailable' }
  | { status: 'spent'; ammo: Ammo; tracking: 'none' | 'roll' }
  | { status: 'spent'; ammo: Ammo; tracking: 'combat'; combat: CombatSrd35e };

interface SettlementInputs {
  trackingDisabled: boolean;
  /** The selected stack, only when it is allowed for this attack and has a shot to spend. */
  usableAmmo: Ammo | null;
  recoveryCombat: CombatSrd35e | null;
  partyMember: boolean;
  autoRecovery: boolean;
}

function planSettlement(input: SettlementInputs): SettlementPlan {
  const ammo = input.usableAmmo;
  if (input.trackingDisabled) return { status: 'waived' };
  if (!ammo) return { status: 'unavailable' };
  if (input.recoveryCombat) return { status: 'spent', ammo, tracking: 'combat', combat: input.recoveryCombat };
  if (input.partyMember && input.autoRecovery) return { status: 'spent', ammo, tracking: 'roll' };
  return { status: 'spent', ammo, tracking: 'none' };
}

function requireActiveGm(): void {
  if (!isActiveGm()) throw new Error('Only the active GM can modify ammunition.');
}

function getAttackFlags(message: ChatMessage | undefined): AttackCardFlags | undefined {
  return message?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
}

function getAttacker(flags: AttackCardFlags): Creature {
  const actorUuid = parseActionChainId(flags.actionChainId)?.actorUuid;
  const actor = actorUuid ? foundry.utils.fromUuidSync<Creature>(actorUuid) : null;
  if (!actor) throw new Error('Ammunition expenditure has no attacker.');
  return actor;
}

function getAuthorizedProjectile(message: ChatMessage, flags: AttackCardFlags, actor: Creature, userId: string): ProjectileAttack {
  const parsed = parseActionChainId(flags.actionChainId);
  const weapon = parsed ? foundry.utils.fromUuidSync<Weapon>(parsed.itemUuid) : null;
  const action = weapon?.system.actions.find(candidate => candidate._id === parsed?.actionId);
  const user = game.users.get(userId);
  if (!user || weapon?.actor?.uuid !== actor.uuid || action?.type !== RANGED_ACTION_TYPE.PROJECTILE
    || (!user.isGM && (message.author?.id !== userId || !actor.testUserPermission(user, 'OWNER')))) {
    throw new Error('Ammunition expenditure is not authorized.');
  }
  return action as ProjectileAttack;
}

async function settleProjectileAmmo(messageId: string, userId: string): Promise<void> {
  requireActiveGm();
  const message = game.messages.get(messageId);
  const flags = getAttackFlags(message);
  if (!message || !flags?.ammoSpend || !/^[a-zA-Z0-9]+$/.test(flags.attackAttemptId)) {
    throw new Error('Ammunition expenditure is unavailable.');
  }
  const actor = getAttacker(flags);
  const projectile = getAuthorizedProjectile(message, flags, actor, userId);
  if (flags.ammoSpend.status !== 'pending') return;

  const itemUuid = flags.selectedAmmo?.itemUuid ?? null;
  const ammo = findOwnedAmmo(actor, itemUuid);
  const option = actor.system.attacks.ammoOptions.find(candidate =>
    candidate.itemUuid === itemUuid && projectile.allowedAmmoBaseTypes.has(candidate.ammoType)
  );
  const plan = planSettlement({
    trackingDisabled: getSystemSetting(COMBAT_KEYS.DISABLE_AMMO_TRACKING),
    usableAmmo: projectile.isAmmoRequired && ammo && option && option.quantity > 0 && readSourceQuantity(ammo) >= 1
      ? ammo
      : null,
    recoveryCombat: getAmmoRecoveryCombat(actor, flags.attackerTokenUuid),
    partyMember: actor.system.settings.isPartyMember === true,
    autoRecovery: getSystemSetting(COMBAT_KEYS.USE_AUTO_AMMO_RECOVERY),
  });
  if (plan.status !== 'spent') {
    await updateAttackCardAmmoSpend(message, { status: plan.status, itemUuid });
    return;
  }

  const { ammo: spent } = plan;
  const combatUuid = plan.tracking === 'combat' ? plan.combat.uuid : undefined;
  if (combatUuid === null) throw new Error('Ammunition recovery requires a saved combat.');
  const recoveryChance = spent.system.recoveryChance;
  const recovered = plan.tracking === 'roll' && (await rollAmmoRecovery(recoveryChance)).recovered;
  if (!recovered) await adjustAmmoQuantity(spent, -1);
  let recovery: AmmoSpendRecovery | null = recovered ? { recoveryChance, combatUuid: null } : null;
  if (plan.tracking === 'combat' && combatUuid) {
    await queueRecoveryShots(plan.combat, {
      [flags.attackAttemptId]: { ownerUuid: actor.uuid, itemUuid: spent.uuid, name: spent.name, recoveryChance },
    });
    recovery = { recoveryChance, combatUuid };
  }
  await updateAttackCardAmmoSpend(message, { status: 'spent', itemUuid: spent.uuid, recovery });
}

/** A resolved hit destroys ordinary ammunition, so withdraw the shot from recovery. */
async function settleProjectileHit(messageId: string): Promise<void> {
  requireActiveGm();
  const message = game.messages.get(messageId);
  const flags = getAttackFlags(message);
  const spend = flags?.ammoSpend;
  const recovery = spend?.recovery;
  
  if (
    !message
    || !flags
    || spend?.status !== 'spent'
    || !recovery
    || isRecoverableOutcome(true, recovery.recoveryChance)
    || !flags.targets.some(row => row.resolved && row.hit)
  ) return;

  if (recovery.combatUuid) {
    const combat = foundry.utils.fromUuidSync<CombatSrd35e>(recovery.combatUuid);
    if (combat) await unqueueRecoveryShots(combat, [flags.attackAttemptId]);
  } else {
    const ammo = findOwnedAmmo(getAttacker(flags), spend.itemUuid);
    if (!ammo) throw new Error('The recovered ammunition stack no longer exists.');
    if (readSourceQuantity(ammo) < 1) {
      ui.notifications.warn('srd35e.COMBAT.AMMO_RECOVERY.RecoveredAmmoAlreadySpent', { localize: true });
    } else {
      await adjustAmmoQuantity(ammo, -1);
    }
  }
  await updateAttackCardAmmoSpend(message, { status: 'spent', itemUuid: spend.itemUuid });
}

async function refundProjectileAmmo(message: ChatMessage): Promise<void> {
  requireActiveGm();
  const flags = getAttackFlags(message);
  const spend = flags?.ammoSpend;
  if (!flags || spend?.status !== 'spent' || !spend.itemUuid) return;
  const actor = getAttacker(flags);
  const ammo = findOwnedAmmo(actor, spend.itemUuid);
  if (!ammo) throw new Error('The spent ammunition stack no longer exists.');

  const recovery = spend.recovery;
  // A shot recovered outside combat never left the stack.
  if (!recovery || recovery.combatUuid) await adjustAmmoQuantity(ammo, 1);
  if (recovery?.combatUuid) {
    const combat = foundry.utils.fromUuidSync<CombatSrd35e>(recovery.combatUuid);
    if (combat && flags.attackAttemptId in getAmmoRecoveryQueue(combat)) {
      await unqueueRecoveryShots(combat, [flags.attackAttemptId]);
    } else {
      ui.notifications.warn('srd35e.COMBAT.AMMO_RECOVERY.AttackUndoCheck', {
        format: { owner: actor.name, ammo: ammo.name },
      });
    }
  }
  await updateAttackCardAmmoSpend(message, { status: 'refunded', itemUuid: spend.itemUuid });
}

async function requestOnActiveGm(
  request: string, settle: (messageId: string, userId: string) => Promise<void>, message: ChatMessage
): Promise<void> {
  if (!message.id || !game.user?.id) throw new Error('Ammunition expenditure requires an attack card.');
  if (isActiveGm()) await settle(message.id, game.user.id);
  else await requestGm(request, { messageId: message.id });
}

function requestProjectileAmmo(message: ChatMessage): Promise<void> {
  return requestOnActiveGm(AMMO_EXPENDITURE_REQUEST, settleProjectileAmmo, message);
}

function requestProjectileHit(message: ChatMessage): Promise<void> {
  return requestOnActiveGm(AMMO_HIT_REQUEST, settleProjectileHit, message);
}

function readMessageId(payload: unknown): string {
  if (!payload || typeof payload !== 'object' || !('messageId' in payload) || typeof payload.messageId !== 'string') {
    throw new Error('Invalid ammunition request.');
  }
  return payload.messageId;
}

function registerAmmoRequests(): void {
  registerGmRequest(AMMO_EXPENDITURE_REQUEST, (payload, senderId) => settleProjectileAmmo(readMessageId(payload), senderId));
  registerGmRequest(AMMO_HIT_REQUEST, payload => settleProjectileHit(readMessageId(payload)));
}

export {
  isRecoverableOutcome,
  planSettlement,
  refundProjectileAmmo,
  registerAmmoRequests,
  requestProjectileAmmo,
  requestProjectileHit,
  settleProjectileAmmo,
  settleProjectileHit,
};
export type { SettlementInputs, SettlementPlan };
