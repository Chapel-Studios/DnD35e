import type { Creature } from '@actors/creature/Creature.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import { RANGED_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import { ammoItemType } from '@items/itemTypes.mjs';
import type { Ammo } from '@items/physical/ammo/Ammo.mjs';
import type { ProjectileAttack } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackDataModel.mjs';
import type { Weapon } from '@items/physical/weapon/Weapon.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { parseActionChainId } from '@source/dice/chatCards/attackRollCard/actionChainSteps.mjs';
import { appendAttackCardWarnings, type AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';

const AMMO_EXPENDITURE_REQUEST = 'settleProjectileAmmo';
const pending = new Map<string, Promise<void>>();

async function withAmmoLock<T>(actorUuid: string, operation: () => Promise<T>): Promise<T> {
  const task = (pending.get(actorUuid) ?? Promise.resolve()).then(operation);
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
    if (prior === 'spent') {
      if (!await message.update({ 'flags.srd35e.attackCard.ammoSpend': { status: 'spent', itemUuid: ammo!.uuid } })) {
        throw new Error('Ammunition expenditure could not be recorded on the attack card.');
      }
      return;
    }
    if (prior !== undefined) throw new Error('Ammunition expenditure receipt is no longer available.');
    const option = selected && actor.system.attacks.ammoOptions.find(candidate =>
      candidate.itemUuid === selected.itemUuid && projectile.allowedAmmoBaseTypes.has(candidate.ammoType)
    );
    const sourceQuantity: unknown = ammo ? foundry.utils.getProperty(ammo._source, 'system.quantity') : undefined;
    if (!projectile.isAmmoRequired || !ammo || !option || option.quantity <= 0
      || typeof sourceQuantity !== 'number' || !Number.isFinite(sourceQuantity) || sourceQuantity < 1) {
      await appendAttackCardWarnings(message, [game.i18n.localize('srd35e.COMBAT.AmmoUnavailable')]);
      if (!await message.update({ 'flags.srd35e.attackCard.ammoSpend': { status: 'unavailable', itemUuid: selected?.itemUuid ?? null } })) {
        throw new Error('Ammunition availability could not be recorded on the attack card.');
      }
      return;
    }
    const updated = await ammo.update({
      'system.quantity': sourceQuantity - 1,
      [`flags.${SYSTEM_ID}.${receiptKey}`]: 'spent',
    });
    if (!updated) throw new Error('Ammunition expenditure was not accepted.');
    if (!await message.update({ 'flags.srd35e.attackCard.ammoSpend': { status: 'spent', itemUuid: ammo.uuid } })) {
      throw new Error('Ammunition expenditure could not be recorded on the attack card.');
    }
  });
}

async function requestProjectileAmmo(message: ChatMessage): Promise<void> {
  if (!message.id || !game.user?.id) throw new Error('Ammunition expenditure requires an attack card.');
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) await settleProjectileAmmo(message.id, game.user.id);
  else await requestGm(AMMO_EXPENDITURE_REQUEST, { messageId: message.id });
}

async function refundProjectileAmmo(flags: AttackCardFlags): Promise<void> {
  if (flags.ammoSpend?.status !== 'spent' || !flags.ammoSpend.itemUuid) return;
  const parsed = parseActionChainId(flags.actionChainId);
  if (!parsed) throw new Error('Ammunition expenditure has no attacker.');
  await withAmmoLock(parsed.actorUuid, async () => {
    const actor = foundry.utils.fromUuidSync<Creature>(parsed.actorUuid);
    const ammo = actor?.items.find(item => item.uuid === flags.ammoSpend?.itemUuid && item.type === ammoItemType) as Ammo | undefined;
    if (!ammo) throw new Error('The spent ammunition stack no longer exists.');
    const receiptKey = `ammoExpenditures.${flags.attackAttemptId}`;
    const receipt = ammo.getFlag(SYSTEM_ID, receiptKey);
    if (receipt === 'refunded') return;
    if (receipt !== 'spent') throw new Error('Ammunition expenditure receipt is unavailable.');
    const quantity: unknown = foundry.utils.getProperty(ammo._source, 'system.quantity');
    if (typeof quantity !== 'number' || !Number.isFinite(quantity)) throw new Error('Ammunition quantity is invalid.');
    const updated = await ammo.update({
      'system.quantity': quantity + 1,
      [`flags.${SYSTEM_ID}.${receiptKey}`]: 'refunded',
    });
    if (!updated) throw new Error('Ammunition refund was not accepted.');
  });
}

export { AMMO_EXPENDITURE_REQUEST, refundProjectileAmmo, requestProjectileAmmo, settleProjectileAmmo };
