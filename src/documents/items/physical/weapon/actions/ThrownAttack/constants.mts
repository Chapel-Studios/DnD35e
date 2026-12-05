import type { SelectOption } from '@vc/fields/index.mjs';

import { RANGED_WEAPON_PROPERTIES, RANGED_WEAPON_PROPERTY, RANGED_WEAPON_PROPERTY_LOCALIZED } from '../RangedAttack/constants.mjs';

const WEAPON_PROPERTY_RANGED_RETURNING = 'rangedReturning' as const;
const WEAPON_PROPERTY_RANGED_USES_STR_ATTACK = 'rangedUsesStrForAtk' as const;

const THROWN_WEAPON_PROPERTIES = [
  ...RANGED_WEAPON_PROPERTIES,
  WEAPON_PROPERTY_RANGED_RETURNING,
  WEAPON_PROPERTY_RANGED_USES_STR_ATTACK,
] as const;
type ThrownWeaponProperty = (typeof THROWN_WEAPON_PROPERTIES)[number];

const THROWN_WEAPON_PROPERTY = {
  ...RANGED_WEAPON_PROPERTY,
  RANGED_RETURNING: WEAPON_PROPERTY_RANGED_RETURNING,
  RANGED_USES_STR_ATTACK: WEAPON_PROPERTY_RANGED_USES_STR_ATTACK,
} as const;

const THROWN_WEAPON_PROPERTY_LOCALIZED: Record<ThrownWeaponProperty, string> = {
  ...RANGED_WEAPON_PROPERTY_LOCALIZED,
  [WEAPON_PROPERTY_RANGED_RETURNING]: 'srd35e.WEAPON.Property.returning',
  [WEAPON_PROPERTY_RANGED_USES_STR_ATTACK]: 'srd35e.WEAPON.Property.rangedUsesStrForAtk',
};

const thrownWeaponPropertySelectOptions: SelectOption<ThrownWeaponProperty>[] = THROWN_WEAPON_PROPERTIES.map((value) => ({
  value,
  label: THROWN_WEAPON_PROPERTY_LOCALIZED[value],
}));

export type {
  ThrownWeaponProperty,
};

export {
  THROWN_WEAPON_PROPERTIES,
  THROWN_WEAPON_PROPERTY,
  THROWN_WEAPON_PROPERTY_LOCALIZED,
  thrownWeaponPropertySelectOptions,
};
