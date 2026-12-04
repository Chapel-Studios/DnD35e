import { expect, test } from '@playwright/test';

import { activateScene, controlToken, deleteTokens, getTokenPosition, panToPoint, placeToken, releaseAllTokens } from './helpers/canvas.mjs';
import {
  createCombatForTokens,
  getCombatantActionEconomy,
  nextCombatTurn,
  startCombat,
} from './helpers/combat.mjs';
import { clearWorld, createActiveEffect, createActor, updateDocument } from './helpers/documents.mjs';
import { gotoGame, loginAs } from './helpers/session.mjs';
import { closeAllSheets } from './helpers/sheets.mjs';
import { openTokenHud } from './helpers/tokenHud.mjs';
import { dismissOverlays, openChatLog } from './helpers/ui.mjs';

const ACTION_ID = 'FixAttack0000001';

let sceneId: string;
let sceneName: string;
let combatId: string | null = null;
const tokenIds: string[] = [];

async function createFighter (
  page: import('@playwright/test').Page,
  name: string,
  disposition: number,
  x: number,
  y = 600
): Promise<{ actorUuid: string; tokenId: string; tokenUuid: string }> {
  const actorUuid = await createActor(page, 'character', {
    name,
    system: {
      abilities: { str: { score: 10 } },
      hp: { current: 20, max: 20, temp: 0, nonlethal: 0 },
    },
    prototypeToken: { disposition, actorLink: true },
    items: [{
      name: `${name} weapon`,
      type: 'weapon',
      system: {
        isCarried: true,
        equippedSlotIds: ['mainHand'],
        weaponSubtype: 'oneHanded',
        actions: [{
          _id: ACTION_ID,
          type: 'melee_weapon_attack',
          isTopLevel: true,
          isSystemCreated: false,
          requiresEquipped: true,
          canBeUsedAsAoO: true,
          name: { formula: 'Correction Attack', expectedType: 'string' },
          attackFormula: { formula: '100', expectedType: 'rollFormula' },
          damageFormula: { formula: '4', expectedType: 'rollFormula' },
          reachLength: 2,
          properties: [],
        }],
      },
    }],
  });
  await createActiveEffect(page, actorUuid, {
    name: 'Correction test maximum HP',
    type: 'general',
    system: {
      target: 'actor',
      changes: [{ key: 'system.hp.max', type: 'override', value: '20', phase: 'post', priority: 100, target: 'actor' }],
    },
  });
  await expect.poll(() => page.evaluate(async (uuid) => {
    const actor = await (globalThis as any).fromUuid(uuid);
    return actor.system.hp.max;
  }, actorUuid)).toBe(20);
  const tokenId = await placeToken(page, actorUuid, { x, y });
  tokenIds.push(tokenId);
  return { actorUuid, tokenId, tokenUuid: `Scene.${sceneId}.Token.${tokenId}` };
}

async function selectTarget (page: import('@playwright/test').Page, tokenId: string): Promise<void> {
  await page.evaluate((id) => {
    const token = (globalThis as any).canvas.tokens.get(id);
    if (!token) throw new Error(`Missing target token ${id}`);
    token.setTarget(true, { releaseOthers: true });
  }, tokenId);
}

async function waitForAttackMessage (page: import('@playwright/test').Page, tokenUuid: string): Promise<string> {
  let messageId: string | null = null;
  await expect.poll(async () => {
    messageId = await page.evaluate((uuid) => {
      const messages = (globalThis as any).game.messages.contents;
      const message = messages.filter((entry: any) =>
        entry.getFlag('srd35e', 'attackCard')?.attackerTokenUuid === uuid).at(-1);
      return message?.id ?? null;
    }, tokenUuid);
    return messageId;
  }).not.toBeNull();
  return messageId!;
}

