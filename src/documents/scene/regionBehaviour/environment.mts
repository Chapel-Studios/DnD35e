import type { ModelPropsFromSchema, SetField, SourceFromSchema, StringField } from '@common/data/fields.mjs';

import { RegionBehaviorSrd35e } from './RegionBehaviorSrd35e.mjs';

type EnvironmentTypeSchema = {
    environmentTypes: SetField<StringField<string, string, true>>;
    mode: StringField<'add' | 'remove' | 'override', 'add' | 'remove' | 'override', true>;
};

type EnvironmentTypeData = ModelPropsFromSchema<EnvironmentTypeSchema>;
type EnvironmentTypeSource = SourceFromSchema<EnvironmentTypeSchema>;

class EnvironmentBehaviorType extends foundry.data.regionBehaviors.RegionBehaviorType<
    EnvironmentTypeSchema,
    RegionBehaviorSrd35e | null
> {
}

export { EnvironmentBehaviorType };
export type { EnvironmentTypeData, EnvironmentTypeSource };
