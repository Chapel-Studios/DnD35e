import { useWeaponAttackRollDialogStore, type WeaponAttackRollDialogStore } from '../WeaponAttackRollDialog/WeaponAttackRollDialogStore.mjs';
import type { MeleeAttackRollDialogContext } from './types.mjs';

function useMeleeAttackRollDialogStore(context: MeleeAttackRollDialogContext) {
  const base = useWeaponAttackRollDialogStore(context);
  return {
    ...base,
  };
}

interface MeleeAttackRollDialogStore extends WeaponAttackRollDialogStore {}

export type { MeleeAttackRollDialogStore };
export { useMeleeAttackRollDialogStore };
