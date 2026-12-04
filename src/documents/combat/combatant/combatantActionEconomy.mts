/**
 * combatantActionEconomy — per-round action-economy state for a combatant, stored in
 * `flags.srd35e.actionEconomy` (`Combatant` has no `system`/`TypeDataModel` slot in this
 * Foundry version — see phase-10-basic-combat.md §10.1). Plain functions operating on a
 * passed-in document, matching the convention already established by
 * `movementBudget.mts`/`movementActionGating.mts` rather than a stateful wrapper class.
 *
 * @module
 */
import type { Creature } from '@actors/creature/index.mjs';
import type { ActionEconomyType } from '@constants/actionEconomy.mjs';
import { AOO_ACTION, FULL_ROUND_ACTION, MOVE_ACTION, STANDARD_ACTION, SWIFT_ACTION } from '@constants/actionEconomy.mjs';
import { BOTH_HANDS_EQUIP_SLOT, MAIN_HAND_EQUIP_SLOT, OFF_HAND_EQUIP_SLOT, type WieldedHand } from '@constants/equipmentSlots.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import type { CombatTurnSnapshot } from '../combatTurnSnapshot.mjs';
import { getBonusRoundBudget, setBonusRoundEconomy, setBonusRoundTwoWeaponFighting } from './bonusRoundBudget.mjs';
import type { CombatantSrd35e } from './CombatantSrd35e.mjs';
import { getMovementSession, setMovementSession } from './movementSession.mjs';

// Action Economy

const ACTION_ECONOMY_FLAG = 'actionEconomy';
const TWO_WEAPON_FIGHTING_FLAG = 'twoWeaponFighting';

/** Undefined uses equipment detection; false explicitly opts out for this turn. */
function getTwoWeaponFightingChoice(combatant: CombatantSrd35e, bonusRoundId?: string): boolean | undefined {
  const choice = bonusRoundId === undefined
    ? combatant.getFlag(SYSTEM_ID, TWO_WEAPON_FIGHTING_FLAG)
    : getBonusRoundBudget(combatant, bonusRoundId).twoWeaponFighting;
  return typeof choice === 'boolean' ? choice : undefined;
}

/** Persists the attack dialog's explicit choice until the combatant's next turn. */
async function setTwoWeaponFightingChoice(combatant: CombatantSrd35e, enabled: boolean, bonusRoundId?: string): Promise<void> {
  if (bonusRoundId === undefined) await combatant.setFlag(SYSTEM_ID, TWO_WEAPON_FIGHTING_FLAG, enabled);
  else await setBonusRoundTwoWeaponFighting(combatant, bonusRoundId, enabled);
}

interface CombatantActionEconomy {
  actions: {
    /** Int, not bool — some feats/spells grant an extra use this round, so a pool can hold more than 1 (see `toggleActionAvailability`). */
    [STANDARD_ACTION]: number;
    [MOVE_ACTION]: number;
    /** Own pool, capped at one use per turn by default — not part of `ACTION_HIERARCHY`. */
    [SWIFT_ACTION]: number;
    aoo: number;
  };
  bab: {
    [MAIN_HAND_EQUIP_SLOT]: number;
    [OFF_HAND_EQUIP_SLOT]: number;
  };
  used: {
    [STANDARD_ACTION]: boolean;
    [MOVE_ACTION]: boolean;
    [SWIFT_ACTION]: boolean;
    /** A paid weapon attack has started this turn's attack sequence. */
    standardAttackUsed: boolean;
    fullAttackUsed?: boolean;
    attackCount?: number;
    movedAfterAttack: boolean;
    chargedThisTurn: boolean;
  };
}

const DEFAULT_ACTION_ECONOMY: CombatantActionEconomy = {
  actions: { [STANDARD_ACTION]: 1, [MOVE_ACTION]: 1, [SWIFT_ACTION]: 1, aoo: 0 },
  bab: { [MAIN_HAND_EQUIP_SLOT]: 0, [OFF_HAND_EQUIP_SLOT]: 0 },
  used: { [STANDARD_ACTION]: false, [MOVE_ACTION]: false, [SWIFT_ACTION]: false, standardAttackUsed: false, movedAfterAttack: false, chargedThisTurn: false },
};

