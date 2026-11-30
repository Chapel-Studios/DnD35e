import type { WeaponAttackData, WeaponAttackSourceData } from '../WeaponAttack/WeaponAttackSourceData.mjs';
import type { RangedWeaponProperty } from './constants.mjs';

type RangedAttackSourceBase = {
  rangeIncrement: number;
  properties: RangedWeaponProperty[];
};

type RangedAttackSourceData = Omit<WeaponAttackSourceData, 'properties'>
  & RangedAttackSourceBase;


interface RangedAttackData extends Omit<WeaponAttackData, 'properties'>,
  Omit<RangedAttackSourceBase, 'properties'>
{
  properties: Set<RangedWeaponProperty>;
}

export type { RangedAttackData, RangedAttackSourceData };
