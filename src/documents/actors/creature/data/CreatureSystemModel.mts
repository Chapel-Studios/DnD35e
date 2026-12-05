import { ActorSystemModel } from '@actors/baseActor/data/index.mjs';
import { computeEncumbranceTier } from '@constants/carryingCapacity.mjs';
import { WIELD_HANDS } from '@constants/equipmentSlots.mjs';
import {
  getCarryingCapacity,
  LAW_AXES,
  MASKED_EDIT_STRATEGY,
  MORAL_AXES,
} from '@constants/index.mjs';
import { CurrencyField } from '@fields/currency/CurrencyField.mjs';
import {
  derivedBooleanField,
  derivedNullableOptionalStringField,
  derivedNumberField,
  requiredNumberField,
  requiredStringField,
  useSrd35eField,
  withFamiliar,
} from '@fields/fieldBuilders.mjs';
import { NullableCapNumberField } from '@fields/NullableCapNumberField.mjs';
import { FormulaField } from '@helpers/formulae/index.mjs';

import type { CreatureSystemData } from './CreatureSystemData.mjs';

const {
  ArrayField,
  BooleanField,
  HTMLField,
  SchemaField,
  StringField,
  TypedObjectField,
} = foundry.data.fields;

const ammoOption = () => new SchemaField({
  itemUuid: useSrd35eField(requiredStringField()),
  name: useSrd35eField(requiredStringField()),
  ammoType: useSrd35eField(requiredStringField()),
  quantity: useSrd35eField(requiredNumberField()),
});

const abilityEntry = () => new SchemaField({
  score: useSrd35eField(requiredNumberField(10), { familiar: { aliases: ['score'] } }),
  mod:   useSrd35eField(derivedNumberField(0),   { familiar: { aliases: ['modifier'] } }),
});

const nullableBioField = () =>
  useSrd35eField(new StringField({ required: true, nullable: true, initial: null }));

abstract class CreatureSystemModel extends ActorSystemModel {
  static override LOCALIZATION_PREFIXES = [...super.LOCALIZATION_PREFIXES, 'srd35e.CREATURE'];

  /**
   * Reset derived (`persisted: false`) fields to their baseline before `applyActiveEffects('initial')`
   * runs. These fields have no other source of truth — nothing sets them from `_source` — so they
   * must be given a starting value every `prepareBaseData()` pass before AE contributions layer on:
   *  - `encumbrance.carriedWeight`: recomputed from currency weight each pass
   *  - `encumbrance.carryBonus`/`carryMultiplier`: reset to schema defaults (0 / 1)
   *  - `maxDexBonus`/`armorCheckPenalty`: reset so DOWNGRADE applies correctly each pass
   *  - `saves.fort`/`.reflex`/`.will`: reset to 0 so 'initial'-phase Value formula
   *    changes don't compound across repeated prepare passes
   *  - `defense.armorClass`/`.touchAC`/`.armorBonus`/`.shieldBonus`: reset to 0
   *    so `Creature._buildDefenseChanges()`'s 'final'-phase ADD changes (base 10 + dex + size +
   *    armor/shield/natural) don't compound across repeated prepare passes
   *  - `defense.denyDexToAC`: reset to false so a lapsed Flat-Footed (or similar) condition
   *    doesn't leave the Dex-denial flag stuck on from a prior prepare pass
   *  - `defense.criticalImmune`: reset to false so a lapsed Total Defense/Ignore-Critical
   *    source doesn't leave the flag stuck on from a prior prepare pass
   *  - `bab`/`aooCount`: reset to their schema defaults (0 / 1) so `add`-type AE/class
   *    contributions don't compound across repeated prepare passes (e.g. combat's more
   *    frequent re-prepares) the same way `defense.armorClass` would without its own reset
   *  - `hp.max`: reset to its schema baseline (replace with real HD/level/CON calculation
   *    when progression is implemented) so `add`-type AE contributions (e.g. a Heroic
   *    Training-style buff) layer on top instead of being overwritten each pass
   * See docs/architecture/actor-data-pipeline.md.
   */
  override prepareBaseData(): void {
    super.prepareBaseData();

    this.encumbrance.carriedWeight = this.currency.getWeightInLbs();
    this.encumbrance.carryBonus = 0;
    this.encumbrance.carryMultiplier = 1;
    this.encumbrance.maxDexBonus = null;
    this.encumbrance.armorCheckPenalty = 0;

    this.saves.fort = 0;
    this.saves.reflex = 0;
    this.saves.will = 0;

    this.init = 0;
    this.bab = 0;
    this.aooCount = 1;
    this.hp.max = 0;

    this.defense.armorClass = 0;
    this.defense.touchAC = 0;
    this.defense.armorBonus = 0;
    this.defense.shieldBonus = 0;
    this.defense.denyDexToAC = false;
    this.defense.criticalImmune = false;

    this.attacks.toHitBonus = 0;
    this.attacks.meleeToHitBonus = 0;
    this.attacks.rangedToHitBonus = 0;
    this.attacks.rangedTouchToHitBonus = 0;
    this.attacks.twoWeaponFightingModifierMainHand = 0;
    this.attacks.twoWeaponFightingModifierOffHand = 0;
    this.attacks.ammoOptions = [];

    this.actions = {};
  }

