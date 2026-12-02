import { Creature } from '@actors/creature/Creature.mjs';
import type { TokenDnd35e } from '@documents/token/TokenDnd35e.mjs';
import { MELEE_WEAPON_PROPERTY } from '@items/physical/weapon/actions/MeleeAttack/constants.mjs';
import { MeleeWeaponAttack } from '@items/physical/weapon/actions/MeleeAttack/MeleeAttackDataModel.mjs';
import type { UseWeaponAttackContext } from '@items/physical/weapon/actions/WeaponAttack/types.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@items/baseItem/actions/logic/actionParticipant.mjs', () => ({
  participantToken: (token: TokenDnd35e) => token,
  participantActor: (token: TokenDnd35e) => token.actor,
  participantName: () => 'target',
}));

vi.mock('@settings/index.mjs', () => ({
  useSettingsStore: () => ({ measurement: { convertToLocalizedDistance: (value: number) => value } }),
}));

class TestMeleeAttack extends MeleeWeaponAttack {
  protected override _isActionAvailable(): boolean {
    return true;
  }

  canExecute(context: UseWeaponAttackContext) {
    return this._canExecute(context);
  }
}

afterEach(() => vi.unstubAllGlobals());

describe('melee action reach validation', () => {
  it('uses the closest corners and the reach-weapon diagonal exception on square grids', () => {
    vi.stubGlobal('game', { ...game, combat: null, i18n: { format: (key: string) => key } });
    vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
    vi.stubGlobal('canvas', {
      grid: { isSquare: true, getOffsetRange: (bounds: number[]) => bounds },
    });

    const attack = new TestMeleeAttack({});
    attack.reachLength = 2;
    attack.properties = new Set([MELEE_WEAPON_PROPERTY.REACH]);
    attack.maxTargets = null;
    const actor = Object.create(Creature.prototype) as Creature;
    Object.defineProperty(actor, 'system', { value: { size: 'medium' } });
    const attacker = { actor, bounds: [0, 0, 1, 1] };
    const target = { bounds: [2, 2, 3, 3] };
    const context = { actor: attacker, target: [target] } as unknown as UseWeaponAttackContext;

    expect(attack.canExecute(context)).toMatchObject({ cancelled: false });
    target.bounds = [0, 1, 1, 2];
    expect(attack.canExecute(context)).toMatchObject({ cancelled: true, reason: 'reachDeadZone' });
    attacker.bounds = [0, 0, 2, 2];
    attacker.actor.system.size = 'large';
    attack.properties = new Set();
    target.bounds = [2, 2, 4, 4];
    expect(attack.canExecute(context)).toMatchObject({ cancelled: false });
  });

  it('preserves the existing distance check on non-square grids', () => {
    vi.stubGlobal('game', { ...game, combat: null, i18n: { format: (key: string) => key } });
    vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
    vi.stubGlobal('canvas', { grid: { isSquare: false, measurePath: () => ({ distance: 2 }) } });

    const attack = new TestMeleeAttack({});
    attack.reachLength = 2;
    attack.properties = new Set();
    attack.maxTargets = null;
    const actor = Object.create(Creature.prototype) as Creature;
    Object.defineProperty(actor, 'system', { value: { size: 'medium' } });
    const attacker = { actor, center: { x: 0, y: 0 } };
    const target = { center: { x: 1, y: 1 } };
    const context = { actor: attacker, target: [target] } as unknown as UseWeaponAttackContext;
    expect(attack.canExecute(context)).toMatchObject({ cancelled: true, reason: 'outOfReach' });
  });
});
