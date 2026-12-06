
// Weapon Properties

import type { SelectOption } from '@vc/fields/formGroups/types.mjs';

import { WEAPON_PROPERTIES, WEAPON_PROPERTY, WEAPON_PROPERTY_LOCALIZED } from '../WeaponAttack/constants.mjs';

// ranged attacks must be either thrown or projectile
const RANGED_ATTACK_TYPE_PROJECTILE = 'projectile' as const;
const RANGED_ATTACK_TYPE_THROWN = 'thrown' as const;

const RANGED_ATTACK_TYPES = [
  RANGED_ATTACK_TYPE_PROJECTILE,
  RANGED_ATTACK_TYPE_THROWN,
] as const;
type RangedAttackType = (typeof RANGED_ATTACK_TYPES)[number];

const RANGED_ATTACK_TYPE = {
  PROJECTILE: RANGED_ATTACK_TYPE_PROJECTILE,
  THROWN: RANGED_ATTACK_TYPE_THROWN,
};

const RANGED_ATTACK_TYPE_LOCALIZED = {
  [RANGED_ATTACK_TYPE_PROJECTILE]: 'srd35e.WEAPON.ACTIONS.projectile',
  [RANGED_ATTACK_TYPE_THROWN]: 'srd35e.WEAPON.ACTIONS.thrown',
};

// Properties

const WEAPON_PROPERTY_RANGED_USES_STR_DAMAGE = 'rangedUsesStrForDmg' as const;
// const WEAPON_PROPERTY_RANGED_SPLASH_ATTACK = 'rangedSplashAttack' as const;
const WEAPON_PROPERTY_RANGED_CAN_USE_PRONE = 'rangedCanUseProne' as const;

const RANGED_WEAPON_PROPERTIES = [
  ...WEAPON_PROPERTIES,
  WEAPON_PROPERTY_RANGED_USES_STR_DAMAGE,
  // WEAPON_PROPERTY_RANGED_SPLASH_ATTACK,
  WEAPON_PROPERTY_RANGED_CAN_USE_PRONE,
] as const;
type RangedWeaponProperty = (typeof RANGED_WEAPON_PROPERTIES)[number];

const RANGED_WEAPON_PROPERTY = {
  ...WEAPON_PROPERTY,
  RANGED_USES_STR_DAMAGE: WEAPON_PROPERTY_RANGED_USES_STR_DAMAGE,
  // RANGED_SPLASH_ATTACK: WEAPON_PROPERTY_RANGED_SPLASH_ATTACK,
  RANGED_CAN_USE_PRONE: WEAPON_PROPERTY_RANGED_CAN_USE_PRONE,
} as const;

const RANGED_WEAPON_PROPERTY_LOCALIZED: Record<RangedWeaponProperty, string> = {
  ...WEAPON_PROPERTY_LOCALIZED,
  [WEAPON_PROPERTY_RANGED_USES_STR_DAMAGE]: 'srd35e.WEAPON.Property.rangedUsesStrForDmg',
  // [WEAPON_PROPERTY_RANGED_SPLASH_ATTACK]: 'srd35e.WEAPON.Property.splash',
  [WEAPON_PROPERTY_RANGED_CAN_USE_PRONE]: 'srd35e.WEAPON.Property.canUseProne',
};

const rangedWeaponPropertySelectOptions: SelectOption<RangedWeaponProperty>[] = RANGED_WEAPON_PROPERTIES.map((value) => ({
  value,
  label: RANGED_WEAPON_PROPERTY_LOCALIZED[value],
}));

export type {
  RangedAttackType,
  RangedWeaponProperty,
};

export {
  RANGED_ATTACK_TYPE,
  RANGED_ATTACK_TYPE_LOCALIZED,
  RANGED_ATTACK_TYPES,
  RANGED_WEAPON_PROPERTIES,
  RANGED_WEAPON_PROPERTY,
  RANGED_WEAPON_PROPERTY_LOCALIZED,
  rangedWeaponPropertySelectOptions,
};
