// @vitest-environment happy-dom

import type { ActorSrd35e } from '@actors/baseActor/ActorSrd35e.mjs';
import { changeResolutionClaim, resolutionSnapshot } from '@documents/combat/attackResolutionLock.mjs';
import { requestBonusAttackReservation } from '@documents/combat/bonusRoundAttack.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { appendAttackCardWarnings, buildAttackCard, buildAttackCardContent, retargetAttack, wireAttackRollCardButton } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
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

function retargetFixture(inCombat: boolean) {
  const { flags, roll, message } = fixture([]);
  const gm = { id: 'gm', isGM: true };
  const owner = { id: 'owner', isGM: false };
  const outsider = { id: 'outsider', isGM: false };
  const attacker = { testUserPermission: (user: { id: string }) => user.id === owner.id };
  const target = { uuid: 'Actor.defender', img: '', testUserPermission: () => true };
  const token = { documentName: 'Token', uuid: 'Scene.a.Token.new', actor: target };
  const combat = { uuid: 'Combat.test' };
  if (inCombat) {
    flags.bonusSettlement = {
      combatUuid: combat.uuid, combatantId: 'one', sequenceId: 'sequence', roundRevision: 0,
      budgetId: 'budget', isFree: false, isAoO: false, charge: false, defensiveFighting: false, twoWeaponFighting: null, status: 'settled',
    };
  }
  Object.assign(message, {
    id: 'card',
    update: vi.fn(async (data: Record<string, unknown>) => {
      if ('flags.srd35e.attackCard.targets' in data) flags.targets = data['flags.srd35e.attackCard.targets'] as AttackCardFlags['targets'];
      if ('flags.srd35e.attackCard.resolutionClaim' in data) flags.resolutionClaim = data['flags.srd35e.attackCard.resolutionClaim'] as AttackCardFlags['resolutionClaim'];
    }),
  });
  const users = new Map([[gm.id, gm], [owner.id, owner], [outsider.id, outsider]]);
  vi.stubGlobal('game', {
    ...game, user: gm, users: { activeGM: gm, get: (id: string) => users.get(id) },
    messages: new Map([['card', message]]), settings: { get: () => true },
  });
  vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: (uuid: string) => {
    if (uuid === 'Actor.attacker') return attacker;
    if (uuid === target.uuid) return target;
    if (uuid === token.uuid) return token;
    if (uuid === combat.uuid) return combat;
    return null;
  } } });
  return { flags, roll, message, token };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('attack card warnings', () => {
  it.each([
    { natural: 20, range: 19, expected: 'srd35e.ROLL.NaturalTwenty', confirmed: 25 },
    { natural: 19, range: 19, expected: 'srd35e.ROLL.ATTACK_CARD.CriticalThreat', confirmed: 25 },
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
      .toBe(confirmed === null ? null : `srd35e.ROLL.ATTACK_CARD.ConfirmCritical: ${confirmed}`);
    expect(!!html.querySelector('.callout.fumble')).toBe(natural === 1);
  });

  it('renders the selected ammunition snapshot on the attack card', () => {
    const { flags, roll } = fixture([]);
    flags.selectedAmmo = { itemUuid: 'Actor.archer.Item.arrows', name: 'Fire Arrows' };
    const html = document.createElement('div');
    html.innerHTML = buildAttackCardContent(roll, flags, '');

    expect(html.querySelector('.attack-card-ammo')?.textContent).toContain('Fire Arrows');
  });

  it('renders an untargeted ranged attack with its ammo snapshot and retarget control', () => {
    const { flags, roll } = fixture([]);
    flags.targets = [];
    flags.selectedAmmo = { itemUuid: 'Actor.archer.Item.arrows', name: 'Fire Arrows' };
    const html = document.createElement('div');
    html.innerHTML = buildAttackCardContent(roll, flags, '');

    expect(html.querySelector('.actor-info.target .no-target')).not.toBeNull();
    expect(html.querySelector('[data-action="retarget"]')).not.toBeNull();
    expect(html.querySelector('.attack-card-ammo')?.textContent).toContain('Fire Arrows');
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
    await expect(buildAttackCard({} as ActorSrd35e, roll, [], flags, mode)).resolves.toBe(message);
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
      'flags.srd35e.attackCard.warnings': ['Out of range', 'No action remaining'],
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
    const actor = Object.assign(Object.create(null) as ActorSrd35e, { isOwner, name: 'Actor' });
    vi.stubGlobal('game', { ...game, user: { isGM }, settings: { get: () => selfDefense } });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: () => actor } });
    const html = document.createElement('div');
    html.innerHTML = buildAttackCardContent(roll, flags, '');
    wireAttackRollCardButton(message, html);
    expect(!!html.querySelector('[data-action="apply-attack"]')).toBe(visible);
  });

  it('replaces an undone target while preserving other resolved rows and attack snapshots', async () => {
    const { flags, token } = retargetFixture(false);
    flags.selectedAmmo = { itemUuid: 'Actor.archer.Item.arrows', name: 'Fire Arrows' };
    flags.targetDistance = 35;
    flags.modifierList = [{ id: 'rangePenalty', label: 'Range', value: -2 }];
    flags.warnings = ['Out of range'];
    flags.targets[0] = { ...flags.targets[0], resolved: true, hit: true, resolutionMessageId: 'old' };
    flags.targets.push({
      actorUuid: 'Actor.prior', tokenUuid: 'Scene.a.Token.prior', targetImage: '',
      resolved: true, hit: false, resolutionMessageId: 'prior-resolution',
    });
    flags.lastResolutionMessageId = 'old';
    flags.replayAvailable = true;
    const old = { getFlag: () => ({ undone: true, attackAttemptId: flags.attackAttemptId }) };
    (game.messages as unknown as Map<string, unknown>).set('old', old);
    await retargetAttack('card', [token.uuid], 'owner');
    expect(flags.targets).toEqual([
      expect.objectContaining({ actorUuid: 'Actor.prior', resolved: true, hit: false }),
      expect.objectContaining({ tokenUuid: token.uuid, resolved: false }),
    ]);
    expect(flags.selectedAmmo).toEqual({ itemUuid: 'Actor.archer.Item.arrows', name: 'Fire Arrows' });
    expect(flags.targetDistance).toBe(35);
    expect(flags.modifierList).toEqual([{ id: 'rangePenalty', label: 'Range', value: -2 }]);
    expect(flags.warnings).toEqual(['Out of range']);
  });

  it.each([false, true])('serializes retarget before claims (combat=%s), rejecting stale snapshots', async inCombat => {
    const { flags, roll, token } = retargetFixture(inCombat);
    const snapshot = resolutionSnapshot(flags);
    let finish!: (value: string) => void;
    vi.mocked(roll.getTooltip).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const retarget = retargetAttack('card', [token.uuid], 'owner');
    await vi.waitFor(() => expect(roll.getTooltip).toHaveBeenCalled());
    const claim = changeResolutionClaim('card', 'Actor.defender', 'claim', 'owner', false, snapshot);
    finish('');
    await retarget;
    await expect(claim).rejects.toThrow('targets changed');
    expect(flags.targets[0].tokenUuid).toBe(token.uuid);
    expect(flags.resolutionClaim).toBeUndefined();
  });

  it.each([false, true])('rejects retarget after a claim wins (combat=%s)', async inCombat => {
    const { flags, token } = retargetFixture(inCombat);
    const snapshot = resolutionSnapshot(flags);
    const claim = changeResolutionClaim('card', 'Actor.defender', 'claim', 'owner', false, snapshot);
    const retarget = retargetAttack('card', [token.uuid], 'owner');
    await claim;
    await expect(retarget).rejects.toThrow('resolution is in progress');
    expect(flags.targets[0].tokenUuid).toBeNull();
    await changeResolutionClaim('card', 'Actor.defender', 'claim', 'owner', true, '');
  });

  it('keeps the same message queue when combat spending is recorded during retargeting', async () => {
    const { flags, roll, token } = retargetFixture(false);
    let finish!: (value: string) => void;
    vi.mocked(roll.getTooltip).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const retarget = retargetAttack('card', [token.uuid], 'owner');
    await vi.waitFor(() => expect(roll.getTooltip).toHaveBeenCalled());
    flags.bonusSettlement = {
      combatUuid: 'Combat.test', combatantId: 'one', sequenceId: 'sequence', roundRevision: 0,
      budgetId: 'budget', isFree: false, isAoO: false, charge: false, defensiveFighting: false, twoWeaponFighting: null, status: 'settled',
    };
    const snapshot = resolutionSnapshot(flags);
    const claim = changeResolutionClaim('card', 'Actor.defender', 'claim', 'owner', false, snapshot);
    finish('');
    await retarget;
    await expect(claim).rejects.toThrow('targets changed');
    expect(flags.targets[0].tokenUuid).toBe(token.uuid);
  });

  it('checks the requesting user and rejects AoOs and invalid target documents', async () => {
    const { flags, token } = retargetFixture(false);
    await expect(retargetAttack('card', [token.uuid], 'outsider')).rejects.toThrow('ActionNotAuthorized');
    flags.aooProvocationId = 'provocation';
    await expect(retargetAttack('card', [token.uuid], 'gm')).rejects.toThrow('ActionNotAuthorized');
    delete flags.aooProvocationId;
    await expect(retargetAttack('card', ['Actor.defender'], 'owner')).rejects.toThrow('target is unavailable');
    expect(flags.targets[0].tokenUuid).toBeNull();
  });

  it('routes ordinary player retargeting with the selected token UUIDs to the active GM', async () => {
    const { message, flags, roll } = fixture([]);
    Object.assign(message, { id: 'card' });
    const actor = { isOwner: true };
    const target = { actor: { uuid: 'Actor.other' }, document: { uuid: 'Scene.a.Token.b' } };
    vi.stubGlobal('game', {
      ...game, user: { id: 'owner', isGM: false, targets: new Set([target]) },
      users: { activeGM: { id: 'gm' } }, settings: { get: () => false },
    });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: () => actor } });
    const html = document.createElement('div');
    html.innerHTML = buildAttackCardContent(roll, flags, '');
    wireAttackRollCardButton(message, html);
    html.querySelector<HTMLElement>('[data-action="retarget"]')!.click();
    await vi.waitFor(() => expect(requestGm).toHaveBeenCalledWith(
      'retargetAttack', { messageId: 'card', targetTokenUuids: ['Scene.a.Token.b'] }
    ));
    expect(message.update).not.toHaveBeenCalled();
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
