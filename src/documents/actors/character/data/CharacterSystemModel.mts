import { CreatureSystemModel } from '@actors/creature/index.mjs';
import { requiredBooleanField, useSrd35eField } from '@fields/fieldBuilders.mjs';

import type { CharacterSystemData } from './CharacterSystemData.mjs';

const {
  SchemaField,
  NumberField,
} = foundry.data.fields;

class CharacterSystemModel extends CreatureSystemModel {
  static override LOCALIZATION_PREFIXES = [...super.LOCALIZATION_PREFIXES, 'srd35e.CHARACTER'];

  static override defineSchema(): Record<string, any> {
    const schema = super.defineSchema();

    schema.xp = new SchemaField({
      value: useSrd35eField(
        new NumberField<number, number, true, false, true>({ required: true, nullable: false, initial: 0 }),
        { familiar: { aliases: ['experience'] }, maskable: false }
      ),
    });

    schema.isPartyMember = useSrd35eField(requiredBooleanField(false), { maskable: false });

    return schema;
  }
}

interface CharacterSystemModel extends CharacterSystemData {}

export {
  CharacterSystemModel,
};
