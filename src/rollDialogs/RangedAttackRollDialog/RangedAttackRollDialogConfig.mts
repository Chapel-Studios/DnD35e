/**
 * Vue-based ranged weapon attack roll dialog (poc.10 Story D refactor) — everything
 * `MeleeAttackRollDialogConfig` has, plus ranged distance and ammo selection. Both extend
 * `WeaponAttackRollDialogConfig`; Ranged supplies its own wider `TData`/`TResult` since
 * Melee's defaults don't include ranged-specific state.
 */
import type { DocumentContext } from '@helpers/formulae/index.mjs';
import type { FamiliarSchema } from '@helpers/formulae/types.mjs';
import type { Component } from 'vue';

import { useWeaponAttackRollDialogConfig } from '../WeaponAttackRollDialog/WeaponAttackRollDialogConfig.mjs';
import RangedAttackRollDialog from './RangedAttackRollDialog.vue';
import type { RangedAttackRollDialogData, RangedAttackRollDialogResult } from './types.mts';

class RangedAttackRollDialogConfig extends useWeaponAttackRollDialogConfig<RangedAttackRollDialogData, RangedAttackRollDialogResult>() {
  static override DEFAULT_OPTIONS = foundry.utils.mergeObject(
    super.DEFAULT_OPTIONS,
    {
      // `{id}` substituted with a per-instance uniqueId — lets any number of these dialogs
      // (and save/melee/other roll dialogs) stay open simultaneously. See RollDialogConfigBase.
      id: 'srd35e-ranged-attack-roll-dialog-{id}',
    },
    { inplace: false }
  );

  protected override get vueComponent(): Component {
    return RangedAttackRollDialog;
  }

  /**
   * Open the dialog and resolve once the user rolls, cancels, or closes it.
   */
  static async roll(
    data: RangedAttackRollDialogData,
    formulaContext: Record<string, DocumentContext>,
    formulaContexts: FamiliarSchema
  ): Promise<RangedAttackRollDialogResult | null> {
    const dialog = new RangedAttackRollDialogConfig(data, formulaContext, formulaContexts);
    void dialog.render(true);
    return dialog.resultPromise;
  }
}

export { RangedAttackRollDialogConfig };
