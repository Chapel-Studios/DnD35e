// @vitest-environment happy-dom

import type { ActorDnd35e } from '@actors/baseActor/ActorDnd35e.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { appendAttackCardWarnings, buildAttackCardContent, wireAttackRollCardButton } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import type { D20Roll } from '@source/dice/D20Roll.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(async () => {
  const handlebars = (await import('handlebars')).default;
  handlebars.registerHelper('localize', (key: string) => key);
  vi.stubGlobal('Handlebars', handlebars);
});

function fixture(warnings: string[]) {
  const flags: AttackCardFlags = {
    actionChainId: 'Actor.attacker|Actor.attacker.Item.bow|shot',
    attackerTokenUuid: null, attackerImage: '', weaponName: 'Bow', hand: 'mainHand', nonLethal: false,
    resolvedDamageFormula: '1d6', damageExemptDiceIndices: [], damageBonusTerm: '',
    damageModifierList: [], expectedDamageModifierList: [], expectedDamageFormula: '1d6',
    critRange: 20, critMultiplier: 3, critConfirmTotal: null, damageType: [],
    targets: [{ actorUuid: 'Actor.defender', tokenUuid: null, targetImage: '', resolved: false, hit: null }],
    actionEconomySpent: null, modifierList: [], warnings,
  };
  const roll = Object.assign(Object.create(null) as D20Roll, {
    displayFormula: '1d20', total: 15, isFumble: false, isCriticalThreat: () => false,
    getTooltip: vi.fn().mockResolvedValue(''),
  });
  const message = Object.assign(Object.create(null) as ChatMessage, {
    getFlag: () => flags, rolls: [roll], update: vi.fn(),
  });
  return { flags, roll, message };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('attack card warnings', () => {
  it.each([
    { existing: ['Out of range'] },
    { existing: ['Out of range', 'Out of range'] },
  ])('renders and deduplicates advisory warnings: $existing', async ({ existing }) => {
    const { message, flags, roll } = fixture(existing);
    const html = document.createElement('div');
    html.innerHTML = buildAttackCardContent(roll, flags, '');
    expect(html.querySelector('.attack-card-warnings')?.textContent).toContain('Out of range');
    await appendAttackCardWarnings(message, ['Out of range']);
    expect(message.update).not.toHaveBeenCalled();
    await appendAttackCardWarnings(message, ['Out of range', 'No action remaining']);
    expect(message.update).toHaveBeenCalledWith(expect.objectContaining({
      'flags.dnd35e.attackCard': expect.objectContaining({ warnings: ['Out of range', 'No action remaining'] }),
    }));
    const update = vi.mocked(message.update).mock.calls[0][0];
    expect(update?.content).toContain('No action remaining');
  });

  it.each([
    { isGM: false, selfDefense: true, isOwner: true, warnings: ['Out of range'], visible: true },
    { isGM: false, selfDefense: true, isOwner: true, warnings: [], visible: true },
    { isGM: false, selfDefense: false, isOwner: true, warnings: ['Out of range'], visible: false },
    { isGM: false, selfDefense: true, isOwner: false, warnings: ['Out of range'], visible: false },
    { isGM: true, selfDefense: false, isOwner: false, warnings: ['Out of range'], visible: true },
  ])('Apply visibility for GM=$isGM, self-defense=$selfDefense, ownership=$isOwner and warnings=$warnings', ({ isGM, selfDefense, isOwner, warnings, visible }) => {
    const { message, flags, roll } = fixture(warnings);
    const actor = Object.assign(Object.create(null) as ActorDnd35e, { isOwner, name: 'Actor' });
    vi.stubGlobal('game', { ...game, user: { isGM }, settings: { get: () => selfDefense } });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: () => actor } });
    const html = document.createElement('div');
    html.innerHTML = buildAttackCardContent(roll, flags, '');
    wireAttackRollCardButton(message, html);
    expect(!!html.querySelector('[data-action="apply-attack"]')).toBe(visible);
  });
});
