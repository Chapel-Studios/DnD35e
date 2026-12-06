import type { WeaponAttackRollDialogData, WeaponAttackRollDialogResult } from '../WeaponAttackRollDialog/types.mts';
/** An ammo option available for the acting action's `range.ammoType` — populated by Story F. */
interface AmmoOption {
  itemUuid: string;
  name: string;
  quantity: number;
}

interface RangedAttackRollDialogData extends WeaponAttackRollDialogData {
  /** Action-eligible ammunition choices. */
  ammoOptions?: AmmoOption[];
  ammo?: string | null;
}

interface RangedAttackRollDialogResult extends WeaponAttackRollDialogResult {
  /** The selected ammo for the ranged attack — present only when `RangedAttackRollDialogData.ammoOptions` was provided. */
  ammo?: string | null;
  selectedAmmo?: {
    itemUuid: string;
    name: string;
  } | null;
}

export type {
  AmmoOption,
  RangedAttackRollDialogData,
  RangedAttackRollDialogResult,
};
