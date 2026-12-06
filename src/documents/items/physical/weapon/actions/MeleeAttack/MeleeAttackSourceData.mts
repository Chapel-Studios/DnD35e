import type { WeaponAttackData, WeaponAttackSourceData } from '../WeaponAttack/WeaponAttackSourceData.mjs';
import type { MeleeWeaponProperty } from './constants.mjs';

type MeleeAttackSourceBase = {
  reachLength: number;
  properties: MeleeWeaponProperty[];
};

type MeleeAttackSourceData = Omit<WeaponAttackSourceData, 'properties'>
  & MeleeAttackSourceBase;

interface MeleeAttackData extends Omit<WeaponAttackData, 'properties'>,
  Omit<MeleeAttackSourceBase, 'properties'>
{
  properties: Set<MeleeWeaponProperty>;
}

export type { MeleeAttackData, MeleeAttackSourceData };
