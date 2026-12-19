import type { Creature } from '@actors/creature/Creature.mjs';
import type { AoOProvocation } from '@documents/combat/aoo/provocations.mjs';
import type { BonusAttackReceipt } from '@documents/combat/bonusAttackReceipt.mjs';
import type { BonusRound } from '@documents/combat/bonusRounds.mjs';
import type { BonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import type { TokenDocumentSrd35e } from '@documents/scene/tokenDocument/TokenDocumentSrd35e.mjs';
import type { Weapon } from '@items/physical/weapon/Weapon.mjs';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';

import {
  activateScene, controlToken, getSquareBadgeData, panToPoint, placeToken, releaseAllTokens,
} from './helpers/canvas.mjs';
import { createCombatForTokens, getCombatantActionEconomy } from './helpers/combat.mjs';
import { clearWorld, createActiveEffect, createActor, updateDocument } from './helpers/documents.mjs';
import { gotoGame, loginAs } from './helpers/session.mjs';
import { getSystemSetting, setSystemSetting } from './helpers/setSystemSetting.mjs';
import { closeAllSheets, openDocumentSheet } from './helpers/sheets.mjs';
import { clickMovementAction, openTokenHud } from './helpers/tokenHud.mjs';
import { dismissOverlays, openChatLog } from './helpers/ui.mjs';

const ORANGE = 0xff9900;
const RED = 0xff3333;
const SCENE_NAME = 'Threat visualization test';
let sceneId: string;
let sceneName: string;
let combatId: string | undefined;
let originalDisplay: boolean;
let originalTiming: string;

async function createFighter(
  page: Page,
  disposition: number,
  x: number,
  options: { large?: boolean; reach?: boolean; playerId?: string } = {}
) {
  const actorUuid = await createActor(page, 'character', {
    name: `Threat fighter ${x}`,
    system: { size: options.large ? 'large' : 'medium' },
    prototypeToken: { disposition, actorLink: true },
    ownership: options.playerId ? { default: 0, [options.playerId]: 3 } : { default: 0 },
    items: [{
      name: 'Threat weapon', type: 'weapon',
      system: {
        isCarried: true, equippedSlotIds: ['mainHand'], weaponSubtype: 'oneHanded',
        actions: [{
          _id: 'ThreatAttack0001', type: 'melee_weapon_attack', isTopLevel: true,
          isSystemCreated: false, requiresEquipped: true,
          name: { formula: 'Threat attack', expectedType: 'string' },
          attackFormula: { formula: '0', expectedType: 'rollFormula' },
          damageFormula: { formula: '1d4', expectedType: 'rollFormula' },
          reachLength: options.large ? 4 : 2,
          properties: options.reach ? ['reach'] : [],
        }],
      },
    }],
  });
  const tokenId = await placeToken(page, actorUuid, { x, y: 600 });
  const weaponUuid = await page.evaluate(async uuid => {
    const actor = await fromUuid<Creature>(uuid);
    const weapon = actor?.items.getName('Threat weapon');
    if (!weapon) throw new Error('Missing threat fixture weapon');
    return weapon.uuid;
  }, actorUuid);
  return { actorUuid, tokenId, weaponUuid, tokenUuid: `Scene.${sceneId}.Token.${tokenId}` };
}

async function setActorCondition(page: Page, actorUuid: string, conditionId: string, active: boolean) {
  await page.evaluate(async ({ actorUuid, conditionId, active }) => {
    const actor = await fromUuid<Creature>(actorUuid);
    if (!actor) throw new Error(`Missing threat actor for condition "${conditionId}"`);
    await actor.toggleStatusEffect(conditionId, { active });
  }, { actorUuid, conditionId, active });
}

async function setConditionEffectDisabled(page: Page, actorUuid: string, conditionId: string, disabled: boolean) {
  await page.evaluate(async ({ actorUuid, conditionId, disabled }) => {
    const actor = await fromUuid<Creature>(actorUuid);
    const effect = actor?.effects.find(candidate => candidate.statuses.has(conditionId));
    if (!effect) throw new Error(`Missing condition effect "${conditionId}"`);
    await effect.update({ disabled });
  }, { actorUuid, conditionId, disabled });
}

async function createAoODetectionCombat(page: Page, tokens: { tokenId: string; initiative: number }[], turn = 0) {
  return page.evaluate(async ({ sceneId, tokens, turn }) => {
    const combat = await foundry.documents.Combat.create(new foundry.documents.Combat({
      scene: sceneId, active: true, round: 1, turn, combatants: tokens,
    }).toObject());
    if (!combat) throw new Error('Missing AoO detection combat');
    await combat.updateEmbeddedDocuments('Combatant', combat.combatants.map(combatant => ({
      _id: combatant.id, 'flags.srd35e.actionEconomy.actions.aoo': 1,
    })));
    game.togglePause(false, true);
    return {
      combatId: combat.id,
      combatantIds: tokens.map(({ tokenId }) => combat.combatants.find(combatant => combatant.tokenId === tokenId)!.id),
    };
  }, { sceneId, tokens, turn });
}

async function readThreatDescriptions(page: Page) {
  return page.evaluate(() => ({
    available: game.i18n.localize('srd35e.COMBAT.ThreatenedSpaceAoOAvailable'),
    unavailable: game.i18n.localize('srd35e.COMBAT.ThreatenedSpaceAoOUnavailable'),
  }));
}

test.beforeEach(async ({ page }) => {
  await gotoGame(page);
  originalDisplay = await getSystemSetting<boolean>(page, 'threatened-show-squares');
  originalTiming = await getSystemSetting<string>(page, 'threatened-display-mode');
  await setSystemSetting(page, 'threatened-show-squares', true);
  sceneName = `${SCENE_NAME} ${Date.now()}`;
  sceneId = await page.evaluate(async name => {
    const scene = await foundry.documents.Scene.create(new foundry.documents.Scene({
      name, width: 2000, height: 2000, padding: 0,
      grid: { type: 1, size: 100, distance: 5 }, tokenVision: false,
    }).toObject());
    if (!scene) throw new Error('Missing threat test scene');
    return scene.id;
  }, sceneName);
  await activateScene(page, sceneName);
});

test.afterEach(async ({ page }) => {
  await closeAllSheets(page);
  await releaseAllTokens(page);
  if (combatId) {
    await page.evaluate(async id => {
      const combat = game.combats.get(id);
      if (!combat) return;
      await combat.unsetFlag('srd35e', 'bonusRounds');
      await combat.delete();
    }, combatId);
    combatId = undefined;
  }
  await activateScene(page, 'Test Scene');
  await page.evaluate(async id => { await game.scenes.get(id)?.delete(); }, sceneId);
  await setSystemSetting(page, 'threatened-show-squares', originalDisplay);
  await setSystemSetting(page, 'threatened-display-mode', originalTiming);
  await clearWorld(page);
});

test('GM selects multiple sides and the overlay follows equipment, disposition, settings and release', async ({ page }) => {
  await setSystemSetting(page, 'threatened-display-mode', 'onSelection');
  const friendly = await createFighter(page, 1, 200);
  const hostile = await createFighter(page, -1, 600);
  const read = () => getSquareBadgeData(page);
  const readIndexedAttack = () => page.evaluate(async ({ actorUuid, weaponUuid }) => {
    const actor = await fromUuid<Creature>(actorUuid);
    if (!actor) throw new Error('Missing threat actor');
    return Object.values(actor.system.actions).find(action => action.itemUuid === weaponUuid) ?? null;
  }, hostile);
  await expect.poll(readIndexedAttack).toMatchObject({
    itemUuid: hostile.weaponUuid, type: 'melee_weapon_attack', name: 'Threat attack',
    isTopLevel: true, canBeUsedAsAoO: true, wieldedHand: 'mainHand',
  });
  await controlToken(page, friendly.tokenId);
  // 8, not 9: hostile's own occupied square is excluded from its 3x3 threat ring (friendly is far away, not adjacent).
  await expect.poll(async () => (await read()).positions).toHaveLength(8);
  expect((await read()).positions).toContain('700,600');
  expect((await read()).colors).toEqual([ORANGE]);

  await updateDocument(page, hostile.weaponUuid, { 'system.equippedSlotIds': [] });
  await expect.poll(readIndexedAttack).toBeNull();
  await expect.poll(async () => (await read()).positions).toEqual([]);
  await updateDocument(page, hostile.weaponUuid, { 'system.equippedSlotIds': ['mainHand'] });
  await expect.poll(readIndexedAttack).toMatchObject({ wieldedHand: 'mainHand', canBeUsedAsAoO: true });
  await expect.poll(async () => (await read()).positions).toHaveLength(8);

  await page.evaluate(id => canvas.tokens.get(id)?.control({ releaseOthers: false }), hostile.tokenId);
  // 16, not 18: both tokens are selected, so each excludes its own occupied square from its own ring (8 + 8, no overlap).
  await expect.poll(async () => (await read()).positions).toHaveLength(16);
  await controlToken(page, friendly.tokenId);
  await updateDocument(page, hostile.tokenUuid, { disposition: 0 });
  await expect.poll(async () => (await read()).positions).toEqual([]);
  await updateDocument(page, hostile.tokenUuid, { disposition: -1 });
  await expect.poll(async () => (await read()).positions).toHaveLength(8);

  await setSystemSetting(page, 'threatened-show-squares', false);
  await expect.poll(async () => (await read()).positions).toEqual([]);
  await setSystemSetting(page, 'threatened-show-squares', true);
  await expect.poll(async () => (await read()).positions).toHaveLength(8);
  await releaseAllTokens(page);
  await expect.poll(async () => (await read()).positions).toEqual([]);
});

test('GM sees a Large reach weapon threaten from its favorable footprint edge without filling its dead zone', async ({ page }) => {
  await setSystemSetting(page, 'threatened-display-mode', 'onSelection');
  const friendly = await createFighter(page, 1, 200);
  const hostile = await createFighter(page, -1, 600, { large: true, reach: true });
  await controlToken(page, friendly.tokenId);
  const read = () => getSquareBadgeData(page);
  await expect.poll(async () => (await read()).positions).toContain('1100,600');
  expect((await read()).positions).toContain('1000,600');
  expect((await read()).positions).not.toContain('900,600');
  expect((await read()).positions).not.toContain('1200,600');
  await page.evaluate(async uuid => {
    const weapon = await fromUuid<Weapon>(uuid);
    if (!weapon) throw new Error('Missing reach weapon');
    const actions = weapon.system.actions.map(action => ({
      ...action.toObject(), properties: [...action.properties, 'threatensAdjacent'],
    }));
    await weapon.update({ 'system.actions': actions });
  }, hostile.weaponUuid);
  await expect.poll(async () => (await read()).positions).toContain('900,600');
});

test('GM extends a protected step and records the original AoO position, then standing provokes without movement', async ({ page }) => {
  test.slow();
  await openChatLog(page);
  const mover = await createFighter(page, 1, 500);
  const early = await createFighter(page, -1, 400);
  const later = await createFighter(page, -1, 900);
  await updateDocument(page, early.tokenUuid, { 'flags.srd35e.displayEmittedThreat': false });
  await setSystemSetting(page, 'threatened-show-squares', false);
  combatId = (await createAoODetectionCombat(page, [
    { tokenId: early.tokenId, initiative: 20 }, { tokenId: mover.tokenId, initiative: 10 }, { tokenId: later.tokenId, initiative: 5 },
  ], 1)).combatId;
  const read = () => page.evaluate(id => {
    const combat = game.combats.get(id);
    if (!combat) throw new Error('Missing AoO detection combat');
    return (combat.getFlag('srd35e', 'aooProvocations') ?? []) as AoOProvocation[];
  }, combatId!);
  const move = (x: number) => page.evaluate(async ({ uuid, x }) => {
    const token = await fromUuid<TokenDocumentSrd35e>(uuid);
    if (!token) throw new Error('Missing AoO moving token');
    return token.move({ x, y: 600, action: 'walk' });
  }, { uuid: mover.tokenUuid, x });
  expect(await move(600)).toBe(true);
  await expect.poll(read).toMatchObject([{
    state: 'protected', opportunities: [{ tokenUuid: early.tokenUuid, position: { x: 500 } }],
  }]);
  await expect(page.locator('#chat .aoo-card')).toHaveCount(0);
  expect(await move(1000)).toBe(true);
  await expect.poll(read).toMatchObject([{
    state: 'pending', opportunities: [
      { tokenUuid: early.tokenUuid, pathIndex: 0, position: { x: 500 } },
      { tokenUuid: later.tokenUuid, pathIndex: 3, position: { x: 800 } },
    ],
  }]);
  const movementRecord = (await read())[0];
  expect(movementRecord.segments).toHaveLength(2);
  expect(movementRecord.opportunities).toHaveLength(2);
  const movementCard = page.locator('#chat .aoo-card').first();
  await expect(page.locator('#chat .aoo-card')).toHaveCount(1);
  const roundId = await movementCard.getAttribute('data-round-id');
  await movementCard.locator('[data-action="aoo-opt-in"]').first().click();
  await expect(movementCard.locator('li').first()).toHaveAttribute('data-selected', 'true');
  expect(await page.evaluate(() => game.combat!.combatants.contents.every(combatant =>
    combatant.getFlag('srd35e', 'actionEconomy.actions.aoo') === 1))).toBe(true);

  await setActorCondition(page, mover.actorUuid, 'prone', true);
  await panToPoint(page, { x: 1000, y: 600 });
  await controlToken(page, mover.tokenId);
  await openTokenHud(page, mover.tokenId);
  await clickMovementAction(page, 'standUp');
  await expect.poll(async () => (await read()).filter(record => record.kind === 'standUp')).toMatchObject([{
    state: 'pending', provokerTokenUuid: mover.tokenUuid,
    opportunities: [{ tokenUuid: later.tokenUuid, position: { x: 1000 } }],
  }]);
  await expect(page.locator('#chat .aoo-card')).toHaveCount(2);
  expect(await page.evaluate(() => game.messages.filter(message => !!message.getFlag('srd35e', 'aooCard'))
    .every(message => message.whisper.length === 0 && !message.blind))).toBe(true);
  const standingCard = page.locator('#chat .aoo-card').last();
  await standingCard.locator('[data-action="aoo-opt-in"]').click();
  await expect(standingCard.locator('li')).toHaveAttribute('data-selected', 'true');
  await page.locator('#chat [data-action="undo-prone-toggle"]').click();
  await expect.poll(async () => (await read()).find(record => record.kind === 'standUp')?.state).toBe('cancelled');
  await expect(standingCard.locator('[data-action="aoo-start"]')).toHaveCount(0);
  await page.reload();
  await gotoGame(page);
  await openChatLog(page);
  expect((await read())[0]).toEqual(movementRecord);
  expect((await read()).find(record => record.kind === 'standUp')?.state).toBe('cancelled');
  await expect(standingCard.locator('[data-action="aoo-opt-in"]')).toHaveCount(0);
  await expect(movementCard.locator('li').first()).toHaveAttribute('data-selected', 'true');
  await movementCard.locator('[data-action="aoo-start"]').click();
  await expect.poll(() => page.evaluate(() => {
    const combat = game.combat!;
    const rounds = combat.getFlag('srd35e', 'bonusRounds') as BonusRound[];
    return { active: rounds.find(round => round.status === 'active'), pending: rounds.filter(round => round.status === 'pending').length,
      round: combat.round, turn: combat.turn };
  })).toMatchObject({
    active: { id: roundId, participants: [{ grants: ['aoo'] }] }, pending: 1, round: 1, turn: 1,
  });
  await expect(movementCard.locator('[data-action="aoo-start"]')).toHaveCount(0);
});

test('Player opts into only their own public AoO opportunity and the GM starts that round', async ({ page, browser }) => {
  test.slow();
  await openChatLog(page);
  const playerId = await page.evaluate(() => {
    const player = game.users.find(user => !user.isGM);
    if (!player) throw new Error('Missing AoO owner test user');
    return player.id;
  });
  const mover = await createFighter(page, 1, 500);
  const reactor = await createFighter(page, -1, 400, { playerId });
  const otherReactor = await createFighter(page, -1, 600);
  const combat = await createAoODetectionCombat(page, [
    { tokenId: mover.tokenId, initiative: 20 }, { tokenId: reactor.tokenId, initiative: 10 },
    { tokenId: otherReactor.tokenId, initiative: 5 },
  ]);
  combatId = combat.combatId;
  await page.evaluate(async uuid => {
    const token = await fromUuid<TokenDocumentSrd35e>(uuid);
    if (!token || !await token.move({ x: 700, y: 600, action: 'walk' })) throw new Error('AoO fixture movement failed');
  }, mover.tokenUuid);
  await expect(page.locator('#chat .aoo-card')).toHaveCount(1);
  const context = await browser.newContext({ storageState: undefined });
  try {
    const playerPage = await loginAs(context, 'player');
    await openChatLog(playerPage);
    const card = playerPage.locator('#chat .aoo-card');
    await expect(card).toHaveCount(1);
    await expect(card.locator('[data-action="aoo-start"]')).toHaveCount(0);
    await expect(card.locator('li')).toHaveCount(2);
    await expect(card.locator(`[data-combatant-id="${combat.combatantIds[2]}"] [data-action="aoo-opt-in"]`)).toHaveCount(0);
    await card.locator('[data-action="aoo-opt-in"]').click();
    await expect(card.locator(`li[data-combatant-id="${combat.combatantIds[1]}"]`)).toHaveAttribute('data-selected', 'true');
    const gmCard = page.locator('#chat .aoo-card');
    await expect(gmCard.locator(`li[data-combatant-id="${combat.combatantIds[1]}"]`)).toHaveAttribute('data-selected', 'true');
    await gmCard.locator('[data-action="aoo-start"]').click();
    await expect.poll(() => page.evaluate(() => (game.combat!.getFlag('srd35e', 'bonusRounds') as BonusRound[])
      .find(round => round.status === 'active')?.participants.map(participant => participant.combatantId)))
      .toEqual([combat.combatantIds[1]]);
    await expect(card.locator('[data-action="aoo-opt-in"]')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('Movement drags share one opportunity and effect changes refresh the owner card', async ({ page, browser }) => {
  test.slow();
  await openChatLog(page);
  const playerId = await page.evaluate(() => {
    const player = game.users.find(user => !user.isGM);
    if (!player) throw new Error('Missing AoO owner test user');
    return player.id;
  });
  const mover = await createFighter(page, 1, 500);
  const reactor = await createFighter(page, -1, 400, { playerId });
  const combat = await createAoODetectionCombat(page, [
    { tokenId: mover.tokenId, initiative: 20 }, { tokenId: reactor.tokenId, initiative: 10 },
  ]);
  combatId = combat.combatId;
  const move = (x: number) => page.evaluate(async ({ uuid, x }) => {
    const token = await fromUuid<TokenDocumentSrd35e>(uuid);
    if (!token || !await token.move({ x, y: 600, action: 'walk' })) throw new Error('AoO fixture movement failed');
  }, { uuid: mover.tokenUuid, x });
  await move(700);
  await expect(page.locator('#chat .aoo-card')).toHaveCount(1);
  const context = await browser.newContext({ storageState: undefined });
  try {
    const playerPage = await loginAs(context, 'player');
    await openChatLog(playerPage);
    const card = playerPage.locator('#chat .aoo-card');
    await expect(card.locator('[data-action="aoo-opt-in"]')).toHaveCount(1);
    await setActorCondition(page, reactor.actorUuid, 'totalDefense', true);
    await expect(card.locator('[data-action="aoo-opt-in"]')).toHaveCount(0);
    await setConditionEffectDisabled(page, reactor.actorUuid, 'totalDefense', true);
    await expect(card.locator('[data-action="aoo-opt-in"]')).toHaveCount(1);
    await setConditionEffectDisabled(page, reactor.actorUuid, 'totalDefense', false);
    await expect(card.locator('[data-action="aoo-opt-in"]')).toHaveCount(0);
    await setActorCondition(page, reactor.actorUuid, 'totalDefense', false);
    await expect(card.locator('[data-action="aoo-opt-in"]')).toHaveCount(1);
    await move(500);
    await move(600);
    await expect.poll(() => page.evaluate(() =>
      (game.combat!.getFlag('srd35e', 'aooProvocations') as AoOProvocation[]).length)).toBe(3);
    await expect(page.locator('#chat .aoo-card')).toHaveCount(1);
    await expect(card.locator('[data-action="aoo-opt-in"]')).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test('GM resumes a suspended granted move after an AoO round, preserving spent movement across reload', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1366, height: 850 });
  const mover = await createFighter(page, 1, 500);
  const reactor = await createFighter(page, -1, 400);
  const combat = await createAoODetectionCombat(page, [
    { tokenId: reactor.tokenId, initiative: 20 }, { tokenId: mover.tokenId, initiative: 10 },
  ]);
  combatId = combat.combatId;
  const moverId = combat.combatantIds[1];
  const normal = await getCombatantActionEconomy(page, combatId, moverId);
  await page.evaluate(() => { ui.sidebar.changeTab('combat', 'primary'); ui.sidebar.expand(); });
  const tracker = page.locator('#combat');
  await tracker.locator('[data-action="createBonusRound"]').click();
  const planner = page.locator('.bonus-planner');
  const row = planner.locator(`[data-participant-id="${moverId}"]`);
  await row.locator('.toggle-switch .slider').click();
  await expect(row.locator('.toggle-switch input')).toBeChecked();
  await row.locator('td').nth(3).locator('input').check();
  await planner.locator('button[value="start"]').click();
  await expect(planner).toHaveCount(0);
  const read = () => page.evaluate(({ combatId, moverId }) => {
    const combat = game.combats.get(combatId);
    if (!combat) throw new Error('Missing nested AoO combat');
    const rounds = combat.getFlag('srd35e', 'bonusRounds') as BonusRound[];
    const parent = rounds.find(round => !round.aoo);
    if (!parent || parent.currentRound === null) throw new Error('Missing granted move parent');
    const budget = combat.getFlag('srd35e', `bonusRoundBudgets.${moverId}.${parent.roundIds[parent.currentRound]}`) as BonusRoundBudget;
    return { rounds, parent, budget, round: combat.round, turn: combat.turn };
  }, { combatId: combatId!, moverId });
  await expect.poll(read).toMatchObject({ parent: { status: 'active', participants: [{ combatantId: moverId, grants: ['move'] }] } });
  const original = await read();
  await page.evaluate(async uuid => {
    const token = await fromUuid<TokenDocumentSrd35e>(uuid);
    if (!token || !await token.move({ x: 700, y: 600, action: 'walk' })) throw new Error('Granted movement failed');
  }, mover.tokenUuid);
  await expect.poll(read).toMatchObject({
    budget: { economy: { actions: { move: 0 } }, movementSession: { cumulativeCost: 10, spentTiers: ['move'] } },
  });
  const spent = await read();
  await openChatLog(page);
  const card = page.locator('#chat .aoo-card');
  await expect(card).toHaveCount(1);
  await card.locator('[data-action="aoo-opt-in"]').click();
  await expect(card.locator('li')).toHaveAttribute('data-selected', 'true');
  await card.locator('[data-action="aoo-start"]').click();
  await expect.poll(read).toMatchObject({
    parent: { id: original.parent.id, status: 'suspended' },
    rounds: [{ status: 'suspended' }, { status: 'active', parentId: original.parent.id }],
  });
  await page.reload();
  await gotoGame(page);
  await page.evaluate(() => { ui.sidebar.changeTab('combat', 'primary'); ui.sidebar.expand(); });
  await expect(tracker.locator('[data-bonus-resumes-parent]')).toBeVisible();
  const nested = await read();
  expect(nested.budget).toEqual(spent.budget);
  expect([nested.round, nested.turn]).toEqual([original.round, original.turn]);
  await tracker.locator('[data-action="endBonusRound"]').click();
  await expect.poll(read).toMatchObject({
    parent: { status: 'active', currentIndex: original.parent.currentIndex, currentRound: original.parent.currentRound,
      revision: original.parent.revision + 2, roundIds: original.parent.roundIds },
    rounds: [{ status: 'active' }, { status: 'completed' }],
  });
  await expect(tracker.locator('[data-bonus-resumes-parent]')).toHaveCount(0);
  const resumed = await read();
  expect(resumed.budget).toEqual(spent.budget);
  expect([resumed.round, resumed.turn]).toEqual([original.round, original.turn]);
  expect(await getCombatantActionEconomy(page, combatId, moverId)).toEqual(normal);
  await expect(tracker.locator(`[data-combatant-id="${moverId}"] [data-action-flag="move"]`)).toHaveClass(/is-spent/);
  await tracker.locator('[data-action="endBonusRound"]').click();
  await expect(tracker.locator('[data-action="endCombat"]')).toBeVisible();
});

test('GM attacks the historical provoker from the AoO HUD without selecting a target or spending normal actions', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1366, height: 850 });
  await openChatLog(page);
  const mover = await createFighter(page, 1, 500);
  const reactor = await createFighter(page, -1, 400);
  await createActiveEffect(page, reactor.actorUuid, {
    name: 'Reaction capacity', type: 'general',
    system: {
      target: 'actor',
      changes: [
        { key: 'system.bab', type: 'override', value: '6', phase: 'post', priority: 100, target: 'actor' },
        { key: 'system.aooCount', type: 'override', value: '2', phase: 'post', priority: 100, target: 'actor' },
      ],
    },
  });
  await updateDocument(page, reactor.tokenUuid, { elevation: 10 });
  const combat = await createAoODetectionCombat(page, [
    { tokenId: mover.tokenId, initiative: 20 }, { tokenId: reactor.tokenId, initiative: 10 },
  ]);
  combatId = combat.combatId;
  const reactorCombatantId = combat.combatantIds[1];
  await page.evaluate(async ({ id, combatantId, moverUuid }) => {
    const combatant = game.combats.get(id)?.combatants.get(combatantId);
    if (!combatant) throw new Error('Missing historical AoO combatant');
    await combatant.setFlag('srd35e', 'actionEconomy.actions.aoo', 2);
    await combatant.setFlag('srd35e', 'actionEconomy.bab', { mainHand: 6, offHand: 6 });
    const token = await fromUuid<TokenDocumentSrd35e>(moverUuid);
    if (!token || !await token.move({ x: 700, y: 600, action: 'walk' })) throw new Error('Historical AoO movement failed');
  }, { id: combatId, combatantId: reactorCombatantId, moverUuid: mover.tokenUuid });
  const before = await getCombatantActionEconomy(page, combatId, reactorCombatantId);
  const card = page.locator('#chat .aoo-card');
  await expect(card).toHaveCount(1);
  await card.locator('[data-action="aoo-opt-in"]').click();
  await expect(card.locator('li')).toHaveAttribute('data-selected', 'true');
  await card.locator('[data-action="aoo-start"]').click();
  await expect(card.locator('[data-action="aoo-start"]')).toHaveCount(0);
  await panToPoint(page, { x: 500, y: 600 });
  await controlToken(page, reactor.tokenId);
  await openTokenHud(page, reactor.tokenId);
  const hud = page.locator('#token-hud');
  await hud.locator('[data-action="togglePalette"][data-palette="aooAttacks"]').click();
  const entry = hud.locator('[data-action="aooAttackAction"]');
  await expect(entry).toHaveAttribute('data-enabled', 'true');
  expect(await page.evaluate(() => game.user.targets.size)).toBe(0);
  await entry.click();
  const dialog = page.locator('.weapon-attack-roll-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-modifier-id="highGround"] input')).toBeChecked();
  await dismissOverlays(page);
  await dialog.locator('.roll-btn').click();
  const readAttack = () => page.evaluate(() => {
    const message = game.messages.find(message => !!message.getFlag('srd35e', 'attackCard'));
    if (!message) return null;
    return {
      messageId: message.id, flags: message.getFlag('srd35e', 'attackCard') as AttackCardFlags,
      receipt: game.combat!.getFlag('srd35e', `bonusAttackReceipts.${message.id}`) as BonusAttackReceipt,
    };
  });
  await expect.poll(readAttack).toMatchObject({
    flags: {
      attackerTokenUuid: reactor.tokenUuid,
      targets: [{ actorUuid: mover.actorUuid, tokenUuid: mover.tokenUuid }],
      modifierList: expect.arrayContaining([expect.objectContaining({ id: 'bab', value: 6 })]),
      bonusSettlement: { isAoO: true, status: 'settled' }, actionEconomySpent: null,
    },
    receipt: { status: 'settled', aoo: { opportunity: {
      position: { x: 500, y: 600 }, reactorPosition: { x: 400, elevation: 10 },
    } } },
  });
  const attack = (await readAttack())!;
  await expect(page.locator(`#chat [data-message-id="${attack.messageId}"] [data-action="retarget"]`)).toHaveCount(0);
  const after = await getCombatantActionEconomy(page, combatId, reactorCombatantId);
  expect(after).toEqual({ ...before, actions: { ...before.actions, aoo: 1 } });
  expect(await page.evaluate(async uuid => {
    const token = await fromUuid<TokenDocumentSrd35e>(uuid);
    return token?.x;
  }, mover.tokenUuid)).toBe(700);
  await page.reload();
  await gotoGame(page);
  await panToPoint(page, { x: 500, y: 600 });
  await controlToken(page, reactor.tokenId);
  expect(await readAttack()).toEqual(attack);
  expect(await getCombatantActionEconomy(page, combatId, reactorCombatantId)).toEqual(after);
  await openTokenHud(page, reactor.tokenId);
  await hud.locator('[data-action="togglePalette"][data-palette="aooAttacks"]').click();
  await expect(hud.locator('[data-action="aooAttackAction"]')).toHaveAttribute('data-enabled', 'false');
});

test('GM sees red only for the available token-specific AoO pool, refreshing when that pool changes', async ({ page }, testInfo) => {
  await setSystemSetting(page, 'threatened-display-mode', 'onSelection');
  const friendly = await createFighter(page, 1, 500);
  const hostile = await createFighter(page, -1, 600);
  const secondId = await placeToken(page, hostile.actorUuid, { x: 1200, y: 600 });
  combatId = await page.evaluate(async ({ sceneId, first, second }) => {
    const combat = await foundry.documents.Combat.create(new foundry.documents.Combat({
      scene: sceneId, active: true, round: 1, turn: 0,
      combatants: [{ tokenId: first, initiative: 20 }, { tokenId: second, initiative: 10 }],
    }).toObject());
    if (!combat) throw new Error('Missing threat test combat');
    await combat.updateEmbeddedDocuments('Combatant', combat.combatants.map(combatant => ({
      _id: combatant.id, 'flags.srd35e.actionEconomy.actions.aoo': combatant.tokenId === second ? 1 : 0,
    })));
    return combat.id;
  }, { sceneId, first: hostile.tokenId, second: secondId });
  await controlToken(page, friendly.tokenId);
  const read = () => getSquareBadgeData(page);
  await expect.poll(async () => (await read()).colors).toEqual([ORANGE, RED].sort());
  const badge = page.locator(`.srd35e-threat-badge[data-token-id="${friendly.tokenId}"]`);
  const descriptions = await readThreatDescriptions(page);
  await expect(badge).toHaveCSS('color', 'rgb(255, 153, 0)');
  await expect(badge).toHaveAttribute('aria-label', descriptions.unavailable);
  await updateDocument(page, friendly.tokenUuid, { x: 1100 });
  await expect(badge).toHaveCSS('color', 'rgb(255, 51, 51)');
  await expect(badge).toHaveAttribute('aria-label', descriptions.available);
  await expect(badge).toHaveText('');
  await dismissOverlays(page);
  await badge.hover();
  await expect(page.locator('#tooltip.active')).toHaveText(descriptions.available);
  await page.screenshot({ path: testInfo.outputPath('available-threat-badge.png') });
  const threatenedSquares = (await read()).positions;
  await setActorCondition(page, hostile.actorUuid, 'totalDefense', true);
  await expect.poll(async () => (await read()).colors).toEqual([ORANGE]);
  expect((await read()).positions).toEqual(threatenedSquares);
  await expect(badge).toHaveCSS('color', 'rgb(255, 153, 0)');
  await expect(badge).toHaveAttribute('aria-label', descriptions.unavailable);
  await expect(page.locator('#tooltip.active')).toHaveText(descriptions.unavailable);
  await setActorCondition(page, hostile.actorUuid, 'totalDefense', false);
  await expect(badge).toHaveCSS('color', 'rgb(255, 51, 51)');
  await expect(badge).toHaveAttribute('aria-label', descriptions.available);
  await expect(page.locator('#tooltip.active')).toHaveText(descriptions.available);
  await page.evaluate(async id => {
    const combatant = game.combat?.getCombatantsByToken(id)[0];
    if (!combatant) throw new Error('Missing second token combatant');
    await combatant.setFlag('srd35e', 'actionEconomy.actions.aoo', 0);
  }, secondId);
  await expect.poll(async () => (await read()).colors).toEqual([ORANGE]);
  await expect(badge).toHaveCSS('color', 'rgb(255, 153, 0)');
  await expect(badge).toHaveAttribute('aria-label', descriptions.unavailable);
  await expect(badge).toHaveAttribute('data-tooltip-text', descriptions.unavailable);
  await expect(page.locator('#tooltip.active')).toHaveText(descriptions.unavailable);
});

test('GM applies Flat-Footed after pool refill and availability follows the effective count without refilling spent uses', async ({ page }) => {
  await setSystemSetting(page, 'threatened-display-mode', 'onSelection');
  const friendly = await createFighter(page, 1, 500);
  const hostile = await createFighter(page, -1, 600);
  const encounter = await createCombatForTokens(page, sceneId, [hostile.tokenId]);
  combatId = encounter.combatId;
  const combatantUuid = `Combat.${combatId}.Combatant.${encounter.combatantIds[0]}`;
  await updateDocument(page, `Combat.${combatId}`, { round: 1, turn: 0 });
  await updateDocument(page, combatantUuid, { 'flags.srd35e.actionEconomy.actions.aoo': 1 });
  await controlToken(page, friendly.tokenId);
  const read = () => getSquareBadgeData(page);
  const readPool = async () => (await getCombatantActionEconomy(page, encounter.combatId, encounter.combatantIds[0])).actions.aoo;
  const readCount = () => page.evaluate(async uuid => {
    const actor = await fromUuid<Creature>(uuid);
    if (!actor) throw new Error('Missing effective-AoO threat actor');
    return actor.system.aooCount;
  }, hostile.actorUuid);
  const descriptions = await readThreatDescriptions(page);
  const badge = page.locator(`.srd35e-threat-badge[data-token-id="${friendly.tokenId}"]`);
  await expect.poll(async () => (await read()).colors).toEqual([RED]);
  await expect(badge).toHaveAttribute('aria-label', descriptions.available);
  const threatenedSquares = (await read()).positions;

  await setActorCondition(page, hostile.actorUuid, 'flatFooted', true);
  await expect.poll(readCount).toBe(0);
  await expect.poll(async () => (await read()).colors).toEqual([ORANGE]);
  expect((await read()).positions).toEqual(threatenedSquares);
  await expect(badge).toHaveAttribute('aria-label', descriptions.unavailable);
  expect(await readPool()).toBe(1);

  await setActorCondition(page, hostile.actorUuid, 'flatFooted', false);
  await expect.poll(readCount).toBe(1);
  await expect.poll(async () => (await read()).colors).toEqual([RED]);
  await expect(badge).toHaveAttribute('aria-label', descriptions.available);
  expect(await readPool()).toBe(1);

  await updateDocument(page, combatantUuid, { 'flags.srd35e.actionEconomy.actions.aoo': 0 });
  await setActorCondition(page, hostile.actorUuid, 'flatFooted', true);
  await setActorCondition(page, hostile.actorUuid, 'flatFooted', false);
  await expect.poll(readCount).toBe(1);
  await expect.poll(async () => (await read()).colors).toEqual([ORANGE]);
  await expect(badge).toHaveAttribute('aria-label', descriptions.unavailable);
  expect(await readPool()).toBe(0);
});

test('Player sees only orange and a hidden emitter never leaks its threatened squares', async ({ page, browser }) => {
  test.slow(); // Two full Foundry client boots can exceed 60 seconds with software rendering.
  await setSystemSetting(page, 'threatened-display-mode', 'onSelection');
  const playerId = await page.evaluate(() => {
    const player = game.users.find(user => user.name?.toLowerCase() === 'player');
    if (!player) throw new Error('Missing player fixture user');
    return player.id;
  });
  const friendly = await createFighter(page, 1, 500, { playerId });
  const hostile = await createFighter(page, -1, 600);
  const encounter = await createCombatForTokens(page, sceneId, [hostile.tokenId]);
  combatId = encounter.combatId;
  await updateDocument(page, `Combat.${combatId}`, { round: 1, turn: 0 });
  await updateDocument(page, `Combat.${combatId}.Combatant.${encounter.combatantIds[0]}`, {
    'flags.srd35e.actionEconomy.actions.aoo': 1,
  });
  await controlToken(page, friendly.tokenId);
  const gmBadge = page.locator(`.srd35e-threat-badge[data-token-id="${friendly.tokenId}"]`);
  const availableDescription = await page.evaluate(() => game.i18n.localize('srd35e.COMBAT.ThreatenedSpaceAoOAvailable'));
  await expect(gmBadge).toHaveAttribute('aria-label', availableDescription);
  await updateDocument(page, hostile.tokenUuid, { hidden: true });
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const playerPage = await loginAs(context, 'player');
    await activateScene(playerPage, sceneName);
    await controlToken(playerPage, friendly.tokenId);
    const read = () => getSquareBadgeData(playerPage);
    const badge = playerPage.locator(`.srd35e-threat-badge[data-token-id="${friendly.tokenId}"]`);
    await expect.poll(async () => (await read()).positions).toEqual([]);
    await expect(badge).toHaveCount(0);
    await updateDocument(page, hostile.tokenUuid, { hidden: false });
    // 7, not 9: friendly and hostile sit on adjacent squares, so both occupied squares are excluded from the 3x3 ring.
    await expect.poll(async () => (await read()).positions).toHaveLength(7);
    expect((await read()).colors).toEqual([ORANGE]);
    await expect(badge).toHaveCSS('color', 'rgb(255, 153, 0)');
    await expect(gmBadge).toHaveAttribute('aria-label', availableDescription);
    const genericDescription = await playerPage.evaluate(() => game.i18n.localize('srd35e.COMBAT.ThreatenedSpace'));
    await expect(badge).toHaveAttribute('aria-label', genericDescription);
    await expect(badge).toHaveAttribute('data-tooltip-text', genericDescription);
    await updateDocument(page, hostile.tokenUuid, { hidden: true });
    await expect.poll(async () => (await read()).positions).toEqual([]);
    await expect(badge).toHaveCount(0);
  } finally {
    await context.close();
  }
});

