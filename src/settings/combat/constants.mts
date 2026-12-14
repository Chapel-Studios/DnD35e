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
