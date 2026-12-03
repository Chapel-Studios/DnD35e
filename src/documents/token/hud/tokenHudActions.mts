/**
 * tokenHudActions — eligibility/label computation for the Token HUD's Weapon Attacks and
 * Combat Maneuvers controls (poc.10 §10.11). Read-only view-model builders; no mutation.
 *
 * Weapon/AoO discovery reads only the creature's prepared `system.actions` index.
 * Projection owns carry/equip eligibility; palette builders only select action kinds
 * and top-level entries, then apply the current combat budget.
 *
 * Combat Maneuvers: this phase renders only a "Total Defense" entry (poc.10 Story E) — a
 * standard action (SRD), so `enabled` follows `canUseAction(combatant, [ACTION_ECONOMY.STANDARD])`
 * (outside combat it's always enabled, same convention as Weapon Attacks' `!combatant ||` fallback).
 * The click handler (`TokenHudDnd35e#onCombatManeuver`) spends the action and applies the AE.
 *
 * @module
 */
import type { Creature } from '@actors/creature/Creature.mjs';
import { ACTION_ECONOMY } from '@constants/actionEconomy.mjs';
import { getDetectedAoOAttack, hasAoOAttack } from '@documents/combat/aoo/attack.mjs';
import { getActiveBonusBudgetId, getActiveBonusRound } from '@documents/combat/bonusRoundStore.mjs';
import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { canUseAction, canUseAoO, canUseHandAttack, getHandBab } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { TokenDnd35e } from '@documents/token/TokenDnd35e.mjs';
import { WEAPON_ACTION_TYPE, WEAPON_ACTION_TYPES } from '@items/baseItem/actions/constants.mjs';
import type { IAction } from '@items/baseItem/actions/types.mjs';
import type { IWeaponAction } from '@items/physical/weapon/actions/WeaponAttack/types.mjs';
import { ACTION_CHAIN_ID_SEPARATOR } from '@source/dice/chatCards/attackRollCard/actionChainSteps.mjs';

import type { TokenHudCombatManeuverRow, TokenHudConcealmentRow, TokenHudWeaponActionRow } from './tokenHudTypes.mjs';

/** The combatant tracking this per-round action economy, if any encounter is active — resolved by the HUD's own rendered token, never a re-resolved placeable, which is ambiguous when multiple tokens share one prototype actor. */
function getActiveCombatant(token: TokenDnd35e): CombatantDnd35e | undefined {
  if (!game.combat?.started) return undefined;
  return game.combat.getCombatantsByToken(token.id)
    .find(combatant => combatant.token?.uuid === token.document.uuid) as CombatantDnd35e | undefined;
}

function getActiveAoOBonusTurn(token: TokenDnd35e): { combatant: CombatantDnd35e; budgetId: string } | undefined {
  const combatant = getActiveCombatant(token);
  const combat = game.combat;
  if (!combatant || !combat) return undefined;
  const budgetId = getActiveBonusBudgetId(combat, combatant.id);
  if (!budgetId) return undefined;
  const budget = getBonusRoundBudget(combatant, budgetId);
  if (!budget.aooAvailable) return undefined;
  return { combatant, budgetId };
}

function isActiveAoOBonusTurn(token: TokenDnd35e): boolean {
  return getActiveAoOBonusTurn(token) !== undefined;
}

const WEAPON_ATTACK_DEFAULT_ICON = {
  [WEAPON_ACTION_TYPE.MELEE]: 'icons/svg/sword.svg',
  [WEAPON_ACTION_TYPE.PROJECTILE]: 'icons/svg/bow.svg',
  // [WEAPON_ACTION_TYPE.THROWN]: 'icons/svg/dagger.svg',
}; 
const AOO_ATTACK_DEFAULT_ICON = 'icons/svg/sword.svg';

function isWeaponAction(action: IAction): action is IWeaponAction {
  return WEAPON_ACTION_TYPES.some(type => type === action.type);
}

/** Weapon Attacks HUD palette entries — see module doc for the eligibility/enabled rules. */
async function getWeaponActionChoices(actor: Creature, token: TokenDnd35e): Promise<TokenHudWeaponActionRow[]> {
  const combatant = getActiveCombatant(token) ?? null;
  const budgetId = combatant && game.combat
    ? getActiveBonusBudgetId(game.combat, combatant.id)
    : undefined;
  const rows: TokenHudWeaponActionRow[] = [];

  for (const action of Object.values(actor.system.actions)) {
    if (!isWeaponAction(action) || !action.isTopLevel) continue;
    const hand = action.wieldedHand;
    // If not in combat assume full bab is available
    const availableBab = combatant && budgetId !== null
      ? getHandBab(combatant, hand, budgetId)
      : actor.system.bab;
    const label = `${action.name} (${availableBab})`;

    rows.push({
      itemId: action.itemId,
      actionId: action.id,
      label,
      img: action.img ?? WEAPON_ATTACK_DEFAULT_ICON[action.type],
      enabled: !combatant || (budgetId !== null && canUseHandAttack(combatant, hand, budgetId)),
    });
  }

  return rows;
}

