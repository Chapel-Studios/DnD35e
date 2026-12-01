import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (data: unknown, sender: unknown) => void;
let listener: Listener;
const emit = vi.fn();

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  emit.mockReset();
  vi.stubGlobal('foundry', { utils: { randomID: () => 'request1' } });
  vi.stubGlobal('game', {
    user: { id: 'player', isGM: false },
    users: { activeGM: { id: 'gm' }, get: (id: string) => ({ id }) },
    socket: { emit, on: (_channel: string, callback: Listener) => { listener = callback; } },
    i18n: { localize: (key: string) => key },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GM requests', () => {
  it('targets the active GM and ignores forged responses from other users', async () => {
    const { activateGmRequests, requestGm } = await import('@helpers/gmRequests.mjs');
    activateGmRequests();
    const request = requestGm('test', { value: 1 });
    expect(emit).toHaveBeenCalledWith('system.dnd35e', {
      eventType: 'gmRequest', id: 'request1', type: 'test', payload: { value: 1 },
    }, { recipients: ['gm'] });
    listener({ eventType: 'gmResponse', id: 'request1', ok: false }, 'attacker');
    listener({ eventType: 'gmResponse', id: 'request1', ok: true }, 'gm');
    await expect(request).resolves.toBeUndefined();
  });

  it('reports an offline GM, rejection, and an uncertain timeout', async () => {
    const { activateGmRequests, requestGm } = await import('@helpers/gmRequests.mjs');
    activateGmRequests();
    Object.assign(game.users, { activeGM: null });
    await expect(requestGm('test', {})).rejects.toThrow('NoActiveGm');
    Object.assign(game.users, { activeGM: { id: 'gm' } });
    const rejected = requestGm('test', {});
    listener({ eventType: 'gmResponse', id: 'request1', ok: false }, 'gm');
    await expect(rejected).rejects.toThrow('Rejected');
    const timeout = requestGm('test', {});
    const expectation = expect(timeout).rejects.toThrow('Timeout');
    await vi.advanceTimersByTimeAsync(10000);
    await expectation;
  });

  it('executes only registered handlers on the active GM with the server-supplied sender', async () => {
    const { activateGmRequests, registerGmRequest } = await import('@helpers/gmRequests.mjs');
    const handler = vi.fn().mockResolvedValue(undefined);
    registerGmRequest('test', handler);
    activateGmRequests();
    const message = { eventType: 'gmRequest', id: 'r', type: 'test', payload: { senderId: 'spoofed' } };
    listener(message, 'player');
    expect(handler).not.toHaveBeenCalled();
    Object.assign(game, { user: { id: 'gm', isGM: true } });
    listener(message, 'player');
    await vi.waitFor(() => expect(emit).toHaveBeenCalled());
    expect(handler).toHaveBeenCalledWith({ senderId: 'spoofed' }, 'player');
    expect(emit).toHaveBeenCalledWith('system.dnd35e', { eventType: 'gmResponse', id: 'r', ok: true }, { recipients: ['player'] });
  });

  it('deduplicates in-flight and completed deliveries per authenticated sender', async () => {
    const { activateGmRequests, registerGmRequest } = await import('@helpers/gmRequests.mjs');
    let release!: () => void;
    const handler = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
    registerGmRequest('test', handler);
    activateGmRequests();
    Object.assign(game, { user: { id: 'gm', isGM: true } });
    const message = { eventType: 'gmRequest', id: 'r', type: 'test', payload: {} };
    listener(message, 'player');
    listener(message, 'player');
    expect(handler).toHaveBeenCalledOnce();
    release();
    await vi.waitFor(() => expect(emit).toHaveBeenCalledTimes(2));
    listener(message, 'player');
    await vi.waitFor(() => expect(emit).toHaveBeenCalledTimes(3));
    expect(handler).toHaveBeenCalledOnce();
    listener(message, 'other');
    expect(handler).toHaveBeenCalledTimes(2);
    release();
    await vi.waitFor(() => expect(emit).toHaveBeenCalledTimes(4));
  });
});
