import { SYSTEM_ID } from '@settings/shared.mjs';

type GmRequestHandler = (payload: unknown, senderId: string) => Promise<void>;

const handlers = new Map<string, GmRequestHandler>();
const pending = new Map<string, { gmId: string; resolve: () => void; reject: (error: Error) => void }>();
const channel = `system.${SYSTEM_ID}`;
const timeoutMs = 10000;

function registerGmRequest(type: string, handler: GmRequestHandler): void {
  if (handlers.has(type)) throw new Error(`Duplicate GM request handler: ${type}`);
  handlers.set(type, handler);
}

function requestGm(type: string, payload: unknown): Promise<void> {
  const gm = game.users.activeGM;
  if (!gm) return Promise.reject(new Error(game.i18n.localize('dnd35e.GM_REQUEST.NoActiveGm')));
  const id = foundry.utils.randomID();
  if (pending.has(id)) return Promise.reject(new Error('Duplicate GM request ID.'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(game.i18n.localize('dnd35e.GM_REQUEST.Timeout')));
    }, timeoutMs);
    pending.set(id, {
      gmId: gm.id,
      resolve: () => { clearTimeout(timer); resolve(); },
      reject: error => { clearTimeout(timer); reject(error); },
    });
    try {
      game.socket.emit(channel, { eventType: 'gmRequest', id, type, payload }, { recipients: [gm.id] });
    } catch (error) {
      pending.delete(id);
      clearTimeout(timer);
      reject(error);
    }
  });
}

function activateGmRequests(): void {
  game.socket.on(channel, (message: unknown, senderId: unknown) => {
    if (typeof message !== 'object' || message === null || typeof senderId !== 'string') return;
    const data = message as Record<string, unknown>;
    if (typeof data.id !== 'string' || !data.id) return;
    if (data.eventType === 'gmResponse') {
      const request = pending.get(data.id);
      if (!request || request.gmId !== senderId || typeof data.ok !== 'boolean') return;
      pending.delete(data.id);
      if (data.ok) request.resolve();
      else request.reject(new Error(game.i18n.localize('dnd35e.GM_REQUEST.Rejected')));
      return;
    }
    if (data.eventType !== 'gmRequest' || typeof data.type !== 'string'
      || !game.user?.isGM || game.users.activeGM?.id !== game.user.id) return;
    const handler = handlers.get(data.type);
    if (!game.users.get(senderId)) return;
    void (async () => {
      let ok = false;
      try {
        if (!handler) throw new Error('Unregistered GM request.');
        await handler(data.payload, senderId);
        ok = true;
      } catch (error) {
        console.error(`dnd35e | GM request ${data.type} failed`, error);
      }
      game.socket.emit(channel, { eventType: 'gmResponse', id: data.id, ok }, { recipients: [senderId] });
    })();
  });
}

export { activateGmRequests, registerGmRequest, requestGm };
