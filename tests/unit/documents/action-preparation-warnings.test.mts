import type { PreparationWarning } from '@documents/document/preparationWarnings.mjs';
import type { FormulaDataSource } from '@helpers/formulae/index.mjs';
import { FormulaData, FormulaField } from '@helpers/formulae/index.mjs';
import { ActionDataModel } from '@items/baseItem/actions/ActionDataModel.mjs';
import type { ActionResult } from '@items/baseItem/actions/types.mjs';
import { ProjectileAttack } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackDataModel.mjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FixtureAction extends ActionDataModel {
  isTargetRequired = true;
  attackFormula: FormulaDataSource = { formula: '0', expectedType: 'rollFormula', resolvedValue: null };
  damageFormula: FormulaDataSource = { formula: '1d8', expectedType: 'rollFormula', resolvedValue: null };
  protected async _executeCheck(): Promise<ActionResult> { return { cancelled: false, warnings: [], reason: 'success' }; }
  protected async _postExecute(): Promise<void> {}
  protected async _continue(): Promise<ActionResult> { return { cancelled: false, warnings: [], reason: 'success' }; }
}

function makeAction(id = 'one', owned = true, itemId = 'sword') {
  const item = {
    id: itemId,
    documentName: 'Item',
    name: 'Sword',
    uuid: `Actor.hero.Item.${itemId}`,
    actor: owned ? { documentName: 'Actor', name: 'Hero' } : undefined,
    _preparationWarnings: [] as PreparationWarning[],
  };
  const action = new FixtureAction({});
  Object.defineProperties(action, {
    _id: { value: id }, parent: { value: { parent: item } },
    name: { value: { resolvedValue: 'Sword attack' } },
  });
  return { action, item };
}

function makeProjectileAction(owned = true) {
  const { item } = makeAction('shot', owned, 'bow');
  Object.assign(item, { system: { isCarried: true, isEquipped: true, equippedSlotIds: ['mainHand'] } });
  const action = new ProjectileAttack({});
  Object.defineProperties(action, {
    _id: { value: 'shot' }, parent: { value: { parent: item } },
    name: { value: { resolvedValue: 'Bow attack' } },
    attackFormula: { value: { formula: '0', expectedType: 'rollFormula', resolvedValue: null } },
    damageFormula: { value: { formula: '1d8', expectedType: 'rollFormula', resolvedValue: null } },
  });
  return { action, item };
}