for (const gridSize of [80, 160]) {
  test(`Player sees Crown and Lily artwork respect creature footprints on a ${gridSize}px grid`, async ({ page, browser }) => {
    test.slow();
    await updateDocument(page, `Scene.${sceneId}`, { 'grid.size': gridSize });
    const fixtures: { id: string; squares: number; x: number; y: number }[] = [];
    for (const asset of ['crown', 'lily']) {
      for (const { size, squares } of [
        { size: 'diminutive', squares: 0.5 }, { size: 'small', squares: 1 },
        { size: 'medium', squares: 1 }, { size: 'large', squares: 2 },
      ]) {
        const x = 200 + (fixtures.length % 4) * 300;
        const y = 400 + Math.floor(fixtures.length / 4) * 400;
        const actor = await createActor(page, 'character', {
          name: `${size} ${asset}`, system: { size },
          prototypeToken: { texture: { src: `systems/srd35e/assets/${asset}.svg` }, rotation: 90 * (fixtures.length % 2) },
        });
        const id = await placeToken(page, actor, { x, y });
        fixtures.push({ id, squares, x, y });
      }
    }
    const readArtwork = (client: Page) => client.evaluate(ids => ids.map(id => {
      const token = canvas.tokens.get(id);
      const mesh = token?.mesh;
      const texture = mesh?.texture;
      if (!token || !mesh || !texture?.valid) throw new Error('Missing loaded token artwork');
      const alpha = foundry.canvas.TextureLoader.getTextureAlphaData(texture);
      if (!alpha) throw new Error('Missing rendered token alpha bounds');
      return {
        squares: { width: token.document.width, height: token.document.height },
        pixels: { width: mesh.width, height: mesh.height },
        center: { x: mesh.position.x, y: mesh.position.y },
        coverage: {
          left: alpha.minX / alpha.width, top: alpha.minY / alpha.height,
          width: (alpha.maxX - alpha.minX) / alpha.width,
          height: (alpha.maxY - alpha.minY) / alpha.height,
        },
      };
    }), fixtures.map(({ id }) => id));
    const expected = fixtures.map(({ squares, x, y }) => ({
      squares: { width: squares, height: squares },
      pixels: { width: gridSize * squares, height: gridSize * squares },
      center: { x: x + gridSize * squares / 2, y: y + gridSize * squares / 2 },
      coverage: { left: 0, top: 0, width: 1, height: 1 },
    }));
    await expect.poll(() => readArtwork(page)).toEqual(expected);
    const context = await browser.newContext({ storageState: undefined });
    try {
      const playerPage = await loginAs(context, 'player');
      await activateScene(playerPage, sceneName);
      await expect.poll(() => readArtwork(playerPage)).toEqual(expected);
    } finally {
      await context.close();
    }
  });
}

