import type { RangedWeaponProperty } from '../RangedAttack/constants.mjs';
import type { RangedAttackData, RangedAttackSourceData } from '../RangedAttack/RangedAttackSourceData.mjs';

type ProjectileAttackSourceBase = {
  isAmmoRequired: boolean;
  allowedAmmoBaseTypes: string[];
  strRating: number;
  properties: RangedWeaponProperty[];
}

type ProjectileAttackSourceData = Omit<RangedAttackSourceData, 'properties'>
  & ProjectileAttackSourceBase;

interface ProjectileAttackData extends Omit<RangedAttackData, 'properties'>,
  Omit<ProjectileAttackSourceBase, 'properties' | 'allowedAmmoBaseTypes'>
{
  properties: Set<RangedWeaponProperty>;
  allowedAmmoBaseTypes: Set<string>;
}

export type { ProjectileAttackData, ProjectileAttackSourceData };
