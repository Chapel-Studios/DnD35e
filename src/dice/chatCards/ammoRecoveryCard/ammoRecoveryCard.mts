import type { AmmoRecoveryEntry } from '@documents/combat/ammoRecoveryQueue.mjs';
import { getAmmoRecoveryQueue, restoreAmmoRecoveryEntry, takeAmmoRecoveryEntry } from '@documents/combat/ammoRecoveryQueue.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { ammoItemType } from '@items/itemTypes.mjs';
import type { Ammo } from '@items/physical/ammo/Ammo.mjs';
import { withAmmoLock } from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import { rollAmmoRecovery } from '@items/physical/ammo/logic/ammoRecoveryRoll.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import templateSource from './ammo-recovery-card.hbs?raw';

interface AmmoRecoveryResult extends AmmoRecoveryEntry {
  ownerName: string;
  rolls: number[];
  recovered: number;
}

interface AmmoRecoveryCardFlags {
  combatUuid: string;
  entries: AmmoRecoveryResult[];
  complete: boolean;
  undone: boolean;
}

const template = Handlebars.compile(templateSource, { preventIndent: true });
const pendingUndos = new Map<string, Promise<void>>();

function cardContent(flags: AmmoRecoveryCardFlags): string {
  return template({
    undone: flags.undone,
    canUndo: flags.complete && flags.entries.length > 0,
    entries: flags.entries.map(entry => ({
      ...entry,
      outcome: game.i18n.format('srd35e.COMBAT.AMMO_RECOVERY.Outcome', {
        recovered: entry.recovered, quantity: entry.quantity, chance: entry.recoveryChance,
      }),
      rollsLabel: game.i18n.format('srd35e.COMBAT.AMMO_RECOVERY.Rolls', { rolls: entry.rolls.join(', ') }),
    })),
  });
}

async function updateCard(message: ChatMessage, flags: AmmoRecoveryCardFlags): Promise<void> {
  const updated = await message.update({
    content: cardContent(flags),
    [`flags.${SYSTEM_ID}.ammoRecoveryCard`]: flags,
  });
  if (!updated) throw new Error('Ammunition recovery card update was not accepted.');
}

async function getAmmo(entry: AmmoRecoveryEntry): Promise<Ammo> {
  const ammo = await foundry.utils.fromUuid<Ammo>(entry.itemUuid);
  if (!ammo || ammo.type !== ammoItemType || ammo.actor?.uuid !== entry.ownerUuid) {
    throw new Error(`The original ammunition stack is unavailable: ${entry.itemUuid}`);
  }
  return ammo;
}

function getQuantity(ammo: Ammo): number {
  const quantity: unknown = foundry.utils.getProperty(ammo._source, 'system.quantity');
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity < 0) {
    throw new Error(`Invalid ammunition quantity: ${ammo.uuid}`);
  }
  return quantity;
}

async function changeQuantity(ammo: Ammo, change: number): Promise<void> {
  const quantity = getQuantity(ammo) + change;
  if (quantity < 0) throw new Error(`Not enough ammunition to undo recovery: ${ammo.uuid}`);
  if (change === 0) return;
  if (!await ammo.update({ 'system.quantity': quantity })) {
    throw new Error(`Ammunition quantity update was not accepted: ${ammo.uuid}`);
  }
}