async function attackFromHud (
  page: import('@playwright/test').Page,
  attackerTokenId: string,
  targetTokenId: string,
  options: { verifyHighGround?: boolean; criticalThreat?: boolean } = {}
): Promise<string> {
  await selectTarget(page, targetTokenId);
  await panToPoint(page, await getTokenPosition(page, attackerTokenId));
  await controlToken(page, attackerTokenId);
  await openTokenHud(page, attackerTokenId);
  const hud = page.locator('#token-hud');
  await hud.waitFor({ state: 'visible' });
  const palette = hud.locator('.palette-list[data-palette="weaponAttacks"]');
  if (!(await palette.isVisible())) {
    await hud.locator('[data-action="togglePalette"][data-palette="weaponAttacks"]').click();
  }
  const attackEntry = palette.locator(`[data-action="attackAction"][data-action-id="${ACTION_ID}"]`);
  await expect(attackEntry).toHaveAttribute('data-enabled', 'true');
  await attackEntry.click();

  const attackDialog = page.locator('.weapon-attack-roll-dialog');
  await expect(attackDialog).toBeVisible();
  if (options.verifyHighGround) {
    await expect(attackDialog.locator('[data-modifier-id="highGround"] input')).toBeChecked();
  }
  await dismissOverlays(page);
  if (options.criticalThreat) {
    await page.evaluate(() => {
      const g = globalThis as any;
      g.__attackCorrectionRandomUniform = g.CONFIG.Dice.randomUniform;
      g.CONFIG.Dice.randomUniform = () => 0.01;
    });
  }
  try {
    await attackDialog.locator('.roll-btn').click();
    return await waitForAttackMessage(page, `Scene.${sceneId}.Token.${attackerTokenId}`);
  } finally {
    if (options.criticalThreat) {
      await page.evaluate(() => {
        const g = globalThis as any;
        g.CONFIG.Dice.randomUniform = g.__attackCorrectionRandomUniform;
        delete g.__attackCorrectionRandomUniform;
      });
    }
  }
}

async function readAttackRollSnapshot (page: import('@playwright/test').Page, messageId: string): Promise<any> {
  return page.evaluate((id) => {
    const message = (globalThis as any).game.messages.get(id);
    if (!message) throw new Error('Missing attack message');
    const flags = message.getFlag('srd35e', 'attackCard');
    return {
      rolls: message.rolls.map((roll: any) => roll.toJSON()),
      naturalResults: message.rolls.map((roll: any) => roll.naturalResult),
      totals: message.rolls.map((roll: any) => roll.total),
      critConfirmTotal: flags.critConfirmTotal,
      modifierList: flags.modifierList,
    };
  }, messageId);
}

async function resolveAttack (
  page: import('@playwright/test').Page,
  attackMessageId: string,
  targetActorUuid: string
): Promise<string> {
  const previousCount = await page.evaluate(() => (globalThis as any).game.messages.contents
    .filter((message: any) => !!message.getFlag('srd35e', 'resolutionCard')).length);
  const attackCard = page.locator(`#chat [data-message-id="${attackMessageId}"]`);
  await attackCard.locator(`[data-action="apply-attack"][data-target-uuid="${targetActorUuid}"]`).click();

  const defenseDialog = page.locator('.roll-defense-roll-dialog');
  await expect(defenseDialog).toBeVisible();
  await dismissOverlays(page);
  await defenseDialog.locator('.form-group.full .multi-option-toggle button').nth(2).click();
  await defenseDialog.locator('.roll-btn').click();

  let resolutionMessageId: string | null = null;
  await expect.poll(async () => {
    resolutionMessageId = await page.evaluate((count) => {
      const messages = (globalThis as any).game.messages.contents
        .filter((message: any) => !!message.getFlag('srd35e', 'resolutionCard'));
      return messages.length > count ? messages[messages.length - 1].id : null;
    }, previousCount);
    return resolutionMessageId;
  }).not.toBeNull();
  return resolutionMessageId!;
}

