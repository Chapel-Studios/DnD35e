// @vitest-environment happy-dom

import type { ActorDnd35e } from '@actors/baseActor/ActorDnd35e.mjs';
import { requestBonusAttackReservation } from '@documents/combat/bonusRoundAttack.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { appendAttackCardWarnings, buildAttackCard, buildAttackCardContent, wireAttackRollCardButton } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import type { D20Roll } from '@source/dice/D20Roll.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@documents/combat/bonusRoundAttack.mjs', () => ({ requestBonusAttackReservation: vi.fn() }));
vi.mock('@helpers/gmRequests.mjs', () => ({ requestGm: vi.fn().mockResolvedValue(undefined) }));

vi.hoisted(async () => {
  const handlebars = (await import('handlebars')).default;
  handlebars.registerHelper('localize', (key: string) => key);
  vi.stubGlobal('Handlebars', handlebars);
});

function fixture(warnings: string[]) {
  const flags: AttackCardFlags = {
    attackAttemptId: 'attack-attempt', replayAvailable: false,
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
    { natural: 20, range: 19, expected: 'dnd35e.ROLL.NaturalTwenty', confirmed: 25 },
    { natural: 19, range: 19, expected: 'dnd35e.ROLL.ATTACK_CARD.CriticalThreat', confirmed: 25 },
    { natural: 19, range: 20, expected: null, confirmed: null },
    { natural: 1, range: 19, expected: null, confirmed: null },
  ])('labels natural $natural with threat range $range', ({ natural, range, expected, confirmed }) => {
    const { flags, roll } = fixture([]);
    flags.critRange = range;
    flags.critConfirmTotal = confirmed;
    Object.assign(roll, { naturalResult: natural, isFumble: natural === 1, isCriticalThreat: (threshold: number) => natural >= threshold });
    const html = document.createElement('div');
    html.innerHTML = buildAttackCardContent(roll, flags, '');
    expect(html.querySelector('.callout.critical')?.textContent ?? null).toBe(expected);
    expect(html.querySelector('.callout.critical-confirm')?.textContent ?? null)
      .toBe(confirmed === null ? null : `dnd35e.ROLL.ATTACK_CARD.ConfirmCritical: ${confirmed}`);
    expect(!!html.querySelector('.callout.fumble')).toBe(natural === 1);
  });

  it.each([
    { mode: 'public', whisper: [], blind: false },
    { mode: 'gm', whisper: ['gm'], blind: false },
    { mode: 'blind', whisper: ['gm'], blind: true },
    { mode: 'self', whisper: ['owner'], blind: false },
  ])('preserves Foundry-prepared bonus attack visibility: $mode', async ({ mode, whisper, blind }) => {
    const { flags, roll } = fixture([]);
    flags.bonusSettlement = {
      combatUuid: 'Combat.test', combatantId: 'one', sequenceId: 'sequence', roundRevision: 0,
      budgetId: 'budget', isFree: false, isAoO: false, charge: false, defensiveFighting: false, twoWeaponFighting: null, status: 'pending',
    };
    const prepared = { whisper, blind, rolls: ['serialized roll'] };
    const toMessage = vi.fn().mockResolvedValue(prepared);
    Object.assign(roll, { toMessage });
    const message = { id: 'reservedId' };
    const create = vi.fn().mockResolvedValue(message);
    vi.stubGlobal('ChatMessage', { getSpeaker: () => ({}), create });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, randomID: () => 'reservedId' } });
    await expect(buildAttackCard({} as ActorDnd35e, roll, [], flags, mode)).resolves.toBe(message);
    expect(requestBonusAttackReservation).toHaveBeenCalledWith('reservedId', flags);
    expect(toMessage).toHaveBeenCalledWith(expect.anything(), { messageMode: mode, create: false });
    expect(create).toHaveBeenCalledWith({ ...prepared, _id: 'reservedId' }, { keepId: true });
  });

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
      'flags.dnd35e.attackCard.warnings': ['Out of range', 'No action remaining'],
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

  it('replaces an undone target instead of retaining the resolved row when retargeting', async () => {
    const { message, flags, roll } = fixture([]);
    flags.targets[0] = { ...flags.targets[0], resolved: true, hit: true, resolutionMessageId: 'old' };
    flags.lastResolutionMessageId = 'old';
    flags.replayAvailable = true;
    const old = { getFlag: () => ({ undone: true, attackAttemptId: flags.attackAttemptId }) };
    const actor = { isOwner: true, uuid: 'Actor.attacker' };
    const target = { actor: { uuid: 'Actor.other', img: '' }, document: { uuid: 'Scene.a.Token.b' } };
    vi.stubGlobal('game', { ...game, user: { isGM: false, targets: new Set([target]) }, messages: new Map([['old', old]]), settings: { get: () => false } });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: () => actor } });
    const html = document.createElement('div');
    html.innerHTML = buildAttackCardContent(roll, flags, '');
    wireAttackRollCardButton(message, html);
    html.querySelector<HTMLElement>('[data-action="retarget"]')!.click();
    await vi.waitFor(() => expect(message.update).toHaveBeenCalled());
    const update = vi.mocked(message.update).mock.calls[0][0] as Record<string, unknown>;
    expect(update['flags.dnd35e.attackCard.targets']).toEqual([
      expect.objectContaining({ actorUuid: 'Actor.other', resolved: false }),
    ]);
  });

  it('routes a non-active GM AoO retarget through the active GM', async () => {
    const { message, flags, roll } = fixture([]);
    Object.assign(message, { id: 'card' });
    flags.aooProvocationId = 'provocation';
    flags.bonusSettlement = {
      combatUuid: 'Combat.test', combatantId: 'one', sequenceId: 'sequence', roundRevision: 0,
      budgetId: 'budget', isFree: false, isAoO: true, charge: false, defensiveFighting: false, twoWeaponFighting: null, status: 'settled',
    };
    const target = { actor: { uuid: 'Actor.other' }, document: { uuid: 'Scene.a.Token.b' } };
    vi.stubGlobal('game', {
      ...game, user: { id: 'gm2', isGM: true, targets: new Set([target]) },
      users: { activeGM: { id: 'gm1' } }, settings: { get: () => false },
    });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: () => ({ isOwner: true }) } });
    const html = document.createElement('div');
    html.innerHTML = buildAttackCardContent(roll, flags, '');
    wireAttackRollCardButton(message, html);
    html.querySelector<HTMLElement>('[data-action="retarget"]')!.click();
    await vi.waitFor(() => expect(requestGm).toHaveBeenCalledWith(
      'retargetAoOAttack', { messageId: 'card', targetTokenUuid: 'Scene.a.Token.b' }
    ));
    expect(message.update).not.toHaveBeenCalled();
  });
});
