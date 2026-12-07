import { requiredBooleanField, requiredNullableStringField, useSrd35eField } from '@fields/fieldBuilders.mjs';
import type { FormulaField } from '@helpers/formulae/FormulaField.mjs';
import { PhysicalItemSystemModel } from '@items/physical/physicalItem/data/PhysicalItemSystemModel.mjs';

import type { AmmoSystemData } from './AmmoSystemData.mjs';

class AmmoSystemModel extends PhysicalItemSystemModel {
  static override LOCALIZATION_PREFIXES = [
    ...super.LOCALIZATION_PREFIXES,
    'srd35e.AMMO',
  ];

  static override defineSchema() {
    const schema = super.defineSchema();

    (schema.nameFormula as FormulaField).formulaContexts = [
      { contextName: 'Owner', resolvePath: 'parent', documentType: 'Actor', fallbackSubtypes: ['character'], aliases: ['Parent'] },
    ];

    schema.recoveryChance = new foundry.data.fields.NumberField<number, number, true, false, true>({
      required: true,
      nullable: false,
      initial: 50,
      integer: true,
      min: 0,
      max: 100,
    });
    schema.isBaseAmmoType = useSrd35eField(requiredBooleanField(false));
    schema.ammoType = useSrd35eField(
      requiredNullableStringField(),
      { 
        familiar: { aliases: ['subtype'] },
      });

    return schema;
  }
}

interface AmmoSystemModel extends AmmoSystemData {}

export { AmmoSystemModel };