/** Reads `flags.srd35e.actionEconomy`, applying defaults for any missing keys. */
function getActionEconomy(combatant: CombatantSrd35e, bonusRoundId?: string): CombatantActionEconomy {
  const stored = bonusRoundId !== undefined
    ? getBonusRoundBudget(combatant, bonusRoundId).economy
    : combatant.getFlag(SYSTEM_ID, ACTION_ECONOMY_FLAG) as Partial<CombatantActionEconomy> | undefined;
  return {
    actions: {
      [STANDARD_ACTION]: stored?.actions?.[STANDARD_ACTION] ?? DEFAULT_ACTION_ECONOMY.actions[STANDARD_ACTION],
      [MOVE_ACTION]: stored?.actions?.[MOVE_ACTION] ?? DEFAULT_ACTION_ECONOMY.actions[MOVE_ACTION],
      [SWIFT_ACTION]: stored?.actions?.[SWIFT_ACTION] ?? DEFAULT_ACTION_ECONOMY.actions[SWIFT_ACTION],
      aoo: stored?.actions?.aoo ?? DEFAULT_ACTION_ECONOMY.actions.aoo,
    },
    bab: { ...DEFAULT_ACTION_ECONOMY.bab, ...stored?.bab },
    used: {
      [STANDARD_ACTION]: stored?.used?.[STANDARD_ACTION] ?? DEFAULT_ACTION_ECONOMY.used[STANDARD_ACTION],
      [MOVE_ACTION]: stored?.used?.[MOVE_ACTION] ?? DEFAULT_ACTION_ECONOMY.used[MOVE_ACTION],
      [SWIFT_ACTION]: stored?.used?.[SWIFT_ACTION] ?? DEFAULT_ACTION_ECONOMY.used[SWIFT_ACTION],
      standardAttackUsed: stored?.used?.standardAttackUsed ?? DEFAULT_ACTION_ECONOMY.used.standardAttackUsed,
      ...(stored?.used?.fullAttackUsed === undefined ? {} : { fullAttackUsed: stored.used.fullAttackUsed }),
      ...(stored?.used?.attackCount === undefined ? {} : { attackCount: stored.used.attackCount }),
      movedAfterAttack: stored?.used?.movedAfterAttack ?? DEFAULT_ACTION_ECONOMY.used.movedAfterAttack,
      chargedThisTurn: stored?.used?.chargedThisTurn ?? DEFAULT_ACTION_ECONOMY.used.chargedThisTurn,
    },
  };
}

async function setActionEconomy(combatant: CombatantSrd35e, economy: CombatantActionEconomy, bonusRoundId?: string): Promise<void> {
  if (bonusRoundId !== undefined) await setBonusRoundEconomy(combatant, bonusRoundId, economy);
  else await combatant.setFlag(SYSTEM_ID, ACTION_ECONOMY_FLAG, economy);
}

/** Refills BAB and AoO, resets actions/used flags, and restores equipment-based TWF detection. */
async function resetActionEconomy(combatant: CombatantSrd35e, actor: Creature): Promise<void> {
  await setActionEconomy(combatant, {
    actions: { [STANDARD_ACTION]: 1, [MOVE_ACTION]: 1, [SWIFT_ACTION]: 1, aoo: actor.system.aooCount },
    bab: { [MAIN_HAND_EQUIP_SLOT]: actor.system.bab, [OFF_HAND_EQUIP_SLOT]  : actor.system.bab },
    used: { [STANDARD_ACTION]: false, [MOVE_ACTION]: false, [SWIFT_ACTION]: false, standardAttackUsed: false, movedAfterAttack: false, chargedThisTurn: false },
  });
  if (combatant.getFlag(SYSTEM_ID, TWO_WEAPON_FIGHTING_FLAG) !== undefined) {
    await combatant.unsetFlag(SYSTEM_ID, TWO_WEAPON_FIGHTING_FLAG);
  }
}

// Standard and Move Actions


/**
 * Ascending SRD action hierarchy this pool-based tracker currently implements — a standard
 * action can cover a move action, never the reverse. `free` never goes through this hierarchy
 * (it costs nothing by definition). A bonus-round `fullRound` request claims both a standard
 * and a move pool. Normal-turn full-round requests remain unsupported by this API.
 *
 * `swift` is tracked (its own pool, gated the same way as move/standard) but is
 * deliberately excluded from `ACTION_HIERARCHY` — it behaves like `free` (no other pool is
 * spent to cover it) except it's capped at one use per turn by its own boolean pool, and
 * that pool can never be reached by downgrading a spent move/standard request (a request
 * for `swift` only ever checks the `swift` pool, never `ACTION_HIERARCHY`'s tiers).
 */
