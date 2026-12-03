// @vitest-environment happy-dom

import { Creature } from '@actors/creature/Creature.mjs';
import { registerAoOCardRefresh } from '@documents/combat/aoo/refreshAoOCards.mjs';
import { wireAoOCardButtons } from '@source/dice/chatCards/aooCard/aooCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(async () => {
  const handlebars = (await import('handlebars')).default;
  handlebars.registerHelper('localize', (key: string) => key);
  vi.stubGlobal('Handlebars', handlebars);
});

function setup() {
  const hooks = new Map<string, (...args: unknown[]) => void>();
  const scene = { id: 'scene' };
  const actor = Object.defineProperties(Object.create(Creature.prototype), {
    uuid: { value: 'Actor.reactor' },
    system: { value: { aooCount: 1, actions: { attack: { isTopLevel: true, canBeUsedAsAoO: true } } } },
    statuses: { value: new Set(['totalDefense']) },
  });
  const combatants = new Map([
    ['mover', { id: 'mover', actor: { uuid: 'Actor.mover' }, token: { uuid: 'Token.mover', parent: scene, disposition: 1 } }],
    ['reactor', {
      id: 'reactor', name: 'Reactor', isOwner: true, actor,
      token: { uuid: 'Token.reactor', parent: scene, disposition: -1 }, getFlag: () => ({ actions: { aoo: 1 } }),
    }],
  ]);
  const opportunity = {
    combatantId: 'reactor', tokenUuid: 'Token.reactor', movementId: 'move', pathIndex: 0,
    initiativeOrder: 0, position: {}, reactorPosition: {},
  };
  const record = {
    id: 'move', kind: 'movement', round: 1, state: 'pending', provokerCombatantId: 'mover',
    provokerTokenUuid: 'Token.mover', opportunities: [opportunity], segments: [], bonusBudgetId: null,
  };
  const round = { id: 'round', status: 'pending', aoo: { provocationId: 'move', optedIn: [] } };
  const flags = { aooProvocations: [record], bonusRounds: [round] };
  const combat = {
    id: 'combat', started: true, scene, combatants,
    getFlag: (_scope: string, key: string) => flags[key as keyof typeof flags],
  };
  const messages = new Map([
    ['live', { author: { isGM: true }, getFlag: () => ({ combatId: 'combat', roundId: 'round' }) }],
    ['closed', { author: { isGM: true }, getFlag: () => ({ combatId: 'old', roundId: 'round' }) }],
  ]);
  const combats = new Map([['combat', combat]]);
  vi.stubGlobal('Hooks', { on: (name: string, callback: (...args: unknown[]) => void) => hooks.set(name, callback) });
  const flattenObject = (value: Record<string, unknown>, prefix = ''): Record<string, unknown> =>
    Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return entry && typeof entry === 'object' && !Array.isArray(entry)
        ? Object.entries(flattenObject(entry as Record<string, unknown>, path))
        : [[path, entry]];
    }));
  vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, flattenObject } });
  vi.stubGlobal('game', {
    ...game, user: { isGM: false }, messages, combats, i18n: { localize: (key: string) => key },
  });
  vi.stubGlobal('CONST', { ...CONST, TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1 } });
  document.body.innerHTML = `
    <div class="chat-message" data-message-id="live"><div class="aoo-card"></div></div>
    <div class="chat-message" data-message-id="live"><div class="aoo-card"></div></div>
    <div class="chat-message" data-message-id="closed"><div class="aoo-card"></div></div>`;
  for (const html of document.querySelectorAll<HTMLElement>('.chat-message')) {
    const message = messages.get(html.dataset.messageId!);
    if (message) wireAoOCardButtons(message as unknown as ChatMessage, html);
  }
  registerAoOCardRefresh();
  return { hooks, actor, record, round, combat, combats };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('AoO card refresh', () => {
  it.each(['createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect'])(
    'refreshes both visible copies after %s on an owned item',
    async event => {
      const { hooks, actor } = setup();
      const closed = document.querySelector('[data-message-id="closed"] .aoo-card');
      expect(document.querySelector('[data-action="aoo-opt-in"]')).toBeNull();
      actor.statuses.clear();
      hooks.get(event)!({ parent: { documentName: 'Item', actor: { uuid: actor.uuid } } });
      await Promise.resolve();
      expect(document.querySelectorAll('[data-message-id="live"] [data-action="aoo-opt-in"]')).toHaveLength(2);
      expect(document.querySelector('[data-message-id="closed"] .aoo-card')).toBe(closed);
    }
  );

  it('ignores unrelated changes, closes once on combat deletion, and reopens after reconciliation', async () => {
    const { hooks, actor, combat, combats, record } = setup();
    const original = document.querySelector('[data-message-id="live"] .aoo-card');
    hooks.get('updateActor')!({ uuid: 'Actor.unrelated' });
    await Promise.resolve();
    expect(document.querySelector('[data-message-id="live"] .aoo-card')).toBe(original);
    hooks.get('updateCombat')!({ id: 'combat' }, { name: 'Unrelated change' });
    await Promise.resolve();
    expect(document.querySelector('[data-message-id="live"] .aoo-card')).toBe(original);
    combats.delete('combat');
    hooks.get('deleteCombat')!({ id: 'combat' });
    await Promise.resolve();
    const closed = document.querySelector('[data-message-id="live"] .aoo-card');
    expect(closed).not.toBe(original);
    expect(closed?.getAttribute('data-pending')).toBe('false');
    hooks.get('deleteCombat')!({ id: 'combat' });
    await Promise.resolve();
    expect(document.querySelector('[data-message-id="live"] .aoo-card')).toBe(closed);
    combats.set('combat', combat);
    actor.statuses.clear();
    record.state = 'pending';
    hooks.get('updateCombat')!({ id: 'combat' }, { flags: { dnd35e: { aooProvocations: [record] } } });
    await Promise.resolve();
    expect(document.querySelector('[data-message-id="live"] [data-action="aoo-opt-in"]')).not.toBeNull();
  });

  it('refreshes an actor-owned effect without touching a closed card', async () => {
    const { hooks, actor } = setup();
    actor.statuses.clear();
    hooks.get('deleteActiveEffect')!({ parent: { documentName: 'Actor', uuid: actor.uuid } });
    await Promise.resolve();
    expect(document.querySelector('[data-message-id="live"] [data-action="aoo-opt-in"]')).not.toBeNull();
  });
});
