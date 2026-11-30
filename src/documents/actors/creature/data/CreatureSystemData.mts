import type { AbilityKey } from '@constants/abilities.mjs';
import type { LawAxis, MoralAxis } from '@constants/alignment.mjs';
import type { CurrencyData } from '@fields/currency/CurrencyData.mjs';
import type { FormulaDataSource } from '@helpers/formulae/index.mjs';
import type { IAction } from '@items/baseItem/actions/types.mjs';
import type { PriceSource } from '@settings/currency/index.mjs';

import type { ActorSystemData, ActorSystemSource } from '../../baseActor/data/ActorSystemData.mjs';

// ─── Ability Scores ──────────────────────────────────────────────────────────

interface AbilityScoreSource {
  score: number;
}

interface AbilityScoreData extends AbilityScoreSource {
  /** Derived: floor((score - 10) / 2). Never stored. */
  mod: number;
}

type AbilityScoresOf<TEntry extends AbilityScoreSource> = Record<AbilityKey, TEntry>;

// ─── HP ──────────────────────────────────────────────────────────────────────

interface HpSource {
  current: number;
  temp: number;
  nonlethal: number;
}

interface HpData extends HpSource {
  /**
   * Derived: class HD × level + CON mod + bonuses. Never stored. Currently a flat 100
   * stub baseline reset each `prepareBaseData()` pass (`CreatureSystemModel.mts`) so
   * `add`-type AE contributions can layer on top — replace with real HD/level/CON
   * calculation when class progression is implemented.
   */
  max: number;
  regeneration: number;
  fastHealing: number;
  /**
   * Derived alias for `current`. Foundry's default `TokenDocument#getBarAttribute`
   * only recognizes bar objects with `.value`/`.max` keys; this system stores HP as
   * `.current`/`.max`, so this mirror keeps the token HP bar (`prototypeToken.bar1`,
   * see `buildPrototypeTokenDefaults.mts`) resolvable. Never stored, set every
   * `prepareDerivedData()` pass in `CreatureSystemModel`.
   */
  value: number;
}

// ─── Encumbrance ─────────────────────────────────────────────────────────────

interface EncumbranceData {
  carriedWeight: number;
  light: number;
  medium: number;
  heavy: number;
  maxLift: number;
  drag: number;
  /** Encumbrance tier: 0=light, 1=medium, 2=heavy, 3=maxLift, 4=drag/overloaded, 5=beyond drag limit (cannot move). */
  tier: number;
  /** AE target: flat bonus to effective STR for carry capacity (e.g. Muleback Cords). Never stored. */
  carryBonus: number;
  /** AE target: multiplier on carry thresholds (e.g. Ant Haul). Never stored. */
  carryMultiplier: number;
  /** Derived: max dex bonus from armor and other sources. `null` when uncapped. Never stored. */
  maxDexBonus: number | null;
  /** Derived: armor check penalty from armor and other sources. Never stored. */
  armorCheckPenalty: number;
}

// ─── Alignment ───────────────────────────────────────────────────────────────

interface AlignmentData {
  law:   LawAxis | null;
  moral: MoralAxis | null;
}

// ─── Bio ─────────────────────────────────────────────────────────────────────

interface BioSource {
  notes:     string;
  gmNotes:   string;
  gender:    string | null;
  deity:     string | null;
  age:       string | null;
  height:    string | null;
  weight:    string | null;
  alignment: AlignmentData;
  languages: string[];
}

// ─── Settings ────────────────────────────────────────────────────────────────

interface SettingsData {
  isPartyMember: boolean;
}

// ─── Misc ───────────────────────────────────────────────────

interface CreatureSystemSourceProperties {
  bio:          BioSource;
  settings:     SettingsData;
}

interface CreatureSystemSource extends CreatureSystemSourceProperties, ActorSystemSource {
  abilities:  AbilityScoresOf<AbilityScoreSource>;
  hp:         HpSource;
  currency:   PriceSource;
  defense: {
    concealment: number;
    spellResistance: FormulaDataSource;
  };
}

// ─── Creature data ───────────────────────────────────────────────────

type AmmoOption = {
  itemUuid: string;
  name: string;
  ammoType: string;
  quantity: number;
};

interface CreatureSystemData extends CreatureSystemSourceProperties, ActorSystemData {
  abilities: AbilityScoresOf<AbilityScoreData>;
  hp: HpData;
  /** Entirely derived — not stored in source. */
  bab: number;
  /** Entirely derived — not stored in source. */
  defense: {
    armorClass: number;
    touchAC: number;
    /** Set by the Flat-Footed condition; gates Dex out of armorClass/touchAC. Never stored. */
    denyDexToAC: boolean;
    /** Set by fortification/construct-type immunities; auto-checks "Ignore Critical Hit" in the Roll Defense Dialog. Never stored. */
    criticalImmune: boolean;
    /** Target for future Armor item `getContributedActorChanges('initial')` contributions. Always 0 until Armor items exist. */
    armorBonus: number;
    /** Target for future Shield item `getContributedActorChanges('initial')` contributions. Always 0 until Shield items exist. */
    shieldBonus: number;
    naturalArmor: number;
    fortification: number;
    /** Persisted baseline (GM/owner-editable via sheet or Token HUD) — AEs still layer on top during data prep. */
    concealment: number;
    spellResistance: FormulaDataSource;
  };
  /** Entirely derived — not stored in source. */
  saves: { fort: number; reflex: number; will: number };
  /** Entirely derived — not stored in source. */
  init: number;
  /** Derived from class items. Resets to 1 until class system is implemented. Never stored. */
  level: number;
  currency: CurrencyData;
  /** Derived list of equipped weapon attacks contributed by equipped weapons. Never stored. */
  attacks: {
    toHitBonus: number;
    meleeToHitBonus: number;
    rangedToHitBonus: number;
    rangedTouchToHitBonus: number;
    twoWeaponFightingModifierMainHand: number;
    twoWeaponFightingModifierOffHand: number;
    ammoOptions: AmmoOption[];
    finesseTypes: string[]
    proficiencies: string[];
  };
  /**
   * Actor-side stub bag (poc.10 §10.4), keyed by the source `ActionDataModel`'s own
   * `_id` — live-merged one entry at a time by `ActionDataModel.createActionChange()`.
   * Never stored; resolved data stays on the source item, looked up live via `itemUuid`.
   */
  actions: Record<string, IAction>;
  encumbrance: EncumbranceData;
  isIncorporeal: boolean;
  isQuadruped: boolean;
  creatureType: string;
  aooCount: number;
}

export type {
  AbilityScoreData,
  AbilityScoresOf,
  AbilityScoreSource,
  AlignmentData,
  BioSource,
  CreatureSystemData,
  CreatureSystemSource,
  CreatureSystemSourceProperties,
  EncumbranceData,
  HpData,
  HpSource,
  SettingsData,
};
