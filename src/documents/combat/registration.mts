/**
 * Registration for the Combat/Combatant document classes.
 *
 * @module
 */
import { registerAmmoRequests } from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import { AMMO_RECOVERY_FLAG } from '@items/physical/ammo/logic/ammoRecoveryQueue.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import { registerProvocationDetection } from './aoo/detection.mjs';
import { registerAoOCards } from './aoo/rounds.mjs';
import { registerBonusRoundRequests } from './bonusRoundRequests.mjs';
import { CombatantConfigSrd35e } from './combatant/CombatantConfigSrd35e.mjs';
import { CombatantSrd35e } from './combatant/CombatantSrd35e.mjs';
import { CombatSrd35e } from './CombatSrd35e.mjs';
import { CombatTrackerSrd35e } from './CombatTrackerSrd35e.mjs';

export const registerCombat = () => {
  registerAmmoRequests();
  registerBonusRoundRequests();
  registerProvocationDetection();
  registerAoOCards();
  foundry.helpers.Hooks.once('init', () => {
    CONFIG.Combat.documentClass = CombatSrd35e;
    CONFIG.Combatant.documentClass = CombatantSrd35e;
    CONFIG.ui.combat = CombatTrackerSrd35e;

    // Combatant has no subtypes, so no `types` option is needed (see `DocumentSheetConfig.registerSheet`).
    foundry.applications.apps.DocumentSheetConfig.registerSheet(foundry.documents.Combatant, SYSTEM_ID, CombatantConfigSrd35e, {
      makeDefault: true,
    });
  });
  foundry.helpers.Hooks.on('updateCombat', (combat, changes) => {
    if (ui.combat.viewed?.id === combat.id && (
      foundry.utils.getProperty(changes, `flags.${SYSTEM_ID}.bonusRounds`) !== undefined
      || foundry.utils.getProperty(changes, `flags.${SYSTEM_ID}.${AMMO_RECOVERY_FLAG}`) !== undefined
    )) {
      ui.combat.render();
    }
  });
};
