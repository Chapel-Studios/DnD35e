import type { Creature } from '@actors/creature/Creature.mjs';
import { changeAmmoRecoveryQueue, getAmmoRecoveryCombat } from '@documents/combat/ammoRecoveryQueue.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import { RANGED_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import { ammoItemType } from '@items/itemTypes.mjs';
import type { Ammo } from '@items/physical/ammo/Ammo.mjs';
import type { ProjectileAttack } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackDataModel.mjs';
import type { Weapon } from '@items/physical/weapon/Weapon.mjs';
import { COMBAT_KEYS } from '@settings/combat/constants.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { parseActionChainId } from '@source/dice/chatCards/attackRollCard/actionChainSteps.mjs';
import { type AttackCardFlags, updateAttackCardAmmoSpend } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';

import { rollAmmoRecovery } from './ammoRecoveryRoll.mjs';

const AMMO_EXPENDITURE_REQUEST = 'settleProjectileAmmo';
const pending = new Map<string, Promise<void>>();

function isRecoveredReceipt(value: unknown): value is { status: 'recovered'; recoveryChance: number } {
  return typeof value === 'object' && value !== null && 'status' in value && value.status === 'recovered'
    && 'recoveryChance' in value && typeof value.recoveryChance === 'number'
    && Number.isInteger(value.recoveryChance) && value.recoveryChance >= 0 && value.recoveryChance <= 100;
}

async function withAmmoLock<T>(actorUuid: string, operation: () => Promise<T>): Promise<T> {
  const task = (pending.get(actorUuid) ?? Promise.resolve()).then(() => {
    if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) {
      throw new Error('Only the active GM can modify ammunition.');
    }
    return operation();
  });
  const finished = task.then(() => {}, () => {});
  pending.set(actorUuid, finished);
  try {
    return await task;
  } finally {
    if (pending.get(actorUuid) === finished) pending.delete(actorUuid);
  }
}