  override prepareDerivedData(): void {
    super.prepareDerivedData();
    for (const ability of Object.values(this.abilities)) {
      ability.mod = Math.floor((ability.score - 10) / 2);
    }
    // Mirror hp.current -> hp.value: Foundry's default TokenDocument#getBarAttribute
    // only resolves bar objects with .value/.max keys, but this system stores HP as
    // .current/.max. See buildPrototypeTokenDefaults.mts (prototypeToken.bar1).
    if (this.hp) this.hp.value = this.hp.current;
    this._prepareEncumbrance();
  }

  /**
   * Derive carrying-capacity thresholds from effective Strength (base score + carryBonus)
   * per SRD Table: Carrying Capacity, scaled by carryMultiplier. Note: `carriedWeight`
   * is already settled here, populated during the 'initial' AE phase.
   */
  private _prepareEncumbrance(): void {
    const encumbrance = this.encumbrance;
    const effectiveStrength = this.abilities.str.score + encumbrance.carryBonus;
    const base = getCarryingCapacity(effectiveStrength, this.size, this.isQuadruped);

    encumbrance.light = Math.floor(base.light * encumbrance.carryMultiplier);
    encumbrance.medium = Math.floor(base.medium * encumbrance.carryMultiplier);
    encumbrance.heavy = Math.floor(base.heavy * encumbrance.carryMultiplier);
    encumbrance.maxLift = encumbrance.heavy * 2;
    encumbrance.drag = encumbrance.heavy * 5;
    encumbrance.tier = computeEncumbranceTier(
      encumbrance.carriedWeight,
      encumbrance.light,
      encumbrance.medium,
      encumbrance.heavy
    );
  }

