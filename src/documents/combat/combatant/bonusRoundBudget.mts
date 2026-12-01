import { AOO_ACTION, FULL_ROUND_ACTION, MOVE_ACTION, STANDARD_ACTION } from '@constants/actionEconomy.mjs';
import { MAIN_HAND_EQUIP_SLOT, OFF_HAND_EQUIP_SLOT } from '@constants/equipmentSlots.mjs';
import type { BonusRound, BonusRoundGrant } from '@documents/combat/bonusRounds.mjs';
import { BONUS_ROUND_GRANTS } from '@documents/combat/bonusRounds.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import type { CombatantActionEconomy } from './combatantActionEconomy.mjs';
import type { CombatantDnd35e } from './CombatantDnd35e.mjs';
import type { MovementSession } from './movementSession.mjs';

const BONUS_ROUND_BUDGETS_FLAG = 'bonusRoundBudgets';

interface BonusRoundBudget {
  economy: CombatantActionEconomy;
  movementSession?: MovementSession;
  aooAvailable: boolean;
  twoWeaponFighting?: boolean;
}

function budgetPath(combatant: CombatantDnd35e, roundId: string): string {
  if (!/^[a-zA-Z0-9]+$/.test(roundId) || !/^[a-zA-Z0-9]+$/.test(combatant.id)) {
    throw new Error('Invalid bonus-round budget identity.');
  }
  return `${BONUS_ROUND_BUDGETS_FLAG}.${combatant.id}.${roundId}`;
}

function budgetCombat(combatant: CombatantDnd35e) {
  if (!combatant.combat) throw new Error('Bonus-round combatant has no combat.');
  return combatant.combat;
}

function getBonusRoundBudget(combatant: CombatantDnd35e, roundId: string): BonusRoundBudget {
  const budget = budgetCombat(combatant).getFlag(SYSTEM_ID, budgetPath(combatant, roundId)) as BonusRoundBudget | undefined;
  if (!budget) throw new Error(`Missing bonus-round budget: ${roundId}`);
  const { economy } = budget;
  if (
    typeof budget.aooAvailable !== 'boolean'
    || (budget.twoWeaponFighting !== undefined && typeof budget.twoWeaponFighting !== 'boolean')
    || !economy?.actions
    || !economy.bab
    || !economy.used
    || [economy.actions.standard, economy.actions.move, economy.actions.swift, economy.actions.aoo].some(value => !Number.isInteger(value) || value < 0)
    || [economy.bab[MAIN_HAND_EQUIP_SLOT], economy.bab[OFF_HAND_EQUIP_SLOT]].some(value => !Number.isFinite(value))
    || [economy.used.standard, economy.used.move, economy.used.swift, economy.used.standardAttackUsed, economy.used.movedAfterAttack, economy.used.chargedThisTurn].some(value => typeof value !== 'boolean')
  ) throw new Error(`Invalid bonus-round budget: ${roundId}`);
  return budget;
}

async function initializeBonusRoundBudget(
  combatant: CombatantDnd35e,
  roundId: string,
  grants: readonly BonusRoundGrant[],
  baseAttackBonus: number,
  pendingRound?: BonusRound
): Promise<void> {
  const combat = budgetCombat(combatant);
  const path = budgetPath(combatant, roundId);
  if (
    combat.getFlag(SYSTEM_ID, path) !== undefined
    && (!pendingRound || !pendingRound.roundIds.includes(roundId) || pendingRound.status !== 'pending'
      || !pendingRound.participants.some(participant => participant.combatantId === combatant.id))
  ) throw new Error(`Bonus-round budget already exists: ${roundId}`);
  if (!grants.length || grants.some(grant => !BONUS_ROUND_GRANTS.includes(grant)) || new Set(grants).size !== grants.length) {
    throw new Error('Invalid or duplicate bonus-round grant.');
  }
  if (!Number.isFinite(baseAttackBonus)) throw new Error('Invalid base attack bonus.');
  const standard = Number(grants.includes(FULL_ROUND_ACTION)) + Number(grants.includes(STANDARD_ACTION));
  const move = Number(grants.includes(FULL_ROUND_ACTION)) + Number(grants.includes(MOVE_ACTION));
  const budget: BonusRoundBudget = {
    economy: {
      actions: { standard, move, swift: 0, aoo: 0 },
      bab: { [MAIN_HAND_EQUIP_SLOT]: baseAttackBonus, [OFF_HAND_EQUIP_SLOT]: baseAttackBonus },
      used: {
        standard: standard === 0,
        move: move === 0,
        swift: true,
        standardAttackUsed: false,
        movedAfterAttack: false,
        chargedThisTurn: false,
      },
    },
    aooAvailable: grants.includes(AOO_ACTION),
  };
  await combat.setFlag(SYSTEM_ID, path, budget);
}

async function setBonusRoundEconomy(combatant: CombatantDnd35e, roundId: string, economy: CombatantActionEconomy): Promise<void> {
  getBonusRoundBudget(combatant, roundId);
  await budgetCombat(combatant).setFlag(SYSTEM_ID, `${budgetPath(combatant, roundId)}.economy`, economy);
}

async function setBonusRoundMovementSession(combatant: CombatantDnd35e, roundId: string, session: MovementSession): Promise<void> {
  getBonusRoundBudget(combatant, roundId);
  await budgetCombat(combatant).setFlag(SYSTEM_ID, `${budgetPath(combatant, roundId)}.movementSession`, session);
}

async function setBonusRoundTwoWeaponFighting(combatant: CombatantDnd35e, roundId: string, enabled: boolean): Promise<void> {
  getBonusRoundBudget(combatant, roundId);
  await budgetCombat(combatant).setFlag(SYSTEM_ID, `${budgetPath(combatant, roundId)}.twoWeaponFighting`, enabled);
}

export {
  getBonusRoundBudget,
  initializeBonusRoundBudget,
  setBonusRoundEconomy,
  setBonusRoundMovementSession,
  setBonusRoundTwoWeaponFighting,
};
export type { BonusRoundBudget };
