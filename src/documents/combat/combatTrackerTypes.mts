/**
 * Flat, plain-data render-context shapes for `CombatTrackerSrd35e`'s Vue-owned tracker.
 * Deliberately excludes Foundry Document instances — everything here is safe to wrap in
 * Vue's `reactive()` (Documents use private class fields that break when proxied).
 *
 * @module
 */
import type { BonusParticipantStatus, BonusRoundGrant } from './bonusRounds.mjs';
import type { CombatantActionEconomy } from './combatant/combatantActionEconomy.mjs';

interface CombatTrackerCombatSummary {
  id: string;
  name: string;
  label: number;
  active: boolean;
}

interface CombatTrackerEffect {
  img: string;
  name: string;
}

interface CombatTrackerTurn {
  id: string;
  name: string;
  img: string;
  css: string;
  hidden: boolean;
  isDefeated: boolean;
  isOwner: boolean;
  canPing: boolean;
  initiative: number | string | null;
  resource: string | number | null;
  effects: { icons: CombatTrackerEffect[]; tooltip: string };
  actionEconomy: CombatantActionEconomy | null;
  bonus?: {
    id: string;
    revision: number;
    budgetId: string;
    grants: BonusRoundGrant[];
  };
}

interface CombatTrackerBonusRound {
  id: string;
  resumesParent: boolean;
  revision: number;
  round: number;
  total: number;
  awaitingEnd: boolean;
  participants: {
    id: string;
    name: string | null;
    grants: BonusRoundGrant[];
    status: BonusParticipantStatus;
    active: boolean;
  }[];
}

interface CombatTrackerContext {
  isGM: boolean;
  hasCombat: boolean;
  hasRecoverableAmmo: boolean;
  recoveringAmmo: boolean;
  combatName: string | null;
  combatRound: number;
  combatTurnsLength: number;
  combats: CombatTrackerCombatSummary[];
  control: boolean;
  css: string;
  currentIndex: number;
  displayCycle: boolean;
  initiativeIcon: { icon: string; hover: string };
  nextId: string | undefined;
  previousId: string | undefined;
  turns: CombatTrackerTurn[];
  bonusTurns: CombatTrackerTurn[];
  hasDecimals: boolean;
  bonusRound: CombatTrackerBonusRound | null;
  pendingBonusRounds: { id: string; participants: string[]; total: number }[];
  pendingBonusOperations: { flag: string; id: string; status: string }[];
}

interface BonusRoundPlanRow {
  combatantId: string;
  name: string;
  active: boolean;
  unavailable: boolean;
  grants: BonusRoundGrant[];
}

interface BonusRoundPlan {
  roundCount: number;
  participants: BonusRoundPlanRow[];
}

export type {
  BonusRoundPlan,
  BonusRoundPlanRow,
  CombatTrackerBonusRound,
  CombatTrackerCombatSummary,
  CombatTrackerContext,
  CombatTrackerEffect,
  CombatTrackerTurn,
};