async function recoverAmmo(combat: CombatSrd35e): Promise<void> {
  if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) {
    throw new Error('Only the active GM can recover ammunition.');
  }
  const queue = getAmmoRecoveryQueue(combat).map(entry => ({ ...entry }));
  if (!queue.length) return;
  const combatUuid = combat.uuid;
  if (!combatUuid) throw new Error('The ammunition recovery combat has no UUID.');
  for (const entry of queue) getQuantity(await getAmmo(entry));

  const flags: AmmoRecoveryCardFlags = { combatUuid, entries: [], complete: false, undone: false };
  const message = await ChatMessage.create(new ChatMessage({
    content: cardContent(flags),
    whisper: game.users.filter(user => user.isGM).map(user => user.id),
    flags: { srd35e: { ammoRecoveryCard: flags } },
  }).toObject());
  if (!message) throw new Error('Could not create an ammunition recovery card.');

  try {
    for (const queued of queue) {
      await withAmmoLock(queued.ownerUuid, async () => {
        const ammo = await getAmmo(queued);
        const entry = await takeAmmoRecoveryEntry(combat, queued);
        if (!entry) return;
        const rolls: number[] = [];
        let recovered = 0;
        try {
          for (let i = 0; i < entry.quantity; i++) {
            const result = await rollAmmoRecovery(entry.recoveryChance);
            rolls.push(result.roll);
            if (result.recovered) recovered++;
          }
          await changeQuantity(ammo, recovered);
        } catch (error) {
          await restoreAmmoRecoveryEntry(combat, entry);
          throw error;
        }
        flags.entries.push({ ...entry, ownerName: ammo.actor!.name, rolls, recovered });
        await updateCard(message, flags);
      });
    }
  } finally {
    flags.complete = true;
    await updateCard(message, flags);
  }
}

async function undoAmmoRecovery(message: ChatMessage): Promise<void> {
  if (!message.id) throw new Error('Ammunition recovery card is unavailable.');
  const messageId = message.id;
  const operation = (pendingUndos.get(messageId) ?? Promise.resolve()).then(() => undoAmmoRecoveryOnce(message));
  const completion = operation.then(() => {}, () => {});
  pendingUndos.set(messageId, completion);
  try {
    await operation;
  } finally {
    if (pendingUndos.get(messageId) === completion) pendingUndos.delete(messageId);
  }
}

async function undoAmmoRecoveryOnce(message: ChatMessage): Promise<void> {
  if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id || !message.author?.isGM) {
    throw new Error('Only the active GM can undo ammunition recovery.');
  }
  const flags = message.getFlag(SYSTEM_ID, 'ammoRecoveryCard') as AmmoRecoveryCardFlags | undefined;
  if (!flags || !flags.complete || flags.undone || !flags.entries.length) {
    throw new Error('This ammunition recovery cannot be undone.');
  }
  for (const entry of flags.entries) {
    const ammo = await getAmmo(entry);
    if (getQuantity(ammo) < entry.recovered) throw new Error(`Not enough ammunition to undo recovery: ${entry.itemUuid}`);
  }
  const combat = await foundry.utils.fromUuid<CombatSrd35e>(flags.combatUuid);
  for (const entry of flags.entries) {
    await withAmmoLock(entry.ownerUuid, async () => {
      const ammo = await getAmmo(entry);
      await changeQuantity(ammo, -entry.recovered);
      if (combat) await restoreAmmoRecoveryEntry(combat, entry);
    });
  }
  await updateCard(message, { ...flags, undone: true });
}

function wireAmmoRecoveryCardButton(message: ChatMessage, html: HTMLElement): void {
  const button = html.querySelector<HTMLButtonElement>('[data-action="undo-ammo-recovery"]');
  if (!button) return;
  if (!game.user?.isGM) {
    button.remove();
    return;
  }
  let pending = false;
  button.addEventListener('click', () => {
    if (pending) return;
    if (game.users.activeGM?.id !== game.user?.id) {
      ui.notifications.warn('srd35e.COMBAT.AMMO_RECOVERY.ActiveGmOnly', { localize: true });
      return;
    }
    pending = true;
    button.disabled = true;
    void undoAmmoRecovery(message).catch((error: unknown) => {
      console.error('srd35e | Could not undo ammunition recovery', error);
      ui.notifications.error('srd35e.COMBAT.AMMO_RECOVERY.UndoFailed', { localize: true });
    }).finally(() => { pending = false; button.disabled = false; });
  });
}

export { recoverAmmo, undoAmmoRecovery, wireAmmoRecoveryCardButton };