type TrackedActionTier = typeof MOVE_ACTION | typeof STANDARD_ACTION | typeof SWIFT_ACTION;

function isTrackedActionTier(action: ActionEconomyType): action is TrackedActionTier {
  return action === MOVE_ACTION || action === STANDARD_ACTION || action === SWIFT_ACTION;
}

const ACTION_HIERARCHY: (typeof MOVE_ACTION | typeof STANDARD_ACTION)[] = [
  MOVE_ACTION,
  STANDARD_ACTION,
];

/** The pool(s) that could cover a request for `tier` — `swift` only ever covers itself (see `ACTION_HIERARCHY`'s doc comment); everything else uses the shared hierarchy. */
function tiersCovering(tier: TrackedActionTier): TrackedActionTier[] {
  return tier === SWIFT_ACTION ? [SWIFT_ACTION] : ACTION_HIERARCHY.slice(ACTION_HIERARCHY.indexOf(tier));
}

/**
 * The pools that would actually be spent for `actions` — each entry resolved to itself or a
 * higher tier per `ACTION_HIERARCHY`, with no pool reused across two entries. Requests are
 * resolved highest-requirement first (`standard` before `move`) so a scarce
 * `standard` pool is claimed by an actual standard request before a lower request
 * opportunistically borrows it. Order matches the input `actions`. Not-yet-implemented
 * tiers (see `isTrackedActionTier`) are passed through unchanged, never gated. Null if the
 * trackable subset can't be covered — e.g. a compound cost like `['move', 'standard']` (a
 * full-round action) is all-or-nothing, never partially spent.
 */
function canUseAction(combatant: CombatantSrd35e, actions: ActionEconomyType[], bonusRoundId?: string): ActionEconomyType[] | null {
  if (bonusRoundId === undefined && actions.includes(FULL_ROUND_ACTION)) return null;
  if (bonusRoundId !== undefined && actions.includes(AOO_ACTION)) throw new Error('AoO spending requires the shared AoO pool.');
  const expanded = actions.flatMap<ActionEconomyType>(action => action === FULL_ROUND_ACTION ? [MOVE_ACTION, STANDARD_ACTION] : [action]);
  const economy = getActionEconomy(combatant, bonusRoundId);
  const available = { ...economy.actions };
  const resolved = new Map<number, TrackedActionTier>();

  const trackable = expanded.flatMap((action, index) => isTrackedActionTier(action) ? [{ action, index }] : []);
  // swift isn't in ACTION_HIERARCHY (indexOf returns -1); rank it last since its resolution
  // never interacts with the other pools anyway (see tiersCovering).
  const tierRank = (tier: TrackedActionTier): number => (tier === SWIFT_ACTION ? -1 : ACTION_HIERARCHY.indexOf(tier));
  const byDescendingTier = [...trackable].sort((a, b) => tierRank(b.action) - tierRank(a.action));
  for (const { action, index } of byDescendingTier) {
    const tiers = tiersCovering(action);
    const tier = tiers.find((candidate) => available[candidate] > 0);
    if (!tier) return null;
    available[tier] -= 1;
    resolved.set(index, tier);
  }

  return expanded.map((requested, index) => {
    if (!isTrackedActionTier(requested)) return requested;
    const tier = resolved.get(index);
    if (!tier) throw new Error('Missing resolved action tier.');
    return tier;
  });
}

/** Spends `actions` (see `canUseAction`) and returns the pools actually spent, or null if the full set wasn't available (nothing is spent in that case). */
async function spendAction(combatant: CombatantSrd35e, actions: ActionEconomyType[], bonusRoundId?: string): Promise<ActionEconomyType[] | null> {
  const used = canUseAction(combatant, actions, bonusRoundId);
  if (!used) return null;
  const economy = getActionEconomy(combatant, bonusRoundId);
  for (const tier of used) {
    if (!isTrackedActionTier(tier)) continue;
    economy.actions[tier] = Math.max(0, economy.actions[tier] - 1);
    economy.used[tier] = economy.actions[tier] <= 0;
  }
  await setActionEconomy(combatant, economy, bonusRoundId);
  return used;
}