test('GM sees a readable badge above a threatened token, with a tooltip that tracks pan and zoom', async ({ page }, testInfo) => {
  await setSystemSetting(page, 'threatened-display-mode', 'onSelection');
  const friendly = await createFighter(page, 1, 500);
  await createFighter(page, -1, 600);
  await panToPoint(page, { x: 600, y: 650 });
  await controlToken(page, friendly.tokenId);
  const badge = page.locator(`.srd35e-threat-badge[data-token-id="${friendly.tokenId}"]`);
  await expect(badge).toBeVisible();
  await expect(badge.locator('i.fa-swords')).toHaveCount(1);
  const alignmentError = () => page.evaluate(id => {
    const token = canvas.tokens.get(id);
    const element = document.querySelector<HTMLElement>(`.srd35e-threat-badge[data-token-id="${id}"]`);
    if (!token || !element) throw new Error('Missing positioned threat badge fixture');
    const { x, y, width } = token.bounds;
    const expected = canvas.clientCoordinatesFromCanvas({ x: x + width / 2, y });
    const actual = element.getBoundingClientRect();
    return Math.max(Math.abs(actual.x + actual.width / 2 - expected.x), Math.abs(actual.bottom + 6 - expected.y));
  }, friendly.tokenId);
  await expect.poll(alignmentError).toBeLessThan(1);
  await dismissOverlays(page);
  await badge.hover();
  const tooltipText = await badge.getAttribute('aria-label');
  if (!tooltipText) throw new Error('Threat badge has no accessible description');
  await expect(page.locator('#tooltip.active')).toHaveText(tooltipText);
  await page.screenshot({ path: testInfo.outputPath('threatened-token-badge.png') });

  await page.evaluate(() => canvas.pan({ x: 700, y: 800, scale: 0.6 }));
  await expect.poll(alignmentError).toBeLessThan(1);
  await expect(badge).toHaveCSS('width', '24px');
  await setSystemSetting(page, 'threatened-show-squares', false);
  await expect(badge).toHaveCount(0);
  await setSystemSetting(page, 'threatened-show-squares', true);
  await expect(badge).toBeVisible();
  await updateDocument(page, friendly.tokenUuid, { x: 1000 });
  await expect(badge).toHaveCount(0);
  await updateDocument(page, friendly.tokenUuid, { x: 500 });
  await expect(badge).toBeVisible();
  await releaseAllTokens(page);
  await expect(page.locator('.srd35e-threat-badges')).toHaveCount(0);
});