async function applyDamage (page: import('@playwright/test').Page, resolutionMessageId: string): Promise<number> {
  const before = await latestFlags(page, resolutionMessageId, 'resolutionCard');
  expect(before.hit).toBe(true);
  expect(before.appliedAmount).toBeGreaterThan(0);
  await page.locator(`#chat [data-message-id="${resolutionMessageId}"] [data-action="apply-damage"]`).click();
  await expect.poll(() => latestFlags(page, resolutionMessageId, 'resolutionCard')).toMatchObject({ applied: true });
  return before.appliedAmount as number;
}

async function readHp (page: import('@playwright/test').Page, actorUuid: string): Promise<number> {
  return page.evaluate(async (uuid) => {
    const actor = await (globalThis as any).fromUuid(uuid);
    return actor.system.hp.current as number;
  }, actorUuid);
}

async function latestFlags (
  page: import('@playwright/test').Page,
  messageId: string,
  key: 'attackCard' | 'resolutionCard'
): Promise<any> {
  return page.evaluate(({ messageId, key }) => {
    const message = (globalThis as any).game.messages.get(messageId);
    return message?.getFlag('srd35e', key) ?? null;
  }, { messageId, key });
}

async function createDetectedAoOCombat (
  page: import('@playwright/test').Page,
  provokerTokenId: string,
  reactorTokenId: string
): Promise<{ combatId: string; reactorCombatantId: string }> {
  return page.evaluate(async ({ sceneId, provokerTokenId, reactorTokenId }) => {
    const Combat = (globalThis as any).foundry.documents.Combat;
    const combat = await Combat.create(new Combat({
      scene: sceneId,
      active: true,
      round: 1,
      turn: 0,
      combatants: [
        { tokenId: provokerTokenId, initiative: 20 },
        { tokenId: reactorTokenId, initiative: 10 },
      ],
    }).toObject());
    if (!combat) throw new Error('Failed to create detected-AoO combat');
    const reactor = combat.combatants.find((combatant: any) => combatant.tokenId === reactorTokenId);
    if (!reactor) throw new Error('Missing AoO reactor combatant');
    await reactor.setFlag('srd35e', 'actionEconomy.actions.aoo', 2);
    return { combatId: combat.id as string, reactorCombatantId: reactor.id as string };
  }, { sceneId, provokerTokenId, reactorTokenId });
}

test.beforeEach(async ({ page }) => {
  await gotoGame(page);
  await page.setViewportSize({ width: 1366, height: 850 });
  await activateScene(page, 'Test Scene');
  sceneName = `Attack correction ${Date.now()}`;
  sceneId = await page.evaluate(async (name) => {
    const foundryApi = (globalThis as any).foundry;
    const scene = await foundryApi.documents.Scene.create(new foundryApi.documents.Scene({
      name,
      width: 2000,
      height: 2000,
      padding: 0,
      grid: { type: 1, size: 100, distance: 5 },
      tokenVision: false,
    }).toObject());
    if (!scene) throw new Error('Failed to create attack-correction scene');
    return scene.id as string;
  }, sceneName);
  await activateScene(page, sceneName);
  await panToPoint(page, { x: 500, y: 650 });
  await openChatLog(page);
});

test.afterEach(async ({ page }) => {
  await closeAllSheets(page).catch(() => {});
  await releaseAllTokens(page).catch(() => {});
  if (combatId) {
    await page.evaluate(async (id) => {
      const combat = (globalThis as any).game.combats.get(id);
      if (!combat) return;
      await combat.unsetFlag('srd35e', 'bonusRounds');
      await combat.unsetFlag('srd35e', 'aooProvocations');
      await combat.delete();
    }, combatId).catch(() => {});
    combatId = null;
  }
  await deleteTokens(page, tokenIds).catch(() => {});
  tokenIds.length = 0;
  await activateScene(page, 'Test Scene').catch(() => {});
  await page.evaluate(async (id) => { await (globalThis as any).game.scenes.get(id)?.delete(); }, sceneId).catch(() => {});
  await clearWorld(page).catch(() => {});
});

