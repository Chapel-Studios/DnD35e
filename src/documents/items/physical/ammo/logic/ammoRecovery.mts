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
import { getAmmoRecoveryQueue, hasRecoverableAmmo, queueRecoveryShots, unqueueRecoveryShots } from './ammoRecoveryQueue.mjs';
import { rollAmmoRecovery } from './ammoRecoveryRoll.mjs';
import { adjustAmmoQuantity, findOwnedAmmo, readSourceQuantity } from './ammoStack.mjs';
function requireActiveGm(): void {
  if (!isActiveGm()) throw new Error('Only the active GM can recover ammunition.');
}

function findShotAmmo(shot: Pick<AmmoRecoveryShot, 'ownerUuid' | 'itemUuid'>) {
  return findOwnedAmmo(foundry.utils.fromUuidSync<Creature>(shot.ownerUuid), shot.itemUuid);
}

interface StackShots {
  ownerUuid: string;
  itemUuid: string;
  name: string;
  /** One recovery chance per queued shot; a stack's chance can change between shots. */
  chances: number[];
}

/** Groups shots per stack so each stack is checked and updated once. */
function groupByStack(queue: AmmoRecoveryQueue): StackShots[] {
  const stacks = new Map<string, StackShots>();
  for (const shot of Object.values(queue)) {
    const key = `${shot.ownerUuid}|${shot.itemUuid}`;
    const stack = stacks.get(key);
    if (stack) stack.chances.push(shot.recoveryChance);
    else stacks.set(key, { ownerUuid: shot.ownerUuid, itemUuid: shot.itemUuid, name: shot.name, chances: [shot.recoveryChance] });
  }
  return [...stacks.values()];
}

/** Rolls every queued shot, returns recovered ammunition to its stack, and posts a GM recovery card. */
async function recoverAmmo(combat: CombatSrd35e): Promise<void> {
  requireActiveGm();
  if (!hasRecoverableAmmo(combat)) return;
  const combatUuid = combat.uuid;
  if (!combatUuid) throw new Error('Ammunition recovery requires a saved combat.');
  const shots = getAmmoRecoveryQueue(combat);
  const attemptIds = Object.keys(shots);
  await unqueueRecoveryShots(combat, attemptIds);

  const entries: AmmoRecoveryCardEntry[] = [];
  for (const stack of groupByStack(shots)) {
    const ammo = findShotAmmo(stack);
    if (!ammo) {
      ui.notifications.warn('srd35e.COMBAT.AMMO_RECOVERY.StackUnavailable', { format: { ammo: stack.name } });
      continue;
    }
    const results = [];
    for (const chance of stack.chances) results.push(await rollAmmoRecovery(chance));
    const recovered = results.filter(result => result.recovered).length;
    await adjustAmmoQuantity(ammo, recovered);
    entries.push({
      ownerUuid: stack.ownerUuid,
      ownerName: ammo.actor?.name ?? '',
      itemUuid: stack.itemUuid,
      name: stack.name,
      recoveryChances: [...new Set(stack.chances)].sort((a, b) => a - b),
      quantity: stack.chances.length,
      rolls: results.map(result => result.roll),
      recovered,
    });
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