/** Inverse of spendAction — refunds the exact pools that were spent (see spendAction's return value; no hierarchy lookup needed here). */
async function refundAction(combatant: CombatantSrd35e, actions: ActionEconomyType[], bonusRoundId?: string): Promise<void> {
  const economy = getActionEconomy(combatant, bonusRoundId);
  for (const tier of actions) {
    if (tier === AOO_ACTION) {
      economy.actions[tier] += 1;
      continue;
    }
    if (!isTrackedActionTier(tier)) continue;
    economy.actions[tier] += 1;
    economy.used[tier] = economy.actions[tier] <= 0;
  }
  await setActionEconomy(combatant, economy, bonusRoundId);
}

/** Pip tiers clickable in the Combat Tracker row — the four tracked action tiers plus `aoo` (aoo has no `used` counterpart, see below). */
type ActionPipTier = TrackedActionTier | typeof AOO_ACTION;

/** GM manual override (Combat Tracker action pip click) — spends one use from the pool if any remain, otherwise refunds one back. Unifies standard/move/swift/aoo behind the same click gesture, bypassing the hierarchy resolution `spendAction`/`refundAction` perform, so a pool pushed above its normal single use (an "extra action" source) just takes an extra click to fully spend. Keeps `used[tier]` in sync for the tracked tiers so other economy consumers relying on it stay consistent. */
async function toggleActionAvailability(combatant: CombatantSrd35e, tier: ActionPipTier, bonusRoundId?: string): Promise<void> {
  if (bonusRoundId !== undefined && tier === AOO_ACTION) throw new Error('AoO spending requires the shared AoO pool.');
  const economy = getActionEconomy(combatant, bonusRoundId);
  const current = economy.actions[tier];
  economy.actions[tier] = current > 0 ? current - 1 : current + 1;
  if (isTrackedActionTier(tier)) economy.used[tier] = economy.actions[tier] <= 0;
  await setActionEconomy(combatant, economy, bonusRoundId);
}

/**
 * True only once the encounter is actually running (`combat.started`) AND this combatant
 * has rolled initiative — `_onStartTurn()` (which seeds the BAB pool from `actor.system.bab`
 * via `resetActionEconomy()`) only ever fires once a combatant reaches their own turn in the
 * order, so a combatant sitting in the tracker pre-initiative/pre-start still has the pool's
 * zeroed `DEFAULT_ACTION_ECONOMY` default — not a meaningful cap. Callers must fall back to
 * the full `actor.system.bab` (no pool gating/spending) until this returns true.
 */
function isCombatEconomyActive(combatant: CombatantSrd35e | null | undefined): boolean {
  return !!combatant?.combat?.started && combatant.initiative !== null && combatant.initiative !== undefined;
}

// Bab Tracking
function getHandBab(combatant: CombatantSrd35e, hand: WieldedHand, bonusRoundId?: string): number {
  const economy = getActionEconomy(combatant, bonusRoundId);
  return hand === BOTH_HANDS_EQUIP_SLOT
    ? Math.min(economy.bab[MAIN_HAND_EQUIP_SLOT], economy.bab[OFF_HAND_EQUIP_SLOT])
    : economy.bab[hand];
}

function canUseHandAttack(combatant: CombatantSrd35e, hand: WieldedHand, bonusRoundId?: string): boolean {
  const economy = getActionEconomy(combatant, bonusRoundId);
  // Charge already paid for its attack with the full-round movement, even at BAB +0.
  if (economy.used.chargedThisTurn) return !economy.used.movedAfterAttack;
  if (!economy.used.standardAttackUsed) return economy.actions.standard > 0;
  if (economy.used.movedAfterAttack) return false;
  const session = getMovementSession(combatant, bonusRoundId);
  if (session.category === 'normal' || session.fullRoundMoves.length) return false;
  const reservedMove = session.category === 'step' && session.spentTiers.includes(MOVE_ACTION);
  if (!economy.used.fullAttackUsed && economy.actions.move <= 0 && !reservedMove) return false;
  // Two-handed wielding needs BAB remaining in *both* pools — spendHandBab()'s 'both' case draws from both at once.
  return hand === BOTH_HANDS_EQUIP_SLOT
    ? (economy.bab[MAIN_HAND_EQUIP_SLOT] > 0 && economy.bab[OFF_HAND_EQUIP_SLOT] > 0)
    : economy.bab[hand] > 0;
}

