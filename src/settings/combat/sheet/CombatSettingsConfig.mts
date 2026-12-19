/**
 * Vue-based Combat Settings Configuration Dialog
 */

import { SETTINGS_CONFIG_CLASS, VUE_APP_CLASS } from '@constants/cssClasses.mjs';
import { useVueSettingsMixin, type VueSettingsRenderOptions } from '@vueApps/VueSettingsMixin.mjs';
import type { App, Component } from 'vue';
import { createApp } from 'vue';

import type { SettingsSection } from '../../core/index.mjs';
import { SYSTEM_ID } from '../../shared.mjs';
import { GenericSettingsApp } from '../../shared/sheet/index.mjs';
import { saveSystemSettings } from '../../shared/systemSettings.mjs';
import { COMBAT_KEYS, SQUARE_BADGE_CORNER_CHOICES, THREAT_DISPLAY_CHOICES } from '../constants.mjs';

// Foundry global UI reference
declare const ui: typeof foundry.ui;

const { ApplicationV2 } = foundry.applications.api;

// Create the base class with Vue mixin
const VueSettingsBase = useVueSettingsMixin<typeof ApplicationV2, Record<string, unknown>>(ApplicationV2);

/**
 * Vue-based application for configuring combat settings.
 */
class CombatSettingsConfig extends VueSettingsBase {
  static override DEFAULT_OPTIONS = foundry.utils.mergeObject(
    super.DEFAULT_OPTIONS,
    {
      id: 'srd35e-combat-config',
      tag: 'div',
      classes: [SYSTEM_ID, VUE_APP_CLASS, SETTINGS_CONFIG_CLASS],
      position: {
        width: 540,
        height: 'auto',
      },
      window: {
        title: 'srd35e.SETTINGS.Combat.Title',
        icon: 'fas fa-swords',
        resizable: true,
      },
    },
    { inplace: false }
  );

  /** Settings keys managed by this config */
  static SETTING_KEYS = Object.values(COMBAT_KEYS);