test('GM undoes applied damage and attack cost, retargets the retained attack card, and resolves it again', async ({ page }) => {
  test.slow();
  const attacker = await createFighter(page, 'Correction attacker', 1, 400);
  const firstTarget = await createFighter(page, 'First correction target', -1, 500);
  const secondTarget = await createFighter(page, 'Second correction target', -1, 400, 700);
  await updateDocument(page, attacker.tokenUuid, { elevation: 10 });
  const combat = await createCombatForTokens(page, sceneId, [attacker.tokenId, firstTarget.tokenId, secondTarget.tokenId]);
  combatId = combat.combatId;
  await page.evaluate(async ({ combatId, combatantIds }) => {
    const encounter = (globalThis as any).game.combats.get(combatId);
    await encounter.updateEmbeddedDocuments('Combatant', combatantIds.map((id: string, index: number) => ({
      _id: id,
      initiative: [30, 20, 10][index],
    })));
  }, combat);
  await startCombat(page);
  await expect.poll(() => page.evaluate(() => (globalThis as any).game.combat.combatants
    .get((globalThis as any).game.combat.turns[(globalThis as any).game.combat.turn]?.id)?.tokenId))
    .toBe(attacker.tokenId);

  const attackerEconomy = () => getCombatantActionEconomy(page, combatId!, combat.combatantIds[0]);
  const attackMessageId = await attackFromHud(page, attacker.tokenId, firstTarget.tokenId, {
    verifyHighGround: true,
    criticalThreat: true,
  });
  await expect.poll(() => readAttackRollSnapshot(page, attackMessageId)).toMatchObject({
    naturalResults: [20, 20],
    modifierList: expect.arrayContaining([expect.objectContaining({ id: 'highGround', value: 1 })]),
  });
  const originalRolls = await readAttackRollSnapshot(page, attackMessageId);
  expect(originalRolls.rolls).toHaveLength(2);
  expect(originalRolls.critConfirmTotal).toBe(originalRolls.totals[1]);
  await expect.poll(attackerEconomy).toMatchObject({ actions: { standard: 0 } });
  await expect.poll(() => latestFlags(page, attackMessageId, 'attackCard')).toMatchObject({
    actionEconomySpent: { standardActionSpent: true },
  });
  const attackCard = page.locator(`#chat [data-message-id="${attackMessageId}"]`);
  const resolutionMessageId = await resolveAttack(page, attackMessageId, firstTarget.actorUuid);
  const resolutionCard = page.locator(`#chat [data-message-id="${resolutionMessageId}"]`);
  const firstDamage = await applyDamage(page, resolutionMessageId);
  await expect.poll(() => readHp(page, firstTarget.actorUuid)).toBe(20 - firstDamage);

  await expect(resolutionCard.locator('[data-action="undo-resolution"]')).toBeVisible();
  await resolutionCard.locator('[data-action="undo-resolution"]').click();
  await expect.poll(() => latestFlags(page, resolutionMessageId, 'resolutionCard')).toMatchObject({ undone: true });
  await expect.poll(() => readHp(page, firstTarget.actorUuid)).toBe(20);
  await expect.poll(attackerEconomy).toMatchObject({ actions: { standard: 1 } });
  await expect(attackCard).toBeVisible();
  await expect(resolutionCard).toBeVisible();
  await expect.poll(() => readAttackRollSnapshot(page, attackMessageId)).toEqual(originalRolls);

  await updateDocument(page, attacker.tokenUuid, { elevation: 0 });
  await selectTarget(page, secondTarget.tokenId);
  await attackCard.locator('[data-action="retarget"]').click();
  await expect.poll(() => latestFlags(page, attackMessageId, 'attackCard')).toMatchObject({
    targets: [{ actorUuid: secondTarget.actorUuid, tokenUuid: secondTarget.tokenUuid }],
  });
  await expect.poll(() => readAttackRollSnapshot(page, attackMessageId)).toEqual(originalRolls);
  const redoResolutionId = await resolveAttack(page, attackMessageId, secondTarget.actorUuid);
  const redoDamage = await applyDamage(page, redoResolutionId);
  await expect.poll(() => readHp(page, secondTarget.actorUuid)).toBe(20 - redoDamage);
  await expect.poll(attackerEconomy).toMatchObject({ actions: { standard: 0 } });
  await expect.poll(() => readAttackRollSnapshot(page, attackMessageId)).toEqual(originalRolls);
  await expect(page.locator(`#chat [data-message-id="${attackMessageId}"]`)).toBeVisible();
  await expect(page.locator(`#chat [data-message-id="${resolutionMessageId}"]`)).toBeVisible();
});

