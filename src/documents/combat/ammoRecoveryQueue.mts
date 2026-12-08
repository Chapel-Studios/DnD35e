import type { Creature } from '@actors/creature/Creature.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import type { CombatSrd35e } from './CombatSrd35e.mjs';

interface AmmoRecoveryEntry {
  ownerUuid: string;
  itemUuid: string;
  name: string;
  recoveryChance: number;
  quantity: number;
}

const AMMO_RECOVERY_FLAG = 'retrievableAmmo';
const pending = new WeakMap<CombatSrd35e, Promise<void>>();

function getAmmoRecoveryQueue(combat: CombatSrd35e): AmmoRecoveryEntry[] {
  const queue = combat.getFlag(SYSTEM_ID, AMMO_RECOVERY_FLAG);
  if (queue === undefined) return [];
  if (!Array.isArray(queue) || !queue.every(entry =>
    typeof entry === 'object' && entry !== null
    && typeof entry.ownerUuid === 'string'
    && typeof entry.itemUuid === 'string'
    && typeof entry.name === 'string'
    && Number.isInteger(entry.recoveryChance) && entry.recoveryChance >= 0 && entry.recoveryChance <= 100
    && Number.isSafeInteger(entry.quantity) && entry.quantity > 0
  )) throw new Error('Invalid ammunition recovery queue.');
  return queue as AmmoRecoveryEntry[];
}

function getAmmoRecoveryCombat(actor: Creature, tokenUuid: string | null): CombatSrd35e | null {
  const combat = game.combat as CombatSrd35e | null;
  if (!combat?.started || actor.system.settings.isPartyMember !== true) return null;
  const combatant = combat.combatants.find(candidate =>
    candidate.actor?.uuid === actor.uuid && (!tokenUuid || candidate.token?.uuid === tokenUuid)
  );
  return combatant ? combat : null;
}

async function changeAmmoRecoveryQueue(
  combat: CombatSrd35e, entry: Omit<AmmoRecoveryEntry, 'quantity'>, change: 1 | -1
): Promise<void> {
  if (!entry.ownerUuid || !entry.itemUuid || !Number.isInteger(entry.recoveryChance)
    || entry.recoveryChance < 0 || entry.recoveryChance > 100) {
    throw new Error('Invalid ammunition recovery entry.');
  }
  await runAmmoRecoveryQueueTask(combat, async () => {
    const queue = getAmmoRecoveryQueue(combat).map(existing => ({ ...existing }));
    const index = queue.findIndex(existing => existing.ownerUuid === entry.ownerUuid && existing.itemUuid === entry.itemUuid);
    if (index < 0) {
      if (change < 0) return;
      queue.push({ ...entry, quantity: 1 });
    } else {
      queue[index].quantity += change;
      if (queue[index].quantity <= 0) queue.splice(index, 1);
    }
    await combat.setFlag(SYSTEM_ID, AMMO_RECOVERY_FLAG, queue);
  });
}

async function runAmmoRecoveryQueueTask<T>(combat: CombatSrd35e, task: () => Promise<T>): Promise<T> {
  const operation = (pending.get(combat) ?? Promise.resolve()).then(async () => {
    if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) {
      throw new Error('Only the active GM can change the ammunition recovery queue.');
    }
    return task();
  });
  const completion = operation.then(() => {}, () => {});
  pending.set(combat, completion);
  try {
    return await operation;
  } finally {
    if (pending.get(combat) === completion) pending.delete(combat);
  }
}

async function takeAmmoRecoveryEntry(combat: CombatSrd35e, entry: AmmoRecoveryEntry): Promise<AmmoRecoveryEntry | null> {
  return runAmmoRecoveryQueueTask(combat, async () => {
    const queue = getAmmoRecoveryQueue(combat).map(existing => ({ ...existing }));
    const index = queue.findIndex(existing => existing.ownerUuid === entry.ownerUuid && existing.itemUuid === entry.itemUuid);
    if (index < 0) return null;
    const quantity = Math.min(queue[index].quantity, entry.quantity);
    const taken = { ...queue[index], quantity };
    queue[index].quantity -= quantity;
    if (queue[index].quantity === 0) queue.splice(index, 1);
    await combat.setFlag(SYSTEM_ID, AMMO_RECOVERY_FLAG, queue);
    return taken;
  });
}

async function restoreAmmoRecoveryEntry(combat: CombatSrd35e, entry: AmmoRecoveryEntry): Promise<void> {
  await runAmmoRecoveryQueueTask(combat, async () => {
    const queue = getAmmoRecoveryQueue(combat).map(existing => ({ ...existing }));
    const existing = queue.find(candidate => candidate.ownerUuid === entry.ownerUuid && candidate.itemUuid === entry.itemUuid);
    if (existing) existing.quantity += entry.quantity;
    else queue.push({
      ownerUuid: entry.ownerUuid,
      itemUuid: entry.itemUuid,
      name: entry.name,
      recoveryChance: entry.recoveryChance,
      quantity: entry.quantity,
    });
    await combat.setFlag(SYSTEM_ID, AMMO_RECOVERY_FLAG, queue);
  });
}

export { AMMO_RECOVERY_FLAG, changeAmmoRecoveryQueue, getAmmoRecoveryCombat, getAmmoRecoveryQueue, restoreAmmoRecoveryEntry, takeAmmoRecoveryEntry };
export type { AmmoRecoveryEntry };