interface AttackActionSpend {
  standardActionSpent: boolean;
  moveActionSpent?: boolean;
  attackSequence?: boolean;
  bonusRoundId?: string;
  combatUuid?: string;
  combatantId?: string;
  turnSnapshot?: CombatTurnSnapshot;
}

/** Promote a second attack without charging again for the first attack's standard action. */
async function spendAttackAction(combatant: CombatantSrd35e, bonusRoundId?: string): Promise<AttackActionSpend | null> {
  const economy = getActionEconomy(combatant, bonusRoundId);
  if (!economy.used.standardAttackUsed) {
    const spent = await spendAction(combatant, [STANDARD_ACTION], bonusRoundId);
    if (!spent) return null;
    await markStandardAttackUsed(combatant, bonusRoundId);
    return { standardActionSpent: true, attackSequence: true };
  }

  const session = getMovementSession(combatant, bonusRoundId);
  if (session.category === 'normal' || session.fullRoundMoves.length || economy.used.movedAfterAttack) return null;
  if (economy.used.fullAttackUsed) {
    economy.used.attackCount = (economy.used.attackCount ?? 2) + 1;
    await setActionEconomy(combatant, economy, bonusRoundId);
    return { standardActionSpent: false, attackSequence: true };
  }
  const reassignedStepMove = session.category === 'step' && session.spentTiers.includes(MOVE_ACTION);
  if (!reassignedStepMove && (economy.actions.move <= 0 || !await spendAction(combatant, [MOVE_ACTION], bonusRoundId))) return null;
  if (reassignedStepMove) {
    await setMovementSession(combatant, { ...session, spentTiers: session.spentTiers.filter(tier => tier !== MOVE_ACTION) }, bonusRoundId);
  }
  const updated = getActionEconomy(combatant, bonusRoundId);
  updated.used.fullAttackUsed = true;
  updated.used.attackCount = (updated.used.attackCount ?? 1) + 1;
  await setActionEconomy(combatant, updated, bonusRoundId);
  return { standardActionSpent: false, moveActionSpent: true, attackSequence: true };
}

async function refundAttackAction(combatant: CombatantSrd35e, spent: AttackActionSpend, bonusRoundId?: string): Promise<void> {
  const before = getActionEconomy(combatant, bonusRoundId);
  const remainingAttacks = Math.max(0, (before.used.attackCount ?? 1) - 1);
  const refundStandard = spent.attackSequence ? remainingAttacks === 0 : spent.standardActionSpent;
  const refundMove = spent.attackSequence
    ? before.used.fullAttackUsed && remainingAttacks < 2
    : spent.moveActionSpent;
  if (refundStandard) await refundAction(combatant, [STANDARD_ACTION], bonusRoundId);
  if (refundMove) {
    const session = getMovementSession(combatant, bonusRoundId);
    if (session.category === 'step' && session.cumulativeCost > 0) {
      await setMovementSession(combatant, { ...session, spentTiers: [...session.spentTiers, MOVE_ACTION] }, bonusRoundId);
    } else {
      await refundAction(combatant, [MOVE_ACTION], bonusRoundId);
    }
  }
  const economy = getActionEconomy(combatant, bonusRoundId);
  if (spent.attackSequence) {
    economy.used.attackCount = remainingAttacks;
    economy.used.standardAttackUsed = remainingAttacks > 0;
    economy.used.fullAttackUsed = remainingAttacks > 1;
  }
  await setActionEconomy(combatant, economy, bonusRoundId);
}

/** Pass BOTH_HANDS_EQUIP_SLOT for a shared non-TWF sequence, or a specific hand for independent TWF pools. */
async function spendHandBab(combatant: CombatantSrd35e, hand: WieldedHand, amount: number, bonusRoundId?: string): Promise<void> {
  const economy = getActionEconomy(combatant, bonusRoundId);
  if (hand === BOTH_HANDS_EQUIP_SLOT) {
    economy.bab[MAIN_HAND_EQUIP_SLOT] = Math.max(0, economy.bab[MAIN_HAND_EQUIP_SLOT] - amount);
    economy.bab[OFF_HAND_EQUIP_SLOT] = Math.max(0, economy.bab[OFF_HAND_EQUIP_SLOT] - amount);
  } else {
    economy.bab[hand] = Math.max(0, economy.bab[hand] - amount);
  }
  await setActionEconomy(combatant, economy, bonusRoundId);
}