test('player retargets their ordinary attack through the active GM', async ({ page, browser }) => {
  test.slow();
  const attacker = await createFighter(page, 'Player retarget attacker', 1, 400);
  const firstTarget = await createFighter(page, 'Player first target', -1, 500);
  const secondTarget = await createFighter(page, 'Player second target', -1, 400, 700);
  const playerId = await page.evaluate(() => {
    const player = (globalThis as any).game.users.find((user: any) => user.name?.toLowerCase() === 'player');
    if (!player) throw new Error('Missing player fixture user');
    return player.id as string;
  });
  await updateDocument(page, attacker.actorUuid, { [`ownership.${playerId}`]: 3 });
  const attackMessageId = await attackFromHud(page, attacker.tokenId, firstTarget.tokenId);
  const playerContext = await browser.newContext({ storageState: undefined });
  try {
    const playerPage = await loginAs(playerContext, 'player');
    await expect.poll(() => playerPage.evaluate((id) => (globalThis as any).canvas.tokens.get(id)?.document.uuid, secondTarget.tokenId))
      .toBe(secondTarget.tokenUuid);
    await openChatLog(playerPage);
    await selectTarget(playerPage, secondTarget.tokenId);
    const attackCard = playerPage.locator(`#chat [data-message-id="${attackMessageId}"]`);
    await expect(attackCard.locator('[data-action="retarget"]')).toBeVisible();
    await attackCard.locator('[data-action="retarget"]').click();
    await expect.poll(() => latestFlags(page, attackMessageId, 'attackCard')).toMatchObject({
      targets: [{ actorUuid: secondTarget.actorUuid, tokenUuid: secondTarget.tokenUuid }],
    });
    await resolveAttack(page, attackMessageId, secondTarget.actorUuid);
  } finally {
    await playerContext.close();
  }
});

