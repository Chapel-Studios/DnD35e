import type { BonusRound } from '@documents/combat/bonusRounds.mjs';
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
import { clearWorld, createActor, createItem, stowItemViaDrop, updateDocument } from './helpers/documents.mjs';
import { gotoGame } from './helpers/session.mjs';
import { closeAllSheets, openDocumentSheet } from './helpers/sheets.mjs';

test.describe('quiver quick-draw and item limits', () => {
  let combatId: string | null = null;
  const tokenIds: string[] = [];

  test.afterEach(async ({ page }) => {
    await closeAllSheets(page).catch(() => {});
    await releaseAllTokens(page).catch(() => {});
    if (combatId) {
      await page.evaluate(async id => {
        const combat = game.combats.get(id);
        if (combat) await combat.unsetFlag('srd35e', 'bonusRounds');
      }, combatId);
      await deleteCombat(page, combatId).catch(() => {});
    }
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

  test('GM changes world-item quantities against the resulting container', async ({ page }) => {
    await gotoGame(page);
    const source = await createItem(page, 'container', { system: { maxContentCount: 1 } });
    const target = await createItem(page, 'container', { system: { maxContentCount: 1 } });
    const sword = await createItem(page, 'weapon');
    await stowItemViaDrop(page, sword, source);
    await expect.poll(async () => page.evaluate(async uuid => {
      const container = await fromUuid<Container>(uuid);
      if (!container) throw new Error('Missing source container');
      return container.system.contentsCount;
    }, source)).toBe(1);

    await updateDocument(page, sword, { system: { quantity: 2 } });
    await updateDocument(page, sword, { system: { quantity: 2, containerUuid: target } });
    await expect.poll(async () => page.evaluate(async uuid => {
      const item = await fromUuid<Weapon>(uuid);
      if (!item) throw new Error('Missing world item');
      return { quantity: item.system.quantity, containerUuid: item.system.containerUuid };
    }, sword)).toEqual({ quantity: 1, containerUuid: source });

    await updateDocument(page, target, { system: { maxContentCount: 2 } });
    await updateDocument(page, sword, { system: { quantity: 2, containerUuid: target } });
    await expect.poll(async () => page.evaluate(async ({ sword, source, target }) => {
      const item = await fromUuid<Weapon>(sword);
      const oldContainer = await fromUuid<Container>(source);
      const newContainer = await fromUuid<Container>(target);
      if (!item || !oldContainer || !newContainer) throw new Error('Missing container fixture');
      return {
        quantity: item.system.quantity,
        containerUuid: item.system.containerUuid,
        sourceCount: oldContainer.system.contentsCount,
        targetCount: newContainer.system.contentsCount,
      };
    }, { sword, source, target })).toEqual({
      quantity: 2, containerUuid: target, sourceCount: 0, targetCount: 2,
    });

    await updateDocument(page, sword, { system: { quantity: 3, containerUuid: null } });
    await expect.poll(async () => page.evaluate(async ({ sword, target }) => {
      const item = await fromUuid<Weapon>(sword);
      const container = await fromUuid<Container>(target);
      if (!item || !container) throw new Error('Missing container fixture');
      return { quantity: item.system.quantity, containerUuid: item.system.containerUuid, count: container.system.contentsCount };
    }, { sword, target })).toEqual({ quantity: 3, containerUuid: null, count: 0 });

    const looseSword = await createItem(page, 'weapon');
    await updateDocument(page, looseSword, { system: { quantity: 2, containerUuid: target } });
    await expect.poll(async () => page.evaluate(async ({ looseSword, target }) => {
      const item = await fromUuid<Weapon>(looseSword);
      const container = await fromUuid<Container>(target);
      if (!item || !container) throw new Error('Missing container fixture');
      return { quantity: item.system.quantity, containerUuid: item.system.containerUuid, count: container.system.contentsCount };
    }, { looseSword, target })).toEqual({ quantity: 2, containerUuid: target, count: 2 });
  });

  test('GM can quick-draw only for the current bonus-turn participant without spending its budget', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 1366, height: 850 });
    await gotoGame(page);
    const sceneId = await activateScene(page, 'Test Scene');
    const items = [
      { _id: 'quickQuiver00001', name: 'Quiver', type: 'container', system: { containerType: 'quiver' } },
      { _id: 'quiverSword00001', name: 'Sword', type: 'weapon' },
    ];
    const activeActor = await createActor(page, 'character', { name: 'Active', items });
    const otherActor = await createActor(page, 'character', { name: 'Other', items });
    const activeSword = `${activeActor}.Item.quiverSword00001`;
    const otherSword = `${otherActor}.Item.quiverSword00001`;
    const activeQuiver = `${activeActor}.Item.quickQuiver00001`;
    const otherQuiver = `${otherActor}.Item.quickQuiver00001`;
    await stowItemViaDrop(page, activeSword, activeQuiver);
    await stowItemViaDrop(page, otherSword, otherQuiver);
    const activeToken = await placeToken(page, activeActor, { x: 300, y: 300 });
    const otherToken = await placeToken(page, otherActor, { x: 500, y: 300 });
    tokenIds.push(activeToken, otherToken);
    const combat = await createCombatForTokens(page, sceneId, [activeToken, otherToken]);
    combatId = combat.combatId;
    await startCombat(page);
    await page.evaluate(() => { ui.sidebar.changeTab('combat', 'primary'); ui.sidebar.expand(); });
    await page.locator('#combat [data-action="createBonusRound"]').click();
    const planner = page.locator('.bonus-planner');
    const row = planner.locator(`[data-participant-id="${combat.combatantIds[0]}"]`);
    await row.locator('.toggle-switch .slider').click();
    await row.locator('td').nth(3).locator('input').check();
    await planner.locator('button[value="start"]').click();
    await expect(planner).toHaveCount(0);

    const readBudget = () => page.evaluate(({ combatId, combatantId }) => {
      const combat = game.combats.get(combatId);
      if (!combat) throw new Error('Missing combat');
      const round = (combat.getFlag('srd35e', 'bonusRounds') as BonusRound[]).find(round => round.status === 'active');
      if (!round || round.currentRound === null) throw new Error('Missing bonus round');
      return {
        participant: round.participants[round.currentIndex!]?.combatantId,
        budget: combat.getFlag('srd35e', `bonusRoundBudgets.${combatantId}.${round.roundIds[round.currentRound]}`),
        receipts: combat.getFlag('srd35e', 'bonusItemReceipts') ?? {},
      };
    }, { combatId: combat.combatId, combatantId: combat.combatantIds[0] });
    await expect.poll(readBudget).toMatchObject({ participant: combat.combatantIds[0] });
    const before = await readBudget();
    const equipped = await page.evaluate(async uuid => {
      const item = await fromUuid<Weapon>(uuid);
      if (!item) throw new Error('Missing other sword');
      return item.performEquip(['mainHand']);
    }, otherSword);
    expect(equipped).toBe(false);
    await expect.poll(async () => page.evaluate(async uuid => {
      const item = await fromUuid<Weapon>(uuid);
      if (!item) throw new Error('Missing other sword');
      return item.system.containerUuid;
    }, otherSword)).toBe(otherQuiver);

    await updateDocument(page, activeSword, { system: { containerUuid: null } });
    await expect.poll(async () => page.evaluate(async ({ activeSword, activeQuiver }) => {
      const item = await fromUuid<Weapon>(activeSword);
      const quiver = await fromUuid<Container>(activeQuiver);
      if (!item || !quiver) throw new Error('Missing active quick-draw fixture');
      return { containerUuid: item.system.containerUuid, count: quiver.system.contentsCount };
    }, { activeSword, activeQuiver })).toEqual({ containerUuid: null, count: 0 });
    expect(await readBudget()).toEqual(before);
  });
});