async function setThreatTimingFromMenu(page: Page, mode: 'combatOnly' | 'onSelection') {
  const id = await page.evaluate(async () => {
    const menu = game.settings.menus.get('srd35e.combatConfig');
    if (!menu) throw new Error('Missing combat settings menu');
    const SettingsConfig = menu.type;
    const app = new SettingsConfig();
    await app.render(true);
    return app.id;
  });
  const app = page.locator(`#${id}`);
  await app.locator('#threatened-display-mode').selectOption(mode);
  await dismissOverlays(page);
  await app.locator('button[type="submit"]').click();
  await expect(app).toBeHidden();
  await expect.poll(() => getSystemSetting(page, 'threatened-display-mode')).toBe(mode);
}

test('GM gets combat-only shading by default, can change its timing, and sees combat start/end refresh without reselection', async ({ page }) => {
  const friendly = await createFighter(page, 1, 500);
  const hostile = await createFighter(page, -1, 600);
  await controlToken(page, friendly.tokenId);
  const badge = page.locator(`.srd35e-threat-badge[data-token-id="${friendly.tokenId}"]`);
  const read = () => getSquareBadgeData(page);
  await expect(badge).toBeVisible();
  expect((await read()).positions).toEqual([]);
  await setThreatTimingFromMenu(page, 'onSelection');
  // 7, not 9: friendly and hostile sit on adjacent squares, so both occupied squares are excluded from the 3x3 ring.
  await expect.poll(async () => (await read()).positions).toHaveLength(7);
  await setThreatTimingFromMenu(page, 'combatOnly');
  await expect.poll(async () => (await read()).positions).toEqual([]);
  await expect(badge).toBeVisible();
  combatId = await page.evaluate(async ({ sceneId, tokenId }) => {
    const combat = await foundry.documents.Combat.create(new foundry.documents.Combat({
      scene: sceneId, active: true, round: 0, turn: null,
      combatants: [{ tokenId, initiative: 10 }],
    }).toObject());
    if (!combat) throw new Error('Missing combat timing fixture');
    return combat.id;
  }, { sceneId, tokenId: hostile.tokenId });
  expect((await read()).positions).toEqual([]);
  await page.evaluate(async id => { await game.combats.get(id)?.update({ round: 1, turn: 0 }); }, combatId);
  await expect.poll(async () => (await read()).positions).toHaveLength(7);
  await page.evaluate(async id => { await game.combats.get(id)?.delete(); }, combatId);
  combatId = undefined;
  await expect.poll(async () => (await read()).positions).toEqual([]);
  await expect(badge).toBeVisible();
});