describe('shared action roll-formula preparation diagnostics', () => {
  const validate = vi.fn();
  beforeEach(() => {
    Object.defineProperty(FixtureAction, 'schema', {
      configurable: true,
      value: { fields: {
        attackFormula: new FormulaField({ expectedType: 'rollFormula', contexts: [
          { contextName: 'Actor', resolvePath: 'item.actor', documentType: 'Actor', aliases: ['self'], fallbackSubtypes: ['character'] },
        ] }),
        damageFormula: new FormulaField({ expectedType: 'rollFormula' }),
      } },
    });
    Object.defineProperty(ProjectileAttack, 'schema', { configurable: true, value: FixtureAction.schema });
    vi.stubGlobal('Roll', { validate });
    validate.mockReset().mockReturnValue(true);
    vi.spyOn(FormulaData, 'resolveSource').mockImplementation((source, _map, _fallback, _excluded, onFailure) => {
      if (source.formula.includes('#')) {
        onFailure?.('Unresolved reference');
        return null;
      }
      return source.formula;
    });
  });

  it('accepts zero attack bonuses and valid default damage without rolling dice', () => {
    const { action, item } = makeAction();
    action.resolveFormulaFields();
    expect(item._preparationWarnings).toEqual([]);
    expect(validate.mock.calls).toEqual([['0'], ['1d8']]);
    expect(action.damageFormula.resolvedValue).toBe('1d8');
  });

  it('reports missing formulas and invalid resolved roll syntax as banner-default errors', () => {
    const { action, item } = makeAction();
    action.attackFormula.formula = ' ';
    action.damageFormula.formula = '1d8 + (';
    validate.mockReturnValue(false);
    action.resolveFormulaFields();
    expect(item._preparationWarnings).toMatchObject([
      { id: 'action:one:formula:attackFormula', severity: 'error', message: 'srd35e.COMMON.PreparationWarningMissingFormula' },
      { id: 'action:one:formula:damageFormula', severity: 'error', message: 'srd35e.COMMON.PreparationWarningInvalidFormula' },
    ]);
    expect(action.attackFormula.resolvedValue).toBeNull();
  });

  it('keeps stable identities across formula edits and separates actions on the same item', () => {
    const first = makeAction('one');
    first.action.attackFormula.formula = '#self.badPath';
    first.action.resolveFormulaFields();
    const original = first.item._preparationWarnings[0];
    first.item._preparationWarnings = [];
    first.action.attackFormula.formula = '#self.anotherBadPath';
    first.action.resolveFormulaFields();
    expect(first.item._preparationWarnings[0].id).toBe(original.id);
    const second = makeAction('two');
    second.action.attackFormula.formula = '#self.badPath';
    second.action.resolveFormulaFields();
    expect(second.item._preparationWarnings[0].id).not.toBe(original.id);
  });

  it('defers missing owner contexts but reports broken references when that context exists', () => {
    const unowned = makeAction('one', false);
    unowned.action.attackFormula.formula = '#self.badPath';
    unowned.action.resolveFormulaFields();
    expect(unowned.item._preparationWarnings).toEqual([]);
    const owned = makeAction();
    owned.action.attackFormula.formula = '#self.badPath';
    owned.action.resolveFormulaFields();
    expect(owned.item._preparationWarnings).toMatchObject([{ severity: 'error', message: 'Unresolved reference' }]);
  });

  it('validates projectile roll formulas and gates only the broken action', () => {
    const { action, item } = makeProjectileAction();
    action.resolveFormulaFields();
    expect(item._preparationWarnings).toEqual([]);
    expect(action.createActionChange()).not.toBeNull();

    action.attackFormula.formula = ' ';
    action.damageFormula.formula = '1d8 + (';
    validate.mockReturnValue(false);
    action.resolveFormulaFields();
    expect(item._preparationWarnings).toMatchObject([
      { id: 'action:shot:formula:attackFormula', severity: 'error', message: 'srd35e.COMMON.PreparationWarningMissingFormula' },
      { id: 'action:shot:formula:damageFormula', severity: 'error', message: 'srd35e.COMMON.PreparationWarningInvalidFormula' },
    ]);
    expect(action.hasCriticalPreparationIssue).toBe(true);
    expect(action.createActionChange()).toBeNull();

    item._preparationWarnings = [];
    action.attackFormula.formula = '0';
    action.damageFormula.formula = '1d8';
    validate.mockReturnValue(true);
    action.resolveFormulaFields();
    expect(item._preparationWarnings).toEqual([]);
    expect(action.createActionChange()).not.toBeNull();
  });

  it('defers projectile owner references until an owner is available', () => {
    const unowned = makeProjectileAction(false);
    unowned.action.attackFormula.formula = '#self.badPath';
    unowned.action.resolveFormulaFields();
    expect(unowned.item._preparationWarnings).toEqual([]);
    expect(unowned.action.hasCriticalPreparationIssue).toBe(false);

    const owned = makeProjectileAction();
    owned.action.attackFormula.formula = '#self.badPath';
    owned.action.resolveFormulaFields();
    expect(owned.item._preparationWarnings).toMatchObject([
      { id: 'action:shot:formula:attackFormula', severity: 'error', message: 'Unresolved reference' },
    ]);
    expect(owned.action.createActionChange()).toBeNull();
  });

  it('accepts a projectile default with real damage-die scaling before validation', () => {
    const { action, item } = makeProjectileAction();
    action.damageFormula.formula = '$scaleDamage(1d4)';
    vi.mocked(FormulaData.resolveSource).mockRestore();
    vi.spyOn(FormulaData, 'buildFamiliarSchema').mockReturnValue({ thisAttack: { properties: {} } });

    action.resolveFormulaFields();

    expect(validate).toHaveBeenCalledWith('1d4');
    expect(item._preparationWarnings).toEqual([]);
    expect(action.createActionChange()).not.toBeNull();
  });
});

