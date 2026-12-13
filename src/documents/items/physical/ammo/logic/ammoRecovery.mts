import type { Creature } from '@actors/creature/Creature.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { isActiveGm } from '@helpers/gmRequests.mjs';
import type { AmmoRecoveryCardEntry } from '@source/dice/chatCards/ammoRecoveryCard/ammoRecoveryCardData.mjs';
import {
  createAmmoRecoveryCard,
  getAmmoRecoveryCardFlags,
  updateAmmoRecoveryCard,
} from '@source/dice/chatCards/ammoRecoveryCard/ammoRecoveryCardData.mjs';

import type { AmmoRecoveryQueue, AmmoRecoveryShot } from './ammoRecoveryQueue.mjs';
import { getAmmoRecoveryQueue, queueRecoveryShots, unqueueRecoveryShots } from './ammoRecoveryQueue.mjs';
import { rollAmmoRecovery } from './ammoRecoveryRoll.mjs';
import { adjustAmmoQuantity, findOwnedAmmo, readSourceQuantity } from './ammoStack.mjs';

function requireActiveGm(): void {
  if (!isActiveGm()) throw new Error('Only the active GM can recover ammunition.');
}

function findShotAmmo(shot: Pick<AmmoRecoveryShot, 'ownerUuid' | 'itemUuid'>) {
  return findOwnedAmmo(foundry.utils.fromUuidSync<Creature>(shot.ownerUuid), shot.itemUuid);
}

/** Groups shots by owner and stack, since recovery rolls and reports per stack. */
function groupShots(queue: AmmoRecoveryQueue): { shot: AmmoRecoveryShot; quantity: number }[] {
  const groups = new Map<string, { shot: AmmoRecoveryShot; quantity: number }>();
  for (const shot of Object.values(queue)) {
    const key = `${shot.ownerUuid}|${shot.itemUuid}|${shot.recoveryChance}`;
    const group = groups.get(key);
    if (group) group.quantity += 1;
    else groups.set(key, { shot, quantity: 1 });
  }
  return [...groups.values()];
}

/** Rolls every queued shot, returns recovered ammunition to its stack, and posts a GM recovery card. */
async function recoverAmmo(combat: CombatSrd35e): Promise<void> {
  requireActiveGm();
  const combatUuid = combat.uuid;
  if (!combatUuid) throw new Error('Ammunition recovery requires a saved combat.');
  const shots = getAmmoRecoveryQueue(combat);
  const attemptIds = Object.keys(shots);
  if (!attemptIds.length) return;
  await unqueueRecoveryShots(combat, attemptIds);

  const entries: AmmoRecoveryCardEntry[] = [];
  for (const { shot, quantity } of groupShots(shots)) {
    const ammo = findShotAmmo(shot);
    if (!ammo) {
      ui.notifications.warn('srd35e.COMBAT.AMMO_RECOVERY.StackUnavailable', { format: { ammo: shot.name } });
      continue;
    }
    const results = [];
    for (let i = 0; i < quantity; i++) results.push(await rollAmmoRecovery(shot.recoveryChance));
    const recovered = results.filter(result => result.recovered).length;
    await adjustAmmoQuantity(ammo, recovered);
    entries.push({ ...shot, ownerName: ammo.actor?.name ?? '', quantity, rolls: results.map(result => result.roll), recovered });
  }
  await createAmmoRecoveryCard({ combatUuid, shots, entries, undone: false });
}

/** Takes recovered ammunition back out of each stack and, while the combat exists, re-queues the shots. */
async function undoAmmoRecovery(message: ChatMessage): Promise<void> {
  requireActiveGm();
  const flags = getAmmoRecoveryCardFlags(message);
  if (!flags || flags.undone) throw new Error('This ammunition recovery cannot be undone.');
  const stacks = flags.entries.map(entry => {
    const ammo = findShotAmmo(entry);
    if (!ammo || readSourceQuantity(ammo) < entry.recovered) {
      throw new Error(`Not enough ammunition to undo recovery: ${entry.itemUuid}`);
    }
    return { ammo, recovered: entry.recovered };
  });
  for (const { ammo, recovered } of stacks) await adjustAmmoQuantity(ammo, -recovered);
  const combat = foundry.utils.fromUuidSync<CombatSrd35e>(flags.combatUuid);
  if (combat) await queueRecoveryShots(combat, flags.shots);
  await updateAmmoRecoveryCard(message, { ...flags, undone: true });
}

export { recoverAmmo, undoAmmoRecovery };