/** AoO palette entries — only eligible melee actions are available during an AoO-granted bonus turn. */
async function getAoOActionChoices(actor: Creature, token: TokenDnd35e): Promise<TokenHudWeaponActionRow[]> {
  const activeTurn = getActiveAoOBonusTurn(token);
  if (!activeTurn) return [];
  const combat = game.combat!;
  const round = getActiveBonusRound(combat);
  const canUseOpportunity = canUseAoO(activeTurn.combatant)
    && !hasAoOAttack(combat, activeTurn.combatant.id, activeTurn.budgetId, round?.aoo?.provocationId);
  const choices: TokenHudWeaponActionRow[] = [];

  for (const action of Object.values(actor.system.actions)) {
    if (
      !action.isTopLevel
      || !action.canBeUsedAsAoO
    ) {
      continue;
    }

    choices.push({
      itemId: action.itemId,
      actionId: action.id,
      label: `${action.name} (${actor.system.bab})`,
      img: action.img ?? AOO_ATTACK_DEFAULT_ICON,
      enabled: canUseOpportunity && (!round?.aoo || !!getDetectedAoOAttack(combat, round, activeTurn.combatant.id,
        [actor.uuid, action.itemUuid, action.id].join(ACTION_CHAIN_ID_SEPARATOR))),
    });
  }

  return choices;
}

/** Combat Maneuvers HUD palette entries — Total Defense is the only maneuver so far (poc.10 Story E). */
function getCombatManeuverChoices(token: TokenDnd35e): TokenHudCombatManeuverRow[] {
  const combatant = getActiveCombatant(token) ?? null;
  const budgetId = combatant && game.combat
    ? getActiveBonusBudgetId(game.combat, combatant.id)
    : undefined;
  return [
    {
      id: 'totalDefense',
      label: game.i18n.localize('dnd35e.COMBAT.Maneuver.TotalDefense'),
      enabled: !combatant || (budgetId !== null && canUseAction(combatant, [ACTION_ECONOMY.STANDARD], budgetId) !== null),
    },
  ];
}

/**
 * Concealment tiers (None/Concealed/Full), ordered by descending threshold so the first match
 * for `percent >= threshold` is the correct "closest tier downward" (e.g. 49% is still Concealed,
 * not Full) — the field itself is a real 0-100 percent, only the HUD groups it into 3 presets.
 */
const CONCEALMENT_TIERS = [
  { id: 'full', threshold: 50, iconClass: 'fa-solid fa-cloud', categoryKey: 'dnd35e.COMBAT.HUD.ConcealmentCategoryFull' },
  { id: 'concealed', threshold: 20, iconClass: 'fa-solid fa-cloud-sun', categoryKey: 'dnd35e.COMBAT.HUD.ConcealmentCategoryConcealed' },
  { id: 'none', threshold: 0, iconClass: 'fa-regular fa-cloud', categoryKey: 'dnd35e.COMBAT.HUD.ConcealmentCategoryNone' },
] as const;

function getConcealmentTier(percent: number): (typeof CONCEALMENT_TIERS)[number] {
  return CONCEALMENT_TIERS.find((tier) => percent >= tier.threshold) ?? CONCEALMENT_TIERS[CONCEALMENT_TIERS.length - 1];
}

/** Concealment HUD palette entries (None/Concealed 20%/Full Concealment 50%, mirrors D35E's checkboxes) — `cssClass` marks whichever preset matches the actor's current tier. */
function getConcealmentChoices(concealment: number): TokenHudConcealmentRow[] {
  const localize = (key: string) => game.i18n.localize(`dnd35e.COMBAT.HUD.${key}`);
  const activeTier = getConcealmentTier(concealment).id;
  const options: { id: string; label: string; value: number }[] = [
    { id: 'none', label: localize('ConcealmentNone'), value: 0 },
    { id: 'concealed', label: localize('ConcealmentConcealed'), value: 20 },
    { id: 'full', label: localize('ConcealmentFull'), value: 50 },
  ];
  return options.map((option) => ({ ...option, cssClass: option.id === activeTier ? 'active' : '' }));
}

/** Toggle button's icon + tooltip for the actor's actual (0-100) concealment percent, not just the preset tier value. */
function getConcealmentButtonInfo(percent: number): { iconClass: string; tooltip: string } {
  const tier = getConcealmentTier(percent);
  const tooltip = game.i18n.format('dnd35e.COMBAT.HUD.ConcealmentTooltip', {
    category: game.i18n.localize(tier.categoryKey),
    percent,
  });
  return { iconClass: tier.iconClass, tooltip };
}

export {
  getActiveCombatant,
  getAoOActionChoices,
  getCombatManeuverChoices,
  getConcealmentButtonInfo,
  getConcealmentChoices,
  getWeaponActionChoices,
  isActiveAoOBonusTurn,
};
