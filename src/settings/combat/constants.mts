/**
 * Combat settings constants
 */

/**
 * Combat setting keys
 */
export const COMBAT_KEYS = {
  AUTOSIZE_WEAPONS: 'autosizeWeapons',
  AUTO_SCALE_ATTACKS_BAB: 'autoScaleAttacksBab',
  PARTY_MEMBER_DEATH_THRESHOLD: 'partyMemberDeathThreshold',
  STANDARD_ACTOR_DEATH_THRESHOLD: 'standardActorDeathThreshold',
  DISABLE_AMMO_TRACKING: 'disableAmmoTracking',
  USE_AUTO_AMMO_RECOVERY: 'useAutoAmmoRecovery',
  NO_AUTO_SPELLPOINTS_COST: 'noAutoSpellpointsCost',
  SPELLPOINT_COST_FORMULA: 'spellpointCostCustomFormula',
  SHOW_FULL_ATTACK_CHAT_CARD: 'showFullAttackChatCard',
  REPEAT_ANIMATIONS: 'repeatAnimations',
  AUTOMATE_FLANKING_THREAT: 'automate-flanking-threat',
  THREATENED_SHOW_SQUARES: 'threatened-show-squares',
  THREATENED_DISPLAY_MODE: 'threatened-display-mode',
  SQUARE_BADGE_CORNER: 'square-badge-corner',
  RANDOMIZE_HP: 'randomizeHp',
  ENFORCE_SINGLE_MATERIAL: 'enforceSingleMaterial',
  PLAYER_SELF_DEFENSE: 'playerSelfDefense',
  ROLLED_DEFENSE_VARIANT: 'rolledDefenseVariant',
} as const;

/**
 * Combat settings menu key
 */
export const COMBAT_MENU = 'combatConfig';

export const THREAT_DISPLAY_MODE = {
  COMBAT_ONLY: 'combatOnly',
  ON_SELECTION: 'onSelection',
} as const;

export const THREAT_DISPLAY_CHOICES = {
  [THREAT_DISPLAY_MODE.COMBAT_ONLY]: 'srd35e.SETTINGS.ThreatenedDisplayMode.CombatOnly',
  [THREAT_DISPLAY_MODE.ON_SELECTION]: 'srd35e.SETTINGS.ThreatenedDisplayMode.OnSelection',
} as const;

/** Where per-square threat/flanking icon badges sit within a highlighted grid cell (Story R). */
export const SQUARE_BADGE_CORNER = {
  UPPER_LEFT: 'upperLeft',
  UPPER_RIGHT: 'upperRight',
  LOWER_LEFT: 'lowerLeft',
  LOWER_RIGHT: 'lowerRight',
  CENTER: 'center',
} as const;

export const SQUARE_BADGE_CORNER_CHOICES = {
  [SQUARE_BADGE_CORNER.UPPER_LEFT]: 'srd35e.SETTINGS.SquareBadgeCorner.UpperLeft',
  [SQUARE_BADGE_CORNER.UPPER_RIGHT]: 'srd35e.SETTINGS.SquareBadgeCorner.UpperRight',
  [SQUARE_BADGE_CORNER.LOWER_LEFT]: 'srd35e.SETTINGS.SquareBadgeCorner.LowerLeft',
  [SQUARE_BADGE_CORNER.LOWER_RIGHT]: 'srd35e.SETTINGS.SquareBadgeCorner.LowerRight',
  [SQUARE_BADGE_CORNER.CENTER]: 'srd35e.SETTINGS.SquareBadgeCorner.Center',
} as const;