describe('ActionDataModel.hasCriticalPreparationIssue', () => {
  it('is false with no diagnostics, true only for this action\'s own error-severity diagnostic', () => {
    const { action, item } = makeAction();
    expect(action.hasCriticalPreparationIssue).toBe(false);

    item._preparationWarnings.push({
      id: 'action:one:formula:name', severity: 'warning', field: 'system.actions.one.name.formula',
      message: 'cosmetic', sourceUuid: item.uuid, sourcePath: [],
    });
    expect(action.hasCriticalPreparationIssue).toBe(false);

    item._preparationWarnings.push({
      id: 'action:one:formula:damageFormula', severity: 'error', field: 'system.actions.one.damageFormula.formula',
      message: 'broken', sourceUuid: item.uuid, sourcePath: [],
    });
    expect(action.hasCriticalPreparationIssue).toBe(true);
  });
});

describe('createActionChange() gates on critical (error-severity) diagnostics', () => {
  it('returns the actor stub change when there are no diagnostics at all', () => {
    const { action } = makeAction();
    expect(action.createActionChange()).toMatchObject({
      key: 'system.actions.sword_one',
      value: { id: 'one', itemUuid: 'Actor.hero.Item.sword' },
    });
  });

  it('returns the actor stub change when only a non-critical warning exists for this action', () => {
    const { action, item } = makeAction();
    item._preparationWarnings.push({
      id: 'action:one:formula:name', severity: 'warning', field: 'system.actions.one.name.formula',
      message: 'cosmetic', sourceUuid: item.uuid, sourcePath: [],
    });
    expect(action.createActionChange()).not.toBeNull();
  });

  it('returns null when this action has a critical (error) diagnostic', () => {
    const { action, item } = makeAction();
    item._preparationWarnings.push({
      id: 'action:one:formula:damageFormula', severity: 'error', field: 'system.actions.one.damageFormula.formula',
      message: 'broken', sourceUuid: item.uuid, sourcePath: [],
    });
    expect(action.createActionChange()).toBeNull();
  });

  it('ignores a critical diagnostic that belongs to a different action on the same item', () => {
    const { action, item } = makeAction('one');
    item._preparationWarnings.push({
      id: 'action:two:formula:damageFormula', severity: 'error', field: 'system.actions.two.damageFormula.formula',
      message: 'broken', sourceUuid: item.uuid, sourcePath: [],
    });
    expect(action.createActionChange()).not.toBeNull();
  });

  it('returns null when the owning item has no id (not yet embedded/resolvable)', () => {
    const { action, item } = makeAction();
    (item as { id?: string }).id = undefined;
    expect(action.createActionChange()).toBeNull();
  });

  it('namespaces the change key by item id, not action id alone, so two items sharing an action id never collide', () => {
    // Same action `_id` ('shared') on two different items (e.g. two weapons dropped from
    // the same compendium entry, or one duplicated from the other) - both preserve the
    // embedded action's `_id` verbatim. Without item-id namespacing both would target the
    // same `system.actions.<id>` key and one would silently overwrite the other.
    const first = makeAction('shared', true, 'weapon-one');
    const second = makeAction('shared', true, 'weapon-two');

    const firstChange = first.action.createActionChange();
    const secondChange = second.action.createActionChange();

    expect(firstChange?.key).toBe('system.actions.weapon-one_shared');
    expect(secondChange?.key).toBe('system.actions.weapon-two_shared');
    expect(firstChange?.key).not.toBe(secondChange?.key);
    expect((firstChange?.value as { itemUuid: string }).itemUuid).toBe('Actor.hero.Item.weapon-one');
    expect((secondChange?.value as { itemUuid: string }).itemUuid).toBe('Actor.hero.Item.weapon-two');
  });
});
