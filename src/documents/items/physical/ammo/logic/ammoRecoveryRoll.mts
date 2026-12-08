interface AmmoRecoveryRoll {
  roll: number;
  recovered: boolean;
}

async function rollAmmoRecovery(chance: number): Promise<AmmoRecoveryRoll> {
  if (!Number.isInteger(chance) || chance < 0 || chance > 100) {
    throw new Error('Ammunition recovery chance must be an integer between 0 and 100.');
  }
  const result = await new Roll('1d100').evaluate();
  const roll = result.total;
  if (roll === null || !Number.isInteger(roll) || roll < 1 || roll > 100) {
    throw new Error('Ammunition recovery roll did not produce a valid d100 result.');
  }
  return { roll, recovered: roll <= chance };
}

export { rollAmmoRecovery };
export type { AmmoRecoveryRoll };
