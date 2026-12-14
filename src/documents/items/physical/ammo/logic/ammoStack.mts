import type { Creature } from '@actors/creature/Creature.mjs';
import { ammoItemType } from '@items/itemTypes.mjs';

import type { Ammo } from '../Ammo.mjs';

function findOwnedAmmo(actor: Creature | null | undefined, itemUuid: string | null | undefined): Ammo | undefined {
  if (!actor || !itemUuid) return undefined;
  return actor.items.find(item => item.uuid === itemUuid && item.type === ammoItemType) as Ammo | undefined;
}

function readSourceQuantity(ammo: Ammo): number {
  const quantity: unknown = foundry.utils.getProperty(ammo._source, 'system.quantity');
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity < 0) {
    throw new Error(`Invalid ammunition quantity: ${ammo.uuid}`);
  }
  return quantity;
}

async function adjustAmmoQuantity(ammo: Ammo, change: number): Promise<void> {
  if (change === 0) return;
  const quantity = readSourceQuantity(ammo) + change;
  if (quantity < 0) throw new Error(`Not enough ammunition: ${ammo.uuid}`);
  if (!await ammo.update({ 'system.quantity': quantity })) {
    throw new Error(`Ammunition quantity update was not accepted: ${ammo.uuid}`);
  }
}

export { adjustAmmoQuantity, findOwnedAmmo, readSourceQuantity };
