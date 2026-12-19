/**
 * Combat settings registration
 */

import { SYSTEM_ID } from '../shared.mjs';
import { COMBAT_KEYS, COMBAT_MENU, SQUARE_BADGE_CORNER, SQUARE_BADGE_CORNER_CHOICES, THREAT_DISPLAY_CHOICES, THREAT_DISPLAY_MODE } from './constants.mjs';
import {
  PARTY_MEMBER_DEATH_THRESHOLD_DEFAULT,
  STANDARD_ACTOR_DEATH_THRESHOLD_DEFAULT,
} from './deathThreshold.mjs';
import { CombatSettingsConfig } from './sheet/index.mjs';

/**
 * Register combat settings
 */
function registerCombatSettings(): void {
  game.settings.registerMenu(SYSTEM_ID, COMBAT_MENU, {
    name: 'srd35e.SETTINGS.Combat.Name',
    label: 'srd35e.SETTINGS.Combat.Label',
    hint: 'srd35e.SETTINGS.Combat.Hint',
    icon: 'fas fa-swords',
    type: CombatSettingsConfig as unknown as ConstructorOf<foundry.applications.api.ApplicationV2>,
    restricted: true,
  });
  game.settings.register(SYSTEM_ID, COMBAT_KEYS.AUTOSIZE_WEAPONS, {
    name: 'srd35e.SETTINGS.AutosizeWeapons.Name',
    hint: 'srd35e.SETTINGS.AutosizeWeapons.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.AUTO_SCALE_ATTACKS_BAB, {
    name: 'srd35e.SETTINGS.AutoScaleAttacksBab.Name',
    hint: 'srd35e.SETTINGS.AutoScaleAttacksBab.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.PARTY_MEMBER_DEATH_THRESHOLD, {
    name: 'srd35e.SETTINGS.PartyMemberDeathThreshold.Name',
    hint: 'srd35e.SETTINGS.PartyMemberDeathThreshold.Hint',
    scope: 'world',
    config: false,
    type: String,
    default: PARTY_MEMBER_DEATH_THRESHOLD_DEFAULT,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.STANDARD_ACTOR_DEATH_THRESHOLD, {
    name: 'srd35e.SETTINGS.StandardActorDeathThreshold.Name',
    hint: 'srd35e.SETTINGS.StandardActorDeathThreshold.Hint',
    scope: 'world',
    config: false,
    type: String,
    default: STANDARD_ACTOR_DEATH_THRESHOLD_DEFAULT,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.DISABLE_AMMO_TRACKING, {
    name: 'srd35e.SETTINGS.DisableAmmoTracking.Name',
    hint: 'srd35e.SETTINGS.DisableAmmoTracking.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: false,
    requiresReload: true,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.USE_AUTO_AMMO_RECOVERY, {
    name: 'srd35e.SETTINGS.AutoAmmoRecovery.Name',
    hint: 'srd35e.SETTINGS.AutoAmmoRecovery.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.NO_AUTO_SPELLPOINTS_COST, {
    name: 'srd35e.SETTINGS.NoAutoSpellpointsCost.Name',
    hint: 'srd35e.SETTINGS.NoAutoSpellpointsCost.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: false,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.SPELLPOINT_COST_FORMULA, {
    name: 'srd35e.SETTINGS.SpellpointCostFormula.Name',
    hint: 'srd35e.SETTINGS.SpellpointCostFormula.Hint',
    scope: 'world',
    config: false,
    type: String,
    default: '',
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.SHOW_FULL_ATTACK_CHAT_CARD, {
    name: 'srd35e.SETTINGS.ShowFullAttackChatCard.Name',
    hint: 'srd35e.SETTINGS.ShowFullAttackChatCard.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: false,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.REPEAT_ANIMATIONS, {
    name: 'srd35e.SETTINGS.RepeatAnimations.Name',
    hint: 'srd35e.SETTINGS.RepeatAnimations.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: false,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.THREATENED_SHOW_SQUARES, {
    name: 'srd35e.SETTINGS.ThreatenedShowSquares.Name',
    hint: 'srd35e.SETTINGS.ThreatenedShowSquares.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true,
    onChange: () => {
      game.socket?.emit(`system.${SYSTEM_ID}`, { eventType: 'redrawCanvas' });
    },
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.THREATENED_DISPLAY_MODE, {
    name: 'srd35e.SETTINGS.ThreatenedDisplayMode.Name',
    hint: 'srd35e.SETTINGS.ThreatenedDisplayMode.Hint',
    scope: 'world',
    config: false,
    type: String,
    choices: THREAT_DISPLAY_CHOICES,
    default: THREAT_DISPLAY_MODE.COMBAT_ONLY,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.SQUARE_BADGE_CORNER, {
    name: 'srd35e.SETTINGS.SquareBadgeCorner.Name',
    hint: 'srd35e.SETTINGS.SquareBadgeCorner.Hint',
    scope: 'world',
    config: false,
    type: String,
    choices: SQUARE_BADGE_CORNER_CHOICES,
    default: SQUARE_BADGE_CORNER.UPPER_LEFT,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.AUTOMATE_FLANKING_THREAT, {
    name: 'srd35e.SETTINGS.AutomateFlankingThreat.Name',
    hint: 'srd35e.SETTINGS.AutomateFlankingThreat.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: false,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.RANDOMIZE_HP, {
    name: 'srd35e.SETTINGS.RandomizeHp.Name',
    hint: 'srd35e.SETTINGS.RandomizeHp.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: false,
  });

  game.settings.register(SYSTEM_ID, COMBAT_KEYS.ENFORCE_SINGLE_MATERIAL, {
    name: 'srd35e.SETTINGS.EnforceSingleMaterial.Name',
    hint: 'srd35e.SETTINGS.EnforceSingleMaterial.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true,
  });

  // poc.10 Story E: dev-convenience default (true) so the Roll Defense Dialog's Apply flow is
  // exercisable without extra clicks during poc/alpha; flip to false at release.
  game.settings.register(SYSTEM_ID, COMBAT_KEYS.PLAYER_SELF_DEFENSE, {
    name: 'srd35e.SETTINGS.PlayerSelfDefense.Name',
    hint: 'srd35e.SETTINGS.PlayerSelfDefense.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true,
  });

  // House-rule variant (Rolled Defense): replaces AC's flat +10 base with a 1d20 roll. Off by
  // default; dev-convenience default (true) during poc/alpha, same rationale as above.
  game.settings.register(SYSTEM_ID, COMBAT_KEYS.ROLLED_DEFENSE_VARIANT, {
    name: 'srd35e.SETTINGS.RolledDefenseVariant.Name',
    hint: 'srd35e.SETTINGS.RolledDefenseVariant.Hint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true,
  });
}

export {
  registerCombatSettings,
};
