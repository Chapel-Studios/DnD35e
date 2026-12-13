import type { Creature } from '@actors/creature/Creature.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { COMBAT_KEYS } from '@settings/combat/constants.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { getSystemSetting } from '@settings/shared/systemSettings.mjs';

/** One spent shot awaiting recovery, keyed on the combat by the attack attempt that spent it. */
interface AmmoRecoveryShot {
  ownerUuid: string;
  itemUuid: string;
  name: string;
  recoveryChance: number;
}

type AmmoRecoveryQueue = Record<string, AmmoRecoveryShot>;

const AMMO_RECOVERY_FLAG = 'retrievableAmmo';

function getAmmoRecoveryQueue(combat: CombatSrd35e): AmmoRecoveryQueue {
  return { ...(combat.getFlag(SYSTEM_ID, AMMO_RECOVERY_FLAG) as AmmoRecoveryQueue | undefined) };
}

/** True when ammunition tracking is enabled and the combat has queued shots. */
function hasRecoverableAmmo(combat: CombatSrd35e): boolean {
  return !getSystemSetting(COMBAT_KEYS.DISABLE_AMMO_TRACKING)
    && Object.keys(getAmmoRecoveryQueue(combat)).length > 0;
}

function getAmmoRecoveryCombat(actor: Creature, tokenUuid: string | null): CombatSrd35e | null {
  const combat = game.combat as CombatSrd35e | null;
  if (!combat?.started || actor.system.settings.isPartyMember !== true) return null;
  const combatant = combat.combatants.find(candidate =>
    candidate.actor?.uuid === actor.uuid && (!tokenUuid || candidate.token?.uuid === tokenUuid)
  );
  return combatant ? combat : null;
}

async function updateQueue(combat: CombatSrd35e, changes: Record<string, unknown>): Promise<void> {
  if (!await combat.update(changes)) throw new Error('Ammunition recovery queue update was not accepted.');
}

// Keyed writes merge server-side, so concurrent shots never overwrite each other.
async function queueRecoveryShots(combat: CombatSrd35e, shots: AmmoRecoveryQueue): Promise<void> {
  if (!Object.keys(shots).length) return;
  await updateQueue(combat, Object.fromEntries(Object.entries(shots).map(([attemptId, shot]) =>
    [`flags.${SYSTEM_ID}.${AMMO_RECOVERY_FLAG}.${attemptId}`, shot]
  )));
}

async function unqueueRecoveryShots(combat: CombatSrd35e, attemptIds: string[]): Promise<void> {
  const queue = getAmmoRecoveryQueue(combat);
  const present = attemptIds.filter(attemptId => attemptId in queue);
  if (!present.length) return;
  await updateQueue(combat, Object.fromEntries(present.map(attemptId =>
    [`flags.${SYSTEM_ID}.${AMMO_RECOVERY_FLAG}.${attemptId}`, new foundry.data.operators.ForcedDeletion()]
  )));
}

export {
  AMMO_RECOVERY_FLAG,
  getAmmoRecoveryCombat,
  getAmmoRecoveryQueue,
  hasRecoverableAmmo,
  queueRecoveryShots,
  unqueueRecoveryShots,
};
export type { AmmoRecoveryQueue, AmmoRecoveryShot };
