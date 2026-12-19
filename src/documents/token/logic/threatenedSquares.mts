import { characterActorType } from '@actors/actorTypes.mjs';
import type { Creature } from '@actors/creature/Creature.mjs';
import { TOTAL_DEFENSE_CONDITION_ID } from '@constants/conditions.mjs';
import { canUseAoO } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import { COMBAT_KEYS, THREAT_DISPLAY_MODE } from '@settings/combat/constants.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import { getSelectedFlankingHighlights } from './flankingDetection.mjs';
import { clearSquareBadges, positionSquareBadges, type SquareBadge, type SquareBadgeIcon,updateSquareBadges } from './squareBadges.mjs';
import { containsSquare,type SquareFootprint } from './squareFootprint.mjs';
import { clearThreatenedTokenBadges, positionThreatenedTokenBadges, type ThreatenedTokenBadge,updateThreatenedTokenBadges } from './threatenedTokenBadges.mjs';
import { AVAILABLE_AOO_COLOR, buildThreatHighlights, FLANK_COLOR,getActorMeleeReaches, getThreatenedTokenState, type ThreatEmitter } from './threatHighlights.mjs';
import { DISPLAY_EMITTED_THREAT_FLAG } from './tokenConfigThreatOption.mjs';

interface SquareRoles {
  threatColor?: number;
  flank?: boolean;
}

function toSquareBadge(i: number, j: number, roles: SquareRoles, isGM: boolean): SquareBadge {
  const icons: SquareBadgeIcon[] = [];
  if (roles.threatColor !== undefined) {
    const available = isGM
      ? roles.threatColor === AVAILABLE_AOO_COLOR
      : undefined;
    let tooltipKey = 'srd35e.COMBAT.ThreatenedSquare';
    if (available !== undefined) {
      tooltipKey = available
        ? 'srd35e.COMBAT.ThreatenedSquareAoOAvailable'
        : 'srd35e.COMBAT.ThreatenedSquareAoOUnavailable';
    }
    icons.push({
      role: 'threat',
      iconClass: 'fa-solid fa-swords',
      color: roles.threatColor,
      tooltipKey,
    });
  }
  if (roles.flank) {
    icons.push({
      role: 'flank',
      iconClass: 'fa-solid fa-people-arrows-left-right',
      color: FLANK_COLOR,
      tooltipKey: 'srd35e.COMBAT.FlankingSquare',
    });
  }
  return { i, j, icons };
}

function refreshThreatenedSquares(): void {
  if (!canvas.ready) return;
  if (!canvas.grid.isSquare || !game.settings.get(SYSTEM_ID, COMBAT_KEYS.THREATENED_SHOW_SQUARES)) {
    clearThreatenedTokenBadges();
    clearSquareBadges();
    return;
  }

  const selected = canvas.tokens.controlled.filter(token => token.actor && token.isVisible);
  if (!selected.length) {
    clearThreatenedTokenBadges();
    clearSquareBadges();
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

  const inCombat = !!(game.combat?.started && (!game.combat.scene || game.combat.scene.id === canvas.scene?.id));
  const squareRoles = new Map<string, SquareRoles>();

  if (!(game.settings.get(SYSTEM_ID, COMBAT_KEYS.THREATENED_DISPLAY_MODE) === THREAT_DISPLAY_MODE.COMBAT_ONLY && !inCombat)) {
    const highlights = buildThreatHighlights(selected.map(token => token.document.disposition), emitters, game.user.isGM);
    for (const { i, j, color } of highlights) {
      squareRoles.set(`${i},${j}`, { ...squareRoles.get(`${i},${j}`), threatColor: color });
    }
  }

  // Flanking highlights (Story R) are unconditionally combat-only — independent of the
  // THREATENED_DISPLAY_MODE timing choice, which governs threat only.
  if (inCombat) {
    for (const token of selected) {
      for (const { i, j } of getSelectedFlankingHighlights(token)) {
        squareRoles.set(`${i},${j}`, { ...squareRoles.get(`${i},${j}`), flank: true });
      }
    }
  }

  // Any square currently occupied by a token isn't a real destination (you can't stand where
  // someone already is) and never needs its own badge — the emitter's own square included.
  // The existing per-token occupied-space badge already covers whether a selected token's
  // current square is threatened.
  const occupied: SquareFootprint[] = canvas.tokens.placeables
    .filter(token => token.actor && token.isVisible)
    .map(token => canvas.grid.getOffsetRange(token.bounds));

  const badges = [...squareRoles.entries()]
    .map(([key, roles]) => {
      const [i, j] = key.split(',').map(Number);
      return { i, j, roles };
    })
    .filter(({ i, j }) => !occupied.some(footprint => containsSquare(footprint, i, j)))
    .map(({ i, j, roles }) => toSquareBadge(i, j, roles, game.user.isGM));
  updateSquareBadges(badges);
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
    clearSquareBadges();
  });
  Hooks.on('controlToken', scheduleRefresh);
  Hooks.on('refreshToken', scheduleRefresh);
  Hooks.on('sightRefresh', scheduleRefresh);
  Hooks.on('canvasPan', () => {
    positionThreatenedTokenBadges();
    positionSquareBadges();
  });
  for (const documentName of ['Actor', 'Item', 'ActiveEffect', 'Combat', 'Combatant', 'Token']) {
    for (const operation of ['create', 'update', 'delete']) {
      Hooks.on(`${operation}${documentName}`, scheduleRefresh);
    }
  }
  Hooks.on('updateSetting', setting => {
    if (!setting || typeof setting !== 'object' || !('key' in setting)) return;
    if (setting.key === `${SYSTEM_ID}.${COMBAT_KEYS.SQUARE_BADGE_CORNER}`) {
      positionSquareBadges();
      return;
    }
    if (setting.key === `${SYSTEM_ID}.${COMBAT_KEYS.THREATENED_SHOW_SQUARES}`
      || setting.key === `${SYSTEM_ID}.${COMBAT_KEYS.THREATENED_DISPLAY_MODE}`) scheduleRefresh();
  });
}

export { refreshThreatenedSquares, registerThreatenedSquares };
