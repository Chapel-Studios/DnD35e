import { CurrencyField } from '@fields/currency/CurrencyField.mjs';
import {
  derivedNumberField,
  requiredBooleanField,
  requiredTypedStringField,
  useSrd35eField,
} from '@fields/fieldBuilders.mjs';
import { CurrencyData } from '@fields/index.mjs';
import type { FormulaField } from '@helpers/formulae/FormulaField.mjs';
import { ammoItemType, containerItemType, PHYSICAL_ITEM_TYPES, weaponItemType } from '@items/itemTypes.mjs';
import { PhysicalItemSystemModel } from '@items/physical/physicalItem/data/PhysicalItemSystemModel.mjs';

import { CONTAINER_TYPE, CONTAINER_TYPES } from './constants.mjs';
import type { ContainerSystemData } from './ContainerSystemData.mjs';

const {
  fields: {
    NumberField,
    SchemaField,
    SetField,
    StringField,
  },
} = foundry.data;

/**
 * System model for container items (backpacks, bags of holding, etc.).
 * Branches off {@link PhysicalItemSystemModel} — containers are not equippable.
 * contentsWeight and contentsCount are populated by item-contribution AEs that
 * contained items push onto this bag during _onUpdate.
 */
class ContainerSystemModel extends PhysicalItemSystemModel {
  static override LOCALIZATION_PREFIXES = [...super.LOCALIZATION_PREFIXES, 'srd35e.CONTAINER'];

  static override defineSchema (): Record<string, any> {
    const schema = super.defineSchema();

    // Declare Owner context on inherited nameFormula (matches Weapon's pattern)
    (schema.nameFormula as FormulaField).formulaContexts = [
      { contextName: 'Owner', resolvePath: 'parent', documentType: 'Actor', fallbackSubtypes: ['character'], aliases: ['Parent'] },
    ];

    schema.containerType = useSrd35eField(requiredTypedStringField(CONTAINER_TYPES, CONTAINER_TYPE.BAG));
    schema.maxContentWeight = useSrd35eField(new NumberField({ required: true, nullable: true, initial: null, min: 0 }));
    schema.maxContentCount = useSrd35eField(new NumberField({ required: true, nullable: true, initial: null, min: 0, integer: true }));
    schema.contentsAreWeightless = useSrd35eField(requiredBooleanField(false));
    schema.containedCurrency = useSrd35eField(new CurrencyField());
    schema.allowsCurrency = useSrd35eField(requiredBooleanField(true));
    schema.allowedItemTypes = useSrd35eField(new SetField(new StringField({ choices: [...PHYSICAL_ITEM_TYPES] }), { required: true, nullable: true, initial: null }));
    schema.allowedItemSubtypes = useSrd35eField(new SchemaField({
      [weaponItemType]: useSrd35eField(new SetField(new StringField(), { required: true, nullable: true, initial: null })),
      [ammoItemType]: useSrd35eField(new SetField(new StringField(), { required: true, nullable: true, initial: null })),
      [containerItemType]: useSrd35eField(new SetField(new StringField({ choices: [...CONTAINER_TYPES] }), { required: true, nullable: true, initial: null })),
    }));

    // Derived (persisted: false) — recomputed each cycle from contained items.
    schema.contentsWeight = derivedNumberField(0);
    schema.contentsCount = derivedNumberField(0);
    schema.contentsValue = useSrd35eField(new CurrencyField({ persisted: false }));
    return schema;
  }

  override prepareBaseData() {
    super.prepareBaseData();

    this.contentsWeight = 0;
    this.contentsCount = 0;
    this.contentsValue = new CurrencyData();
  }

  /**
   * Derived: true when contents exceed capacity. Computed lazily so it always
   * reflects the final contentsWeight after AE application (prepareDerivedData
   * is sealed, so there is no post-AE hook to write a stored field).
   */
  get isOverCapacity (): boolean {
    return this.maxContentWeight !== null && this.contentsWeight > this.maxContentWeight;
  }

  override prepareDerivedData() {
    super.prepareDerivedData();

    if (this.containerType === CONTAINER_TYPE.PURSE) this.allowsCurrency = true;
  }
}

interface ContainerSystemModel extends ContainerSystemData {}

export { ContainerSystemModel };