async function refundHandBab(combatant: CombatantSrd35e, hand: WieldedHand, amount: number, actor: Creature, bonusRoundId?: string): Promise<void> {
  const economy = getActionEconomy(combatant, bonusRoundId);
  const cap = actor.system.bab;
  if (economy.used.chargedThisTurn && hand === BOTH_HANDS_EQUIP_SLOT && amount === cap) {
    economy.used.movedAfterAttack = false;
  }
  if (hand === BOTH_HANDS_EQUIP_SLOT) {
    economy.bab[MAIN_HAND_EQUIP_SLOT] = Math.min(cap, economy.bab[MAIN_HAND_EQUIP_SLOT] + amount);
    economy.bab[OFF_HAND_EQUIP_SLOT] = Math.min(cap, economy.bab[OFF_HAND_EQUIP_SLOT] + amount);
  } else {
    economy.bab[hand] = Math.min(cap, economy.bab[hand] + amount);
  }
  await setActionEconomy(combatant, economy, bonusRoundId);
}

// AoO (Attack of Opportunity) Tracking
function canUseAoO(combatant: CombatantSrd35e): boolean {
  const economy = getActionEconomy(combatant);
  return economy.actions.aoo > 0;
}

async function spendAoO(combatant: CombatantSrd35e): Promise<boolean> {
  const economy = getActionEconomy(combatant);
  if (economy.actions.aoo <= 0) return false;
  economy.actions.aoo = Math.max(0, economy.actions.aoo - 1);
  await setActionEconomy(combatant, economy);
  return true;
}

// Various Action Flags (Charged, Moved After Attack)

/**
 * Set by `_onUpdateMovement()` once a `charge` movement action completes. Read directly by
 * `executeAction()` to auto-check the Charge toggle; consumed by `useAction()` right after that
 * attack resolves (exhausts both BAB pools and calls `markMovedAfterAttack()` to enforce
 * SRD's single-attack charge restriction). Movement Undo clears it; otherwise
 * `resetActionEconomy()` wipes all `used` flags at the combatant's next turn.
 */
async function markChargedThisTurn(combatant: CombatantSrd35e, bonusRoundId?: string): Promise<void> {
  const economy = getActionEconomy(combatant, bonusRoundId);
  economy.used.chargedThisTurn = true;
  await setActionEconomy(combatant, economy, bonusRoundId);
}

async function clearChargedThisTurn(combatant: CombatantSrd35e, bonusRoundId?: string): Promise<void> {
  const economy = getActionEconomy(combatant, bonusRoundId);
  economy.used.chargedThisTurn = false;
  economy.used.movedAfterAttack = false;
  await setActionEconomy(combatant, economy, bonusRoundId);
}

async function markMovedAfterAttack(combatant: CombatantSrd35e, bonusRoundId?: string): Promise<void> {
  const economy = getActionEconomy(combatant, bonusRoundId);
  economy.used.movedAfterAttack = true;
  await setActionEconomy(combatant, economy, bonusRoundId);
}

/**
 * Set the first time `useAction()` actually spends the standard action for a weapon
 * attack this turn (poc.10 Story D) — distinct from `used.standard` (which tracks any
 * standard-action spend). A subsequent attack must promote this sequence to a full attack.
 */
async function markStandardAttackUsed(combatant: CombatantSrd35e, bonusRoundId?: string): Promise<void> {
  const economy = getActionEconomy(combatant, bonusRoundId);
  economy.used.standardAttackUsed = true;
  economy.used.attackCount = 1;
  await setActionEconomy(combatant, economy, bonusRoundId);
}

export {
  canUseAction,
  canUseAoO,
  canUseHandAttack,
  clearChargedThisTurn,
  getActionEconomy,
  getHandBab,
  getTwoWeaponFightingChoice,
  isCombatEconomyActive,
  markChargedThisTurn,
  markMovedAfterAttack,
  markStandardAttackUsed,
  refundAction,
  refundAttackAction,
  refundHandBab,
  resetActionEconomy,
  setActionEconomy,
  setTwoWeaponFightingChoice,
  spendAction,
  spendAoO,
  spendAttackAction,
  spendHandBab,
  toggleActionAvailability,
};

export type { ActionPipTier, AttackActionSpend, CombatantActionEconomy };