  /** Section configuration */
  static SECTIONS: SettingsSection[] = [
    {
      key: 'weapons',
      label: 'srd35e.SETTINGS.Combat.Weapons',
      fields: [
        { key: COMBAT_KEYS.AUTOSIZE_WEAPONS, label: 'srd35e.SETTINGS.AutosizeWeapons.Name', hint: 'srd35e.SETTINGS.AutosizeWeapons.Hint', type: 'boolean' },
        { key: COMBAT_KEYS.AUTO_SCALE_ATTACKS_BAB, label: 'srd35e.SETTINGS.AutoScaleAttacksBab.Name', hint: 'srd35e.SETTINGS.AutoScaleAttacksBab.Hint', type: 'boolean' },
        { key: COMBAT_KEYS.ENFORCE_SINGLE_MATERIAL, label: 'srd35e.SETTINGS.EnforceSingleMaterial.Name', hint: 'srd35e.SETTINGS.EnforceSingleMaterial.Hint', type: 'boolean' },
      ],
    },
    {
      key: 'deathAndDying',
      label: 'srd35e.SETTINGS.Combat.DeathAndDying',
      fields: [
        { key: COMBAT_KEYS.PARTY_MEMBER_DEATH_THRESHOLD, label: 'srd35e.SETTINGS.PartyMemberDeathThreshold.Name', hint: 'srd35e.SETTINGS.PartyMemberDeathThreshold.Hint', type: 'formula' },
        { key: COMBAT_KEYS.STANDARD_ACTOR_DEATH_THRESHOLD, label: 'srd35e.SETTINGS.StandardActorDeathThreshold.Name', hint: 'srd35e.SETTINGS.StandardActorDeathThreshold.Hint', type: 'formula' },
      ],
    },
    {
      key: 'ammunition',
      label: 'srd35e.SETTINGS.Combat.Ammunition',
      fields: [
        { key: COMBAT_KEYS.DISABLE_AMMO_TRACKING, label: 'srd35e.SETTINGS.DisableAmmoTracking.Name', hint: 'srd35e.SETTINGS.DisableAmmoTracking.Hint', type: 'boolean' },
        { key: COMBAT_KEYS.USE_AUTO_AMMO_RECOVERY, label: 'srd35e.SETTINGS.UseAutoAmmoRecovery.Name', hint: 'srd35e.SETTINGS.UseAutoAmmoRecovery.Hint', type: 'boolean' },
      ],
    },
    {
      key: 'spellpoints',
      label: 'srd35e.SETTINGS.Combat.Spellpoints',
      fields: [
        { key: COMBAT_KEYS.NO_AUTO_SPELLPOINTS_COST, label: 'srd35e.SETTINGS.NoAutoSpellpointsCost.Name', hint: 'srd35e.SETTINGS.NoAutoSpellpointsCost.Hint', type: 'boolean' },
        { key: COMBAT_KEYS.SPELLPOINT_COST_FORMULA, label: 'srd35e.SETTINGS.SpellpointCostFormula.Name', hint: 'srd35e.SETTINGS.SpellpointCostFormula.Hint', type: 'string' },
      ],
    },
    {
      key: 'automation',
      label: 'srd35e.SETTINGS.Combat.Automation',
      fields: [
        { key: COMBAT_KEYS.SHOW_FULL_ATTACK_CHAT_CARD, label: 'srd35e.SETTINGS.ShowFullAttackChatCard.Name', hint: 'srd35e.SETTINGS.ShowFullAttackChatCard.Hint', type: 'boolean' },
        { key: COMBAT_KEYS.REPEAT_ANIMATIONS, label: 'srd35e.SETTINGS.RepeatAnimations.Name', hint: 'srd35e.SETTINGS.RepeatAnimations.Hint', type: 'boolean' },
        { key: COMBAT_KEYS.AUTOMATE_FLANKING_THREAT, label: 'srd35e.SETTINGS.AutomateFlankingThreat.Name', hint: 'srd35e.SETTINGS.AutomateFlankingThreat.Hint', type: 'boolean' },
        { key: COMBAT_KEYS.THREATENED_SHOW_SQUARES, label: 'srd35e.SETTINGS.ThreatenedShowSquares.Name', hint: 'srd35e.SETTINGS.ThreatenedShowSquares.Hint', type: 'boolean' },
        {
          key: COMBAT_KEYS.THREATENED_DISPLAY_MODE,
          label: 'srd35e.SETTINGS.ThreatenedDisplayMode.Name',
          hint: 'srd35e.SETTINGS.ThreatenedDisplayMode.Hint',
          type: 'string',
          choices: Object.entries(THREAT_DISPLAY_CHOICES).map(([value, label]) => ({ value, label })),
        },
        {
          key: COMBAT_KEYS.SQUARE_BADGE_CORNER,
          label: 'srd35e.SETTINGS.SquareBadgeCorner.Name',
          hint: 'srd35e.SETTINGS.SquareBadgeCorner.Hint',
          type: 'string',
          choices: Object.entries(SQUARE_BADGE_CORNER_CHOICES).map(([value, label]) => ({ value, label })),
        },
        { key: COMBAT_KEYS.RANDOMIZE_HP, label: 'srd35e.SETTINGS.RandomizeHp.Name', hint: 'srd35e.SETTINGS.RandomizeHp.Hint', type: 'boolean' },
      ],
    },
    {
      key: 'defense',
      label: 'srd35e.SETTINGS.Combat.Defense',
      fields: [
        { key: COMBAT_KEYS.PLAYER_SELF_DEFENSE, label: 'srd35e.SETTINGS.PlayerSelfDefense.Name', hint: 'srd35e.SETTINGS.PlayerSelfDefense.Hint', type: 'boolean' },
        { key: COMBAT_KEYS.ROLLED_DEFENSE_VARIANT, label: 'srd35e.SETTINGS.RolledDefenseVariant.Name', hint: 'srd35e.SETTINGS.RolledDefenseVariant.Hint', type: 'boolean' },
      ],
    },
  ];

  constructor(...args: any[]) {
    super(...args);

    // Load current settings values
    const data: Record<string, unknown> = {};
    for (const key of CombatSettingsConfig.SETTING_KEYS) {
      data[key] = game.settings.get(SYSTEM_ID, key);
    }
    this.initializeReactiveData(data);
  }

  protected override get vueComponent(): Component {
    return GenericSettingsApp;
  }

  protected override _createVueApp(renderOptions: VueSettingsRenderOptions): App {
    return createApp(this.vueComponent, {
      context: {
        ...this.context,
        renderOptions,
      },
      sections: CombatSettingsConfig.SECTIONS,
      onUpdateData: (path: string, value: unknown) => {
        this.updateData(path, value);
      },
    });
  }

  protected override async _replaceHTML(
    result: object,
    content: HTMLElement,
    options: VueSettingsRenderOptions
  ): Promise<void> {
    await super._replaceHTML(result, content, options);

    if (this.vueApp && this.vueRoot) {
      this.vueRoot.addEventListener('submit', () => this.#onSave());
    }
  }

  async #onSave(): Promise<void> {
    const data = this.getData();

    try {
      await saveSystemSettings(CombatSettingsConfig.SETTING_KEYS, data);

      ui.notifications.info(game.i18n.localize('srd35e.SETTINGS.ChangesSaved'));
      await this.close();
    } catch (error) {
      console.error('Failed to save combat settings:', error);
      ui.notifications.error(game.i18n.localize('srd35e.SETTINGS.SaveError'));
    }
  }
}

export { CombatSettingsConfig };
