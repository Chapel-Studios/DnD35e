import { characterActorType } from '@actors/actorTypes.mjs';
import type { Creature } from '@actors/creature/Creature.mjs';
import { TOTAL_DEFENSE_CONDITION_ID } from '@constants/conditions.mjs';
import { canUseAoO } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import { COMBAT_KEYS, THREAT_DISPLAY_MODE } from '@settings/combat/constants.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import { clearThreatenedTokenBadges, positionThreatenedTokenBadges, type ThreatenedTokenBadge,updateThreatenedTokenBadges } from './threatenedTokenBadges.mjs';
import { buildThreatHighlights, getActorMeleeReaches, getThreatenedTokenState, THREAT_HIGHLIGHT_LAYER, type ThreatEmitter } from './threatHighlights.mjs';
import { DISPLAY_EMITTED_THREAT_FLAG } from './tokenConfigThreatOption.mjs';

function refreshThreatenedSquares(): void {
  if (!canvas.ready) return;
  const layer = canvas.interface.grid;
  layer.clearHighlightLayer(THREAT_HIGHLIGHT_LAYER);
  if (!canvas.grid.isSquare || !game.settings.get(SYSTEM_ID, COMBAT_KEYS.THREATENED_SHOW_SQUARES)) {
    clearThreatenedTokenBadges();
    return;
  }

  const selected = canvas.tokens.controlled.filter(token => token.actor && token.isVisible);
  if (!selected.length) {
    clearThreatenedTokenBadges();
    return;
  }

  const emitters: ThreatEmitter[] = [];
  for (const token of canvas.tokens.placeables) {
    const actor = token.actor;
    if (!token.isVisible || actor?.type !== characterActorType
      || token.document.getFlag(SYSTEM_ID, DISPLAY_EMITTED_THREAT_FLAG) === false) continue;
    const combatant = game.combat?.started
      && (!game.combat.scene || game.combat.scene.id === canvas.scene?.id)
      ? game.combat.getCombatantsByToken(token.id)[0] as CombatantSrd35e | undefined
      : undefined;
    const creature = actor as Creature;
    emitters.push({
      disposition: token.document.disposition,
      footprint: canvas.grid.getOffsetRange(token.bounds),
      reaches: getActorMeleeReaches(creature),
      aooAvailable: game.user.isGM
        && !!combatant
        && creature.system.aooCount > 0
        && !actor.statuses.has(TOTAL_DEFENSE_CONDITION_ID)
        && canUseAoO(combatant),
    });
  }

  const threatened: ThreatenedTokenBadge[] = [];
  for (const token of selected) {
    const state = getThreatenedTokenState(
      token.document.disposition, canvas.grid.getOffsetRange(token.bounds), emitters, game.user.isGM
    );
    if (state) threatened.push({ id: token.id, ...state });
  }
  updateThreatenedTokenBadges(threatened);

  const inCombat = game.combat?.started && (!game.combat.scene || game.combat.scene.id === canvas.scene?.id);
  if (game.settings.get(SYSTEM_ID, COMBAT_KEYS.THREATENED_DISPLAY_MODE) === THREAT_DISPLAY_MODE.COMBAT_ONLY
    && !inCombat) return;

  const highlights = buildThreatHighlights(selected.map(token => token.document.disposition), emitters, game.user.isGM);
  if (!highlights.length) return;
  layer.addHighlightLayer(THREAT_HIGHLIGHT_LAYER);
  for (const { i, j, color } of highlights) {
    const { x, y } = canvas.grid.getTopLeftPoint({ i, j });
    layer.highlightPosition(THREAT_HIGHLIGHT_LAYER, { x, y, color, alpha: 0.25 });
  }
}

function registerThreatenedSquares(): void {
  let active = false;
  let queued = false;
  const scheduleRefresh = () => {
    if (!active || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (active) refreshThreatenedSquares();
    });
  };
  Hooks.on('canvasReady', () => {
    active = true;
    scheduleRefresh();
  });
  Hooks.on('canvasTearDown', () => {
    active = false;
    clearThreatenedTokenBadges();
    canvas.interface.grid.destroyHighlightLayer(THREAT_HIGHLIGHT_LAYER);
  });
  Hooks.on('controlToken', scheduleRefresh);
  Hooks.on('refreshToken', scheduleRefresh);
  Hooks.on('sightRefresh', scheduleRefresh);
  Hooks.on('canvasPan', positionThreatenedTokenBadges);
  for (const documentName of ['Actor', 'Item', 'ActiveEffect', 'Combat', 'Combatant', 'Token']) {
    for (const operation of ['create', 'update', 'delete']) {
      Hooks.on(`${operation}${documentName}`, scheduleRefresh);
    }
  }
  Hooks.on('updateSetting', setting => {
    if (setting && typeof setting === 'object' && 'key' in setting
      && (setting.key === `${SYSTEM_ID}.${COMBAT_KEYS.THREATENED_SHOW_SQUARES}`
        || setting.key === `${SYSTEM_ID}.${COMBAT_KEYS.THREATENED_DISPLAY_MODE}`)) scheduleRefresh();
  });
}

export { refreshThreatenedSquares, registerThreatenedSquares };