test('GM saves a placed token emitted-threat switch without changing the weapon or incoming-threat display', async ({ page }) => {
  await setSystemSetting(page, 'threatened-display-mode', 'onSelection');
  const friendly = await createFighter(page, 1, 500);
  const hostile = await createFighter(page, -1, 600);
  await controlToken(page, friendly.tokenId);
  const read = () => getSquareBadgeData(page);
  const badge = page.locator(`.srd35e-threat-badge[data-token-id="${friendly.tokenId}"]`);
  // 7, not 9: friendly and hostile sit on adjacent squares, so both occupied squares are excluded from the 3x3 ring.
  await expect.poll(async () => (await read()).positions).toHaveLength(7);
  let sheet = page.locator(await openDocumentSheet(page, hostile.tokenUuid));
  const field = 'input[name="flags.srd35e.displayEmittedThreat"]';
  await expect(sheet.locator(field)).toBeChecked();
  await dismissOverlays(page);
  await sheet.locator(field).uncheck();
  await sheet.locator('button[type="submit"]').click();
  await expect(sheet).toBeHidden();
  await controlToken(page, friendly.tokenId);
  const readFlag = () => page.evaluate(async uuid => {
    const token = await fromUuid(uuid);
    if (!token) throw new Error('Missing emitted-threat token');
    return token.getFlag('srd35e', 'displayEmittedThreat');
  }, hostile.tokenUuid);
  await expect.poll(readFlag).toBe(false);
  await expect.poll(async () => (await read()).positions).toEqual([]);
  await expect(badge).toHaveCount(0);
  const weaponState = await page.evaluate(async uuid => {
    const weapon = await fromUuid<Weapon>(uuid);
    if (!weapon) throw new Error('Missing emitted-threat source weapon');
    return {
      equipped: weapon.system.isEquipped,
      actionTypes: weapon.system.actions.map(action => action.type),
      reach: weapon.system.actions.map(action => 'reachLength' in action ? action.reachLength : null),
    };
  }, hostile.weaponUuid);
  expect(weaponState).toMatchObject({ equipped: true, actionTypes: ['melee_weapon_attack'], reach: [2] });
  sheet = page.locator(await openDocumentSheet(page, hostile.tokenUuid));
  await expect(sheet.locator(field)).not.toBeChecked();
  await dismissOverlays(page);
  await sheet.locator(field).check();
  await sheet.locator('button[type="submit"]').click();
  await expect(sheet).toBeHidden();
  await expect.poll(readFlag).toBe(true);
  await controlToken(page, friendly.tokenId);
  await updateDocument(page, friendly.tokenUuid, { 'flags.srd35e.displayEmittedThreat': false });
  await expect.poll(async () => (await read()).positions).toHaveLength(7);
  await expect(badge).toBeVisible();
});

