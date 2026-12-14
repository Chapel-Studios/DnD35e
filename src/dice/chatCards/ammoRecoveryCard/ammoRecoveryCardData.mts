import type { AmmoRecoveryQueue } from '@items/physical/ammo/logic/ammoRecoveryQueue.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import templateSource from './ammo-recovery-card.hbs?raw';

interface AmmoRecoveryCardEntry {
  ownerUuid: string;
  ownerName: string;
  itemUuid: string;
  name: string;
  /** Distinct recovery chances among this stack's shots (usually one). */
  recoveryChances: number[];
  quantity: number;
  rolls: number[];
  recovered: number;
}

interface AmmoRecoveryCardFlags {
  combatUuid: string;
  /** The queued shots this recovery consumed, restored to the combat on Undo. */
  shots: AmmoRecoveryQueue;
  entries: AmmoRecoveryCardEntry[];
  undone: boolean;
}

const FLAG_KEY = 'ammoRecoveryCard';
const template = Handlebars.compile(templateSource, { preventIndent: true });

function cardContent(flags: AmmoRecoveryCardFlags): string {
  return template({
    undone: flags.undone,
    canUndo: flags.entries.length > 0,
    entries: flags.entries.map(entry => ({
      ...entry,
      outcome: game.i18n.format('srd35e.COMBAT.AMMO_RECOVERY.Outcome', {
        recovered: entry.recovered, quantity: entry.quantity, chance: entry.recoveryChances.join('/'),
      }),
      rollsLabel: game.i18n.format('srd35e.COMBAT.AMMO_RECOVERY.Rolls', { rolls: entry.rolls.join(', ') }),
    })),
  });
}

function getAmmoRecoveryCardFlags(message: ChatMessage): AmmoRecoveryCardFlags | undefined {
  return message.getFlag(SYSTEM_ID, FLAG_KEY) as AmmoRecoveryCardFlags | undefined;
}

async function createAmmoRecoveryCard(flags: AmmoRecoveryCardFlags): Promise<void> {
  const message = await ChatMessage.create(new ChatMessage({
    content: cardContent(flags),
    whisper: game.users.filter(user => user.isGM).map(user => user.id),
    flags: { [SYSTEM_ID]: { [FLAG_KEY]: flags } },
  }).toObject());
  if (!message) throw new Error('Could not create an ammunition recovery card.');
}

async function updateAmmoRecoveryCard(message: ChatMessage, flags: AmmoRecoveryCardFlags): Promise<void> {
  const updated = await message.update({ content: cardContent(flags), [`flags.${SYSTEM_ID}.${FLAG_KEY}`]: flags });
  if (!updated) throw new Error('Ammunition recovery card update was not accepted.');
}

export { createAmmoRecoveryCard, getAmmoRecoveryCardFlags, updateAmmoRecoveryCard };
export type { AmmoRecoveryCardEntry, AmmoRecoveryCardFlags };