async function settleProjectileAmmo(messageId: string, userId: string): Promise<void> {
  if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) throw new Error('Only the active GM can settle ammunition.');
  const message = game.messages.get(messageId);
  const initial = message?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
  const parsed = initial && parseActionChainId(initial.actionChainId);
  const user = game.users.get(userId);
  if (!message || !initial || !parsed || !user || (!user.isGM && message.author?.id !== userId)) {
    throw new Error('Ammunition expenditure is not authorized.');
  }
  await withAmmoLock(parsed.actorUuid, async () => {
    const flags = message.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    const actor = foundry.utils.fromUuidSync<Creature>(parsed.actorUuid);
    const weapon = foundry.utils.fromUuidSync<Weapon>(parsed.itemUuid);
    const action = weapon?.system.actions.find(candidate => candidate._id === parsed.actionId);
    if (!flags || flags.actionChainId !== initial.actionChainId
      || !/^[a-zA-Z0-9]+$/.test(flags.attackAttemptId)
      || !actor || !weapon || weapon.actor?.uuid !== actor.uuid
      || (!user.isGM && !actor.testUserPermission(user, 'OWNER'))
      || action?.type !== RANGED_ACTION_TYPE.PROJECTILE || !flags.ammoSpend) {
      throw new Error('Ammunition expenditure is unavailable.');
    }
    if (flags.ammoSpend.status !== 'pending') return;
    const projectile = action as ProjectileAttack;
    const selected = flags.selectedAmmo;
    const ammo = selected ? actor.items.find(item => item.uuid === selected.itemUuid && item.type === ammoItemType) as Ammo | undefined : undefined;
    const receiptKey = `ammoExpenditures.${flags.attackAttemptId}`;
    const prior = ammo?.getFlag(SYSTEM_ID, receiptKey);
    const spent = prior === 'spent' || isRecoveredReceipt(prior);
    if (prior !== undefined && !spent) throw new Error('Ammunition expenditure receipt is no longer available.');
    if (game.settings.get(SYSTEM_ID, COMBAT_KEYS.DISABLE_AMMO_TRACKING)) {
      if (spent) {
        await updateAttackCardAmmoSpend(message, {
          status: 'spent', itemUuid: ammo!.uuid,
          ...(isRecoveredReceipt(prior) ? { recovery: { recoveryChance: prior.recoveryChance } } : {}),
        });
        return;
      }
      await updateAttackCardAmmoSpend(message, { status: 'waived', itemUuid: selected?.itemUuid ?? null });
      return;
    }
    const option = selected && actor.system.attacks.ammoOptions.find(candidate =>
      candidate.itemUuid === selected.itemUuid && projectile.allowedAmmoBaseTypes.has(candidate.ammoType)
    );
    const sourceQuantity: unknown = ammo ? foundry.utils.getProperty(ammo._source, 'system.quantity') : undefined;
    if (!spent && (!projectile.isAmmoRequired || !ammo || !option || option.quantity <= 0
      || typeof sourceQuantity !== 'number' || !Number.isFinite(sourceQuantity) || sourceQuantity < 1)) {
      await updateAttackCardAmmoSpend(message, { status: 'unavailable', itemUuid: selected?.itemUuid ?? null });
      return;
    }
    if (!ammo) throw new Error('The spent ammunition stack no longer exists.');
    const combat = isRecoveredReceipt(prior) ? null : getAmmoRecoveryCombat(actor, flags.attackerTokenUuid);
    if (combat && !combat.uuid) throw new Error('Ammunition recovery requires a saved combat.');
    let recovery = combat?.uuid
      ? { combatUuid: combat.uuid, recoveryChance: ammo.system.recoveryChance }
      : isRecoveredReceipt(prior) ? { recoveryChance: prior.recoveryChance } : undefined;
    if (!spent) {
      if (typeof sourceQuantity !== 'number') throw new Error('Ammunition quantity is invalid.');
      const autoRecover = !combat && actor.system.settings.isPartyMember === true
        && game.settings.get(SYSTEM_ID, COMBAT_KEYS.USE_AUTO_AMMO_RECOVERY);
      const recoveryChance = ammo.system.recoveryChance;
      const recovered = autoRecover && (await rollAmmoRecovery(recoveryChance)).recovered;
      if (recovered) recovery = { recoveryChance };
      const updated = await ammo.update({
        'system.quantity': sourceQuantity - 1 + (recovered ? 1 : 0),
        [`flags.${SYSTEM_ID}.${receiptKey}`]: recovered ? { status: 'recovered', recoveryChance } : 'spent',
      });
      if (!updated) throw new Error('Ammunition expenditure was not accepted.');
    }
    if (combat && recovery) {
      await changeAmmoRecoveryQueue(combat, {
        ownerUuid: actor.uuid, itemUuid: ammo.uuid, name: ammo.name, recoveryChance: recovery.recoveryChance,
      }, 1);
    }
    await updateAttackCardAmmoSpend(message, { status: 'spent', itemUuid: ammo.uuid, ...(recovery ? { recovery } : {}) });
  });
}

async function requestProjectileAmmo(message: ChatMessage): Promise<void> {
  if (!message.id || !game.user?.id) throw new Error('Ammunition expenditure requires an attack card.');
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) await settleProjectileAmmo(message.id, game.user.id);
  else await requestGm(AMMO_EXPENDITURE_REQUEST, { messageId: message.id });
}

