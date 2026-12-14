import type { Container } from '@items/physical/container/Container.mjs';
import type { Weapon } from '@items/physical/weapon/Weapon.mjs';
import { expect, test } from '@playwright/test';

import { activateScene, deleteTokens, placeToken, releaseAllTokens } from './helpers/canvas.mjs';
import {
  createCombatForTokens,
  deleteCombat,
  getCombatantActionEconomy,
  startCombat,
} from './helpers/combat.mjs';
import { clearWorld, createActor, stowItemViaDrop, updateDocument } from './helpers/documents.mjs';
import { gotoGame } from './helpers/session.mjs';
import { closeAllSheets, openDocumentSheet } from './helpers/sheets.mjs';

test.describe('quiver quick-draw and item limits', () => {
  let combatId: string | null = null;
  const tokenIds: string[] = [];

  test.afterEach(async ({ page }) => {
    await closeAllSheets(page).catch(() => {});
    await releaseAllTokens(page).catch(() => {});
    if (combatId) await deleteCombat(page, combatId).catch(() => {});
    combatId = null;
    await deleteTokens(page, tokenIds).catch(() => {});
    tokenIds.length = 0;
    await clearWorld(page);
  });

  test('GM configures a quantity limit and draws an item from a quiver without paying a second move action', async ({ page }) => {
    test.setTimeout(120_000);

    await gotoGame(page);
    const sceneId = await activateScene(page, 'Test Scene');
    const actorUuid = await createActor(page, 'character', {
      name: 'Quick Draw Test',
      items: [
        {
          _id: 'quickQuiver00001',
          name: 'Quick Draw Sheath',
          type: 'container',
          system: { containerType: 'quiver', maxContentCount: 1, allowedItemTypes: ['weapon'] },
        },
        { _id: 'plainBag00000001', name: 'Ordinary Bag', type: 'container' },
        { _id: 'quiverSword00001', name: 'Quiver Sword', type: 'weapon' },
        { _id: 'secondSword00001', name: 'Second Sword', type: 'weapon' },
        { _id: 'bagSword00000001', name: 'Bag Sword', type: 'weapon' },
      ],
    });
    const quiverUuid = `${actorUuid}.Item.quickQuiver00001`;
    const quiverSwordUuid = `${actorUuid}.Item.quiverSword00001`;
    const secondSwordUuid = `${actorUuid}.Item.secondSword00001`;
    const bagUuid = `${actorUuid}.Item.plainBag00000001`;
    const bagSwordUuid = `${actorUuid}.Item.bagSword00000001`;

    const quiverSheet = await openDocumentSheet(page, quiverUuid);
    await expect(page.locator(`${quiverSheet} [data-field-path="system.maxContentCount"]`)).toBeVisible();
    await closeAllSheets(page);

    await stowItemViaDrop(page, quiverSwordUuid, quiverUuid);
    await expect.poll(async () => page.evaluate(async uuid => {
      const quiver = await fromUuid<Container>(uuid);
      if (!quiver) throw new Error('Missing quick-draw quiver');
      return quiver.system.contentsCount;
    }, quiverUuid)).toBe(1);

    await stowItemViaDrop(page, secondSwordUuid, quiverUuid);
    await updateDocument(page, quiverSwordUuid, { system: { quantity: 2 } });
    await expect.poll(async () => page.evaluate(async ({ quiverUuid, quiverSwordUuid, secondSwordUuid }) => {
      const quiver = await fromUuid<Container>(quiverUuid);
      const quiverSword = await fromUuid<Weapon>(quiverSwordUuid);
      const secondSword = await fromUuid<Weapon>(secondSwordUuid);
      if (!quiver || !quiverSword || !secondSword) throw new Error('Missing container limit fixture');
      return {
        count: quiver.system.contentsCount,
        quantity: quiverSword.system.quantity,
        secondSwordContainer: secondSword.system.containerUuid,
      };
    }, { quiverUuid, quiverSwordUuid, secondSwordUuid })).toEqual({
      count: 1,
      quantity: 1,
      secondSwordContainer: undefined,
    });

    await stowItemViaDrop(page, bagSwordUuid, bagUuid);
    const tokenId = await placeToken(page, actorUuid, { x: 300, y: 300 });
    tokenIds.push(tokenId);
    const combat = await createCombatForTokens(page, sceneId, [tokenId]);
    combatId = combat.combatId;
    await startCombat(page);

    await page.evaluate(async quiverSwordUuid => {
      const sword = await fromUuid<Weapon>(quiverSwordUuid);
      if (!sword) throw new Error('Missing quick-draw weapon');
      await sword.performEquip(['mainHand']);
    }, quiverSwordUuid);

    await expect.poll(async () =>
      (await getCombatantActionEconomy(page, combat.combatId, combat.combatantIds[0])).actions
    ).toEqual(expect.objectContaining({ move: 0, standard: 1 }));
  });
});
