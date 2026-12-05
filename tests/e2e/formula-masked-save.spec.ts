import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { clearWorld, createActiveEffect, createActor, createItem } from './helpers/documents.mjs';
import { familiarInput } from './helpers/familiarDropdown.mjs';
import { gotoGame, loginAs } from './helpers/session.mjs';
import { closeAllSheets, openDocumentSheet } from './helpers/sheets.mjs';
import { dismissOverlays } from './helpers/ui.mjs';

async function switchToEdit (page: Page, sheet: string): Promise<void> {
  const button = page.locator(`${sheet} .view-mode-bar .view-mode-btn`).filter({ has: page.locator('i.fa-pen-to-square') });
  await expect(button).toBeVisible();
  await button.dispatchEvent('click');
  await expect(button).toHaveClass(/active/);
}

async function readSavedFormula (page: Page, uuid: string, fieldPath: string) {
  return page.evaluate(async ({ uuid, fieldPath }) => {
    const doc = await (globalThis as any).fromUuid(uuid);
    if (!doc) throw new Error(`Missing document ${uuid}`);
    const change = [...doc.effects]
      .find((effect: any) => effect.type === 'secret' && effect.system.isPlayerEditSecret)
      ?.system.changes.find((entry: any) => entry.key === fieldPath);
    return {
      source: (globalThis as any).foundry.utils.getProperty(doc._source, `${fieldPath}.formula`),
      mask: change?.value ?? null,
    };
  }, { uuid, fieldPath });
}

test.describe('masked formula saves', () => {
  let playerContext: BrowserContext;

  test.beforeEach(async ({ browser }) => {
    playerContext = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  });

  test.afterEach(async ({ page }) => {
    await closeAllSheets(page).catch(() => {});
    await clearWorld(page);
    await playerContext.close();
  });

  test('player saves a masked spell resistance without changing its true formula', async ({ page }) => {
    await gotoGame(page);
    const path = 'system.defense.spellResistance';
    const uuid = await createActor(page, 'character', {
      ownership: { default: 3 },
      system: { defense: { spellResistance: { formula: '17', expectedType: 'number' } } },
    });
    await createActiveEffect(page, uuid, {
      name: 'Masked resistance',
      type: 'secret',
      system: { changes: [{ key: path, value: '8', type: 'mask', target: 'actor', priority: 10, phase: 'initial' }] },
    });

    const player = await loginAs(playerContext, 'player');
    let sheet = await openDocumentSheet(player, uuid);
    await switchToEdit(player, sheet);
    let input = familiarInput(player, sheet, path);
    await expect(input).toHaveValue('8');
    await dismissOverlays(player);
    await input.fill('9');
    await player.keyboard.press('Tab');

    await expect.poll(() => readSavedFormula(page, uuid, path)).toEqual({ source: '17', mask: '9' });
    await closeAllSheets(player);
    sheet = await openDocumentSheet(player, uuid);
    await switchToEdit(player, sheet);
    input = familiarInput(player, sheet, path);
    await expect(input).toHaveValue('9');
  });

  test('player saves a masked item name without changing its true formula', async ({ page }) => {
    await gotoGame(page);
    const path = 'system.nameFormula';
    const uuid = await createItem(page, 'weapon', {
      name: 'True Sword',
      ownership: { default: 3 },
      system: { nameFormula: { formula: 'True Sword', expectedType: 'string' } },
    });
    await createActiveEffect(page, uuid, {
      name: 'Masked name',
      type: 'secret',
      system: { changes: [{ key: 'name', value: 'Unknown Sword', type: 'mask', target: 'item', priority: 10, phase: 'initial' }] },
    });

    const player = await loginAs(playerContext, 'player');
    let sheet = await openDocumentSheet(player, uuid);
    await switchToEdit(player, sheet);
    let input = familiarInput(player, sheet, path);
    await expect(input).toHaveValue('Unknown Sword');
    await dismissOverlays(player);
    await input.fill('My Sword');
    await player.keyboard.press('Tab');

    await expect.poll(() => readSavedFormula(page, uuid, path)).toEqual({ source: 'True Sword', mask: 'My Sword' });
    await closeAllSheets(player);
    sheet = await openDocumentSheet(player, uuid);
    await switchToEdit(player, sheet);
    input = familiarInput(player, sheet, path);
    await expect(input).toHaveValue('My Sword');
    await input.fill('');
    await player.keyboard.press('Tab');
    await expect.poll(() => readSavedFormula(page, uuid, path)).toEqual({ source: 'True Sword', mask: '' });
    await closeAllSheets(player);
    sheet = await openDocumentSheet(player, uuid);
    await switchToEdit(player, sheet);
    await expect(familiarInput(player, sheet, path)).toHaveValue('');
  });
});