for (const endReaction of [false, true]) {
  test(`GM corrects a detected AoO ${endReaction ? 'after its reaction ends' : 'during its reaction'} and re-spends the opportunity`, async ({ page, browser }) => {
    test.setTimeout(360_000);
    const provoker = await createFighter(page, 'AoO correction target', 1, 500);
    const reactor = await createFighter(page, 'AoO correction reactor', -1, 400);
    const replacement = await createFighter(page, 'AoO replacement target', 1, 1000, 700);
    const playerId = await page.evaluate(() => {
      const player = (globalThis as any).game.users.find((user: any) => user.name?.toLowerCase() === 'player');
      if (!player) throw new Error('Missing player fixture user');
      return player.id as string;
    });
    await updateDocument(page, reactor.actorUuid, { [`ownership.${playerId}`]: 3 });
    await createActiveEffect(page, reactor.actorUuid, {
      name: 'AoO correction capacity',
      type: 'general',
      system: {
        target: 'actor',
        changes: [
          { key: 'system.bab', type: 'override', value: '6', phase: 'post', priority: 100, target: 'actor' },
          { key: 'system.aooCount', type: 'override', value: '2', phase: 'post', priority: 100, target: 'actor' },
        ],
      },
    });
    const encounter = await createDetectedAoOCombat(page, provoker.tokenId, reactor.tokenId);
    combatId = encounter.combatId;
    await page.evaluate(() => (globalThis as any).game.togglePause(false, true));
    await page.evaluate(async ({ tokenUuid }) => {
      const token = await (globalThis as any).fromUuid(tokenUuid);
      if (!token || !await token.move({ x: 700, y: 600, action: 'walk' })) {
        throw new Error('Failed to record the detected AoO movement');
      }
    }, { tokenUuid: provoker.tokenUuid });

    const movementCard = page.locator('#chat .aoo-card');
    await expect(movementCard).toHaveCount(1);
    const reactionId = await movementCard.getAttribute('data-round-id');
    expect(reactionId).toBeTruthy();
    const readEncounter = () => page.evaluate(({ id, reactionId }) => {
      const combat = (globalThis as any).game.combats.get(id);
      if (!combat) throw new Error('Missing AoO correction combat');
      const rounds = combat.getFlag('srd35e', 'bonusRounds') ?? [];
      return {
        round: combat.round,
        turn: combat.turn,
        tokenId: combat.turns[combat.turn]?.tokenId,
        reactionStatus: rounds.find((round: any) => round.id === reactionId)?.status ?? null,
        activeReactions: rounds.filter((round: any) => round.status === 'active').length,
      };
    }, { id: combatId!, reactionId });
    const triggeringTurn = await readEncounter();
    expect(triggeringTurn).toMatchObject({ round: 1, turn: 0, tokenId: provoker.tokenId });
    await movementCard.locator(`[data-combatant-id="${encounter.reactorCombatantId}"] [data-action="aoo-opt-in"]`).click();
    await movementCard.locator('[data-action="aoo-start"]').click();
    await expect(movementCard.locator('[data-action="aoo-start"]')).toHaveCount(0);
    await expect.poll(readEncounter).toMatchObject({ reactionStatus: 'active', activeReactions: 1 });
    await panToPoint(page, { x: 500, y: 650 });
    await controlToken(page, reactor.tokenId);
    await openTokenHud(page, reactor.tokenId);
    const hud = page.locator('#token-hud');
    await hud.waitFor({ state: 'visible' });
    const aooPalette = hud.locator('.palette-list[data-palette="aooAttacks"]');
    if (!(await aooPalette.isVisible())) {
      await hud.locator('[data-action="togglePalette"][data-palette="aooAttacks"]').click();
    }
    const aooEntry = aooPalette.locator(`[data-action="aooAttackAction"][data-action-id="${ACTION_ID}"]`);
    await expect(aooEntry).toHaveAttribute('data-enabled', 'true');
    await aooEntry.click();
    const attackDialog = page.locator('.weapon-attack-roll-dialog');
    await expect(attackDialog).toBeVisible();
    await dismissOverlays(page);
    await attackDialog.locator('.roll-btn').click();
    const attackMessageId = await waitForAttackMessage(page, reactor.tokenUuid);
    const attackCard = page.locator(`#chat [data-message-id="${attackMessageId}"]`);

    const reactorEconomy = () => getCombatantActionEconomy(page, combatId!, encounter.reactorCombatantId);
    await expect.poll(reactorEconomy).toMatchObject({ actions: { aoo: 1 } });
    await expect.poll(() => latestFlags(page, attackMessageId, 'attackCard')).toMatchObject({
      bonusSettlement: { isAoO: true, status: 'settled' },
      targets: [{ actorUuid: provoker.actorUuid, tokenUuid: provoker.tokenUuid }],
    });
    const opportunity = await page.evaluate(({ combatId, messageId, replacementUuid }) => {
      const combat = (globalThis as any).game.combats.get(combatId);
      const receipt = combat.getFlag('srd35e', `bonusAttackReceipts.${messageId}`);
      const replacementToken = (globalThis as any).fromUuidSync(replacementUuid);
      return {
        opportunity: receipt?.aoo?.opportunity,
        replacementPosition: { x: replacementToken?.x, y: replacementToken?.y },
      };
    }, { combatId, messageId: attackMessageId, replacementUuid: replacement.tokenUuid });
    expect(opportunity).toMatchObject({
      opportunity: { position: { x: 500, y: 600 }, reactorPosition: { x: 400, y: 600 } },
      replacementPosition: { x: 1000, y: 700 },
    });
    const firstResolutionId = await resolveAttack(page, attackMessageId, provoker.actorUuid);
    const firstResolutionCard = page.locator(`#chat [data-message-id="${firstResolutionId}"]`);
    const firstDamage = await applyDamage(page, firstResolutionId);
    await expect.poll(() => readHp(page, provoker.actorUuid)).toBe(20 - firstDamage);
    if (endReaction) {
      await page.evaluate(() => { (globalThis as any).ui.sidebar.changeTab('combat', 'primary'); (globalThis as any).ui.sidebar.expand(); });
      await page.locator('#combat [data-action="endBonusRound"]').click();
      await expect.poll(readEncounter).toMatchObject({
        round: triggeringTurn.round,
        turn: triggeringTurn.turn,
        tokenId: provoker.tokenId,
        reactionStatus: 'completed',
        activeReactions: 0,
      });
      await openChatLog(page);
    }
    await expect(firstResolutionCard.locator('[data-action="undo-resolution"]')).toBeVisible();
    await firstResolutionCard.locator('[data-action="undo-resolution"]').click();
    await expect.poll(() => latestFlags(page, firstResolutionId, 'resolutionCard'), { timeout: 60_000 }).toMatchObject({ undone: true });
    await expect.poll(() => readHp(page, provoker.actorUuid)).toBe(20);
    await expect.poll(reactorEconomy).toMatchObject({ actions: { aoo: 2 } });

    const playerContext = await browser.newContext({ storageState: undefined });
    try {
      const playerPage = await loginAs(playerContext, 'player');
      await expect.poll(() => playerPage.evaluate(async (uuid) => {
        const actor = await (globalThis as any).fromUuid(uuid);
        return { isGM: (globalThis as any).game.user.isGM, isOwner: actor?.isOwner === true };
      }, reactor.actorUuid)).toEqual({ isGM: false, isOwner: true });
      await openChatLog(playerPage);
      const playerAttackCard = playerPage.locator(`#chat [data-message-id="${attackMessageId}"]`);
      await expect(playerAttackCard).toBeVisible();
      await expect(playerAttackCard.locator('[data-action="retarget"]')).toHaveCount(0);
    } finally {
      await playerContext.close();
    }
    await expect(attackCard.locator('[data-action="retarget"]')).toBeVisible();
    // The replacement was outside the reactor's reach at the recorded opportunity.
    await updateDocument(page, replacement.tokenUuid, { x: 400, y: 700 });
    await selectTarget(page, replacement.tokenId);
    await attackCard.locator('[data-action="retarget"]').click();
    await expect.poll(() => latestFlags(page, attackMessageId, 'attackCard')).toMatchObject({
      targets: [{ actorUuid: replacement.actorUuid, tokenUuid: replacement.tokenUuid }],
    });
    const redoResolutionId = await resolveAttack(page, attackMessageId, replacement.actorUuid);
    const redoDamage = await applyDamage(page, redoResolutionId);
    await expect.poll(() => readHp(page, replacement.actorUuid)).toBe(20 - redoDamage);
    expect(await readHp(page, provoker.actorUuid)).toBe(20);
    await expect.poll(reactorEconomy).toMatchObject({ actions: { aoo: 1 } });
    const redoTarget = await page.evaluate((messageId) => {
      const flags = (globalThis as any).game.messages.get(messageId).getFlag('srd35e', 'resolutionCard');
      const token = (globalThis as any).fromUuidSync(flags.targetTokenUuid);
      return { actorUuid: flags.targetUuid, tokenUuid: flags.targetTokenUuid, x: token?.x, y: token?.y };
    }, redoResolutionId);
    expect(redoTarget).toEqual({ actorUuid: replacement.actorUuid, tokenUuid: replacement.tokenUuid, x: 400, y: 700 });
    if (endReaction) {
      expect(await readEncounter()).toMatchObject({
        round: triggeringTurn.round,
        turn: triggeringTurn.turn,
        tokenId: provoker.tokenId,
        reactionStatus: 'completed',
        activeReactions: 0,
      });
    }
    await expect(attackCard).toBeVisible();
    await expect(firstResolutionCard).toBeVisible();
  });
}