  static override defineSchema(): Record<string, any> {
    const schema = super.defineSchema();

    schema.abilities = new SchemaField({
      str: abilityEntry(),
      dex: abilityEntry(),
      con: abilityEntry(),
      int: abilityEntry(),
      wis: abilityEntry(),
      cha: abilityEntry(),
    });

    schema.hp = new SchemaField({
      max:       useSrd35eField(derivedNumberField(0)),
      current:   useSrd35eField(requiredNumberField(0), { maskedEditStrategy: MASKED_EDIT_STRATEGY.DELTA_MIRROR }),
      temp:      useSrd35eField(requiredNumberField(0), { maskedEditStrategy: MASKED_EDIT_STRATEGY.DELTA_MIRROR }),
      nonlethal: useSrd35eField(requiredNumberField(0), { maskedEditStrategy: MASKED_EDIT_STRATEGY.DELTA_MIRROR }),
      regeneration: useSrd35eField(derivedNumberField(0)),
      fastHealing: useSrd35eField(derivedNumberField(0)),
    });

    schema.bab = useSrd35eField(derivedNumberField(0), { familiar: { aliases: ['baseAttackBonus'] } });
    schema.aooCount = useSrd35eField(derivedNumberField(1), { familiar: { aliases: ['attacksOfOpportunity'] } });

    schema.defense = new SchemaField({
      armorClass:     useSrd35eField(derivedNumberField(0)),
      touchAC:      useSrd35eField(derivedNumberField(0)),
      // Set by the Flat-Footed condition (see CONDITIONS in constants/conditions.mts); gates
      // the Dex term out of both armorClass and touchAC in Creature._buildDefenseChanges().
      // A future Uncanny Dodge feat overrides this back to false.
      denyDexToAC: useSrd35eField(derivedBooleanField(false)),
      // Set by fortification/construct-type immunities (poc.10 Story E); read by
      // evaluateDefense() to auto-check "Ignore Critical Hit" in the Roll Defense Dialog.
      criticalImmune: useSrd35eField(derivedBooleanField(false)),
      armorBonus:      useSrd35eField(derivedNumberField(0)),
      shieldBonus:     useSrd35eField(derivedNumberField(0)),
      naturalArmor:    useSrd35eField(derivedNumberField(0)),
      fortification: useSrd35eField(derivedNumberField(0)),
      // Persisted (unlike its defense.* siblings) — a manually-set/HUD-set baseline the GM/
      // owner can edit directly; AEs (e.g. a Blur buff) still layer on top during data prep the
      // same as any other field. Reset to 0 on token placement, see TokenDocumentSrd35e#_preCreate.
      concealment: useSrd35eField(requiredNumberField(0, 0, 100)),
      spellResistance: useSrd35eField(new FormulaField({
        expectedType: 'number',
        nullable: true,
        required: false,
        initial: () => ({
          formula: '',
          expectedType: 'number',
          resolvedValue: '0',
        }),
      }), {
        familiar: { aliases: ['spellResistance'] },
      }),
    });

    schema.saves = new SchemaField({
      fort:   useSrd35eField(derivedNumberField(0)),
      reflex: useSrd35eField(derivedNumberField(0)),
      will:   useSrd35eField(derivedNumberField(0)),
    });

    schema.init = useSrd35eField(derivedNumberField(0), { familiar: { aliases: ['initiative'] } });

    schema.bio = new SchemaField({
      notes: useSrd35eField(new HTMLField({ required: false, nullable: false, blank: true, initial: '' })),
      gmNotes: useSrd35eField(new HTMLField({ required: false, nullable: false, blank: true, initial: '' }), {
        defaultVisibility: 'gmOnly',
        defaultEditability: 'gmOnly',
      }),
      gender: useSrd35eField(nullableBioField()),
      deity:  useSrd35eField(nullableBioField()),
      age:    useSrd35eField(nullableBioField()),
      height: useSrd35eField(nullableBioField()),
      weight: useSrd35eField(nullableBioField()),
      alignment: new SchemaField({
        law:   useSrd35eField(new StringField({ nullable: true, required: true, initial: null, choices: [...LAW_AXES] })),
        moral: useSrd35eField(new StringField({ nullable: true, required: true, initial: null, choices: [...MORAL_AXES] })),
      }),
      languages: new ArrayField(new StringField({ required: true, blank: false }), { initial: [] }),
    });

    schema.level = useSrd35eField(derivedNumberField(1), { familiar: { aliases: ['lvl'] } });

    schema.settings = new SchemaField({
      isPartyMember: new BooleanField({ initial: false }),
    });

    schema.currency = useSrd35eField(new CurrencyField({ required: true }));

    schema.attacks = new SchemaField({
      toHitBonus: useSrd35eField(derivedNumberField(0)),
      meleeToHitBonus: useSrd35eField(derivedNumberField(0)),
      rangedToHitBonus: useSrd35eField(derivedNumberField(0)),
      rangedTouchToHitBonus: useSrd35eField(derivedNumberField(0)),
      twoWeaponFightingModifierMainHand: useSrd35eField(derivedNumberField(0)),
      twoWeaponFightingModifierOffHand: useSrd35eField(derivedNumberField(0)),
      ammoOptions: new ArrayField(ammoOption(), { initial: [], persisted: false }),
      finesseTypes: new ArrayField(new StringField({ required: true, blank: false }), { initial: [], persisted: false }),
      proficiencies: new ArrayField(new StringField({ required: true, blank: false }), { initial: [], persisted: false }),
    });

    // Available-action index (poc.10 §10.4) — live-merged one entry at a time by each
    // owned action's own `ActionDataModel.createActionChange()` (`system.actions.<id>`,
    // `EFFECT_CHANGE_PHASE.FINAL`, no backing AE document). Discovery metadata is
    // projected here; execution formulas remain on the source item.
    // `formulaVisible: false` — a `TypedObjectField` isn't recognized by the schema
    // walker's default array-classification; a proper `actions` FieldAspect
    // (`arrayElement.kind: 'embeddedModel'`, materialized via `Object.values()`) is
    // injected instead by `withActionCollectionAspects()` in the actor familiar schema
    // registration.
    const actionsField =  new TypedObjectField(new SchemaField({
      id: new StringField({ required: true, blank: false }),
      itemId: requiredStringField(),
      itemUuid: new StringField({ required: true, blank: false }),
      type: new StringField({ required: true, blank: false }),
      name: requiredStringField(),
      img: new StringField({ required: true, nullable: true, initial: null }),
      isTopLevel: new BooleanField({ required: true, initial: true }),
      wieldedHand: new StringField({ required: false, nullable: false, choices: [...WIELD_HANDS] }),
      meleeReach: new SchemaField({
        baseReach: requiredNumberField(0, 0),
        reachLength: requiredNumberField(0, 0),
        hasReach: new BooleanField({ required: true, initial: false }),
        threatensAdjacent: new BooleanField({ required: true, initial: false }),
      }, { required: false, initial: undefined }),
      isSystem: new BooleanField({ required: true, initial: true }),
      canBeUsedAsAoO: new BooleanField({ required: true, initial: false }),
    }), {
      initial: {},
      persisted: false,
    });
    schema.actions = withFamiliar(actionsField, { formulaVisible: false });

    schema.encumbrance = new SchemaField({
      carriedWeight:   useSrd35eField(derivedNumberField(0), { measurementUnit: 'weight' }),
      light:           useSrd35eField(derivedNumberField(0), { measurementUnit: 'weight' }),
      medium:          useSrd35eField(derivedNumberField(0), { measurementUnit: 'weight' }),
      heavy:           useSrd35eField(derivedNumberField(0), { measurementUnit: 'weight' }),
      maxLift:         useSrd35eField(derivedNumberField(0), { measurementUnit: 'weight' }),
      drag:            useSrd35eField(derivedNumberField(0), { measurementUnit: 'weight' }),
      tier:            useSrd35eField(derivedNumberField(0)),
      carryBonus:      useSrd35eField(derivedNumberField(0)),
      carryMultiplier: useSrd35eField(derivedNumberField(1)),
      maxDexBonus:     useSrd35eField(new NullableCapNumberField({ required: true, nullable: true, initial: null, persisted: false })),
      armorCheckPenalty: useSrd35eField(derivedNumberField(0)),
    });

    schema.isIncorporeal = useSrd35eField(derivedBooleanField(false), { familiar: { aliases: ['incorporeal'] } });
    schema.isQuadruped = useSrd35eField(derivedBooleanField(false), { familiar: { aliases: ['quadraped'] } });

    schema.creatureType = useSrd35eField(derivedNullableOptionalStringField(null));

    return schema;
  }
}

interface CreatureSystemModel extends CreatureSystemData {}

export {
  CreatureSystemModel,
};