async function removeTrackedProjectileAmmo(flags: AttackCardFlags): Promise<void> {
  const recovery = flags.ammoSpend?.recovery;
  const itemUuid = flags.ammoSpend?.itemUuid;
  const parsed = parseActionChainId(flags.actionChainId);
  if (!recovery) return;
  if (!itemUuid || !parsed) throw new Error('Tracked ammunition has no owner or item.');
  if (!recovery.combatUuid) {
    await withAmmoLock(parsed.actorUuid, async () => {
      const actor = foundry.utils.fromUuidSync<Creature>(parsed.actorUuid);
      const ammo = actor?.items.find(item => item.uuid === itemUuid && item.type === ammoItemType) as Ammo | undefined;
      if (!ammo) throw new Error('The recovered ammunition stack no longer exists.');
      const receiptKey = `ammoExpenditures.${flags.attackAttemptId}`;
      const receipt = ammo.getFlag(SYSTEM_ID, receiptKey);
      if (receipt === 'spent') return;
      if (!isRecoveredReceipt(receipt)) throw new Error('The recovered ammunition receipt is unavailable.');
      const quantity: unknown = foundry.utils.getProperty(ammo._source, 'system.quantity');
      if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity < 0) {
        throw new Error('Ammunition quantity is invalid.');
      }
      if (quantity < 1) ui.notifications.warn('srd35e.COMBAT.AMMO_RECOVERY.RecoveredAmmoAlreadySpent', { localize: true });
      const updated = await ammo.update({
        'system.quantity': Math.max(0, quantity - 1),
        [`flags.${SYSTEM_ID}.${receiptKey}`]: 'spent',
      });
      if (!updated) throw new Error('Ammunition recovery adjustment was not accepted.');
    });
    return;
  }
  const combat = foundry.utils.fromUuidSync<CombatSrd35e>(recovery.combatUuid);
  if (!combat) return;
  await changeAmmoRecoveryQueue(combat, {
    ownerUuid: parsed.actorUuid, itemUuid, name: flags.selectedAmmo?.name ?? '', recoveryChance: recovery.recoveryChance,
  }, -1);
}

async function refundProjectileAmmo(flags: AttackCardFlags, hit = false): Promise<void> {
  if (flags.ammoSpend?.status !== 'spent' || !flags.ammoSpend.itemUuid) return;
  const parsed = parseActionChainId(flags.actionChainId);
  if (!parsed) throw new Error('Ammunition expenditure has no attacker.');
  await withAmmoLock(parsed.actorUuid, async () => {
    const actor = foundry.utils.fromUuidSync<Creature>(parsed.actorUuid);
    const ammo = actor?.items.find(item => item.uuid === flags.ammoSpend?.itemUuid && item.type === ammoItemType) as Ammo | undefined;
    if (!actor || !ammo) throw new Error('The spent ammunition stack no longer exists.');
    const receiptKey = `ammoExpenditures.${flags.attackAttemptId}`;
    const receipt = ammo.getFlag(SYSTEM_ID, receiptKey);
    if (receipt === 'refunded') return;
    if (receipt !== 'spent' && !isRecoveredReceipt(receipt)) throw new Error('Ammunition expenditure receipt is unavailable.');
    const quantity: unknown = foundry.utils.getProperty(ammo._source, 'system.quantity');
    if (typeof quantity !== 'number' || !Number.isFinite(quantity)) throw new Error('Ammunition quantity is invalid.');
    const updated = await ammo.update({
      'system.quantity': quantity + (isRecoveredReceipt(receipt) ? 0 : 1),
      [`flags.${SYSTEM_ID}.${receiptKey}`]: 'refunded',
    });
    if (!updated) throw new Error('Ammunition refund was not accepted.');
    if (flags.ammoSpend?.recovery?.combatUuid) {
      ui.notifications.warn('srd35e.COMBAT.AMMO_RECOVERY.AttackUndoCheck', {
        format: { owner: actor.name, ammo: ammo.name },
      });
    }
    if (flags.ammoSpend?.recovery?.combatUuid && (!hit || flags.ammoSpend.recovery.recoveryChance === 100)) {
      await removeTrackedProjectileAmmo(flags);
    }
  });
}

export {
  AMMO_EXPENDITURE_REQUEST,
  refundProjectileAmmo,
  removeTrackedProjectileAmmo,
  requestProjectileAmmo,
  settleProjectileAmmo,
  withAmmoLock,
};