test('Undo after the attacker starts a later turn restores damage without refunding that turn, then replay spends its attack', async ({ page }) => {
  test.slow();
  const attacker = await createFighter(page, 'Later-turn attacker', 1, 400);
  const target = await createFighter(page, 'Later-turn target', -1, 500);
  const combat = await createCombatForTokens(page, sceneId, [attacker.tokenId, target.tokenId]);
  combatId = combat.combatId;
  await page.evaluate(async ({ combatId, combatantIds }) => {
    const encounter = (globalThis as any).game.combats.get(combatId);
    await encounter.updateEmbeddedDocuments('Combatant', combatantIds.map((id: string, index: number) => ({
      _id: id,
      initiative: index === 0 ? 20 : 10,
    })));
  }, combat);
  await startCombat(page);
  await expect.poll(() => page.evaluate(() => (globalThis as any).game.combat.combatants
    .get((globalThis as any).game.combat.turns[(globalThis as any).game.combat.turn]?.id)?.tokenId))
    .toBe(attacker.tokenId);

  const attackerEconomy = () => getCombatantActionEconomy(page, combatId!, combat.combatantIds[0]);
  const attackMessageId = await attackFromHud(page, attacker.tokenId, target.tokenId);
  await expect.poll(attackerEconomy).toMatchObject({ actions: { standard: 0 } });
  await expect.poll(() => latestFlags(page, attackMessageId, 'attackCard')).toMatchObject({
    actionEconomySpent: { standardActionSpent: true },
  });
  const resolutionMessageId = await resolveAttack(page, attackMessageId, target.actorUuid);
  const resolutionCard = page.locator(`#chat [data-message-id="${resolutionMessageId}"]`);
  const damage = await applyDamage(page, resolutionMessageId);
  await expect.poll(() => readHp(page, target.actorUuid)).toBe(20 - damage);

  await nextCombatTurn(page);
  await nextCombatTurn(page);
  await expect.poll(() => page.evaluate(() => (globalThis as any).game.combat.combatants
    .get((globalThis as any).game.combat.turns[(globalThis as any).game.combat.turn]?.id)?.tokenId))
    .toBe(attacker.tokenId);
  await expect.poll(attackerEconomy).toMatchObject({ actions: { standard: 1 } });
  const newTurnEconomy = await attackerEconomy();
  expect(newTurnEconomy.actions.standard).toBe(1);

  await resolutionCard.locator('[data-action="undo-resolution"]').click();
  await expect.poll(() => latestFlags(page, resolutionMessageId, 'resolutionCard')).toMatchObject({ undone: true });
  await expect.poll(() => readHp(page, target.actorUuid)).toBe(20);
  expect(await attackerEconomy()).toEqual(newTurnEconomy);
  await expect(page.locator(`#chat [data-message-id="${attackMessageId}"]`)).toBeVisible();
  await expect(resolutionCard).toBeVisible();

  const replayResolutionId = await resolveAttack(page, attackMessageId, target.actorUuid);
  const replayDamage = await applyDamage(page, replayResolutionId);
  await expect.poll(() => readHp(page, target.actorUuid)).toBe(20 - replayDamage);
  await expect.poll(attackerEconomy).toMatchObject({ actions: { standard: 0 } });
  await expect(page.locator(`#chat [data-message-id="${attackMessageId}"]`)).toBeVisible();
  await expect(resolutionCard).toBeVisible();
});