test('GM saves prototype emitted-threat defaults and only newly placed tokens inherit them', async ({ page }) => {
  await setSystemSetting(page, 'threatened-display-mode', 'onSelection');
  const friendly = await createFighter(page, 1, 500);
  const hostile = await createFighter(page, -1, 600);
  await controlToken(page, friendly.tokenId);
  const id = await page.evaluate(async uuid => {
    const actor = await fromUuid<Creature>(uuid);
    if (!actor) throw new Error('Missing threat prototype actor');
    const PrototypeConfig = CONFIG.Token.prototypeSheetClass;
    const app = new PrototypeConfig({ prototype: actor.prototypeToken });
    await app.render(true);
    return app.id;
  }, hostile.actorUuid);
  const sheet = page.locator(`#${id}`);
  const checkbox = sheet.locator('input[name="flags.srd35e.displayEmittedThreat"]');
  await expect(checkbox).toBeChecked();
  await dismissOverlays(page);
  await checkbox.uncheck();
  await sheet.locator('button[type="submit"]').click();
  await expect(sheet).toBeHidden();
  await expect.poll(() => page.evaluate(async uuid => {
    const actor = await fromUuid<Creature>(uuid);
    return actor?.prototypeToken.getFlag('srd35e', 'displayEmittedThreat');
  }, hostile.actorUuid)).toBe(false);
  const secondId = await placeToken(page, hostile.actorUuid, { x: 1200, y: 600 });
  const flags = await page.evaluate(({ first, second }) => ({
    first: canvas.tokens.get(first)?.document.getFlag('srd35e', 'displayEmittedThreat'),
    second: canvas.tokens.get(second)?.document.getFlag('srd35e', 'displayEmittedThreat'),
  }), { first: hostile.tokenId, second: secondId });
  expect(flags.first).not.toBe(false);
  expect(flags.second).toBe(false);
  // 7, not 9: friendly and hostile sit on adjacent squares, so both occupied squares are excluded from the 3x3 ring.
  await expect.poll(async () => (await getSquareBadgeData(page)).positions).toHaveLength(7);
  expect((await getSquareBadgeData(page)).positions).not.toContain('1300,600');
});
