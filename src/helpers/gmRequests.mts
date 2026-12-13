import { SYSTEM_ID } from '@settings/shared.mjs';

type GmRequestHandler = (payload: unknown, senderId: string) => Promise<void>;

const handlers = new Map<string, GmRequestHandler>();
const pending = new Map<string, { gmId: string; resolve: () => void; reject: (error: Error) => void }>();
const handled = new Map<string, { result: Promise<boolean>; expiresAt: number | null }>();
const channel = `system.${SYSTEM_ID}`;
const timeoutMs = 10000;
const replayWindowMs = 60000;
const maxHandledRequests = 1000;

function isActiveGm(): boolean {
  return !!game.user?.isGM && game.users.activeGM?.id === game.user.id;
}

function registerGmRequest(type: string, handler: GmRequestHandler): void {
  if (handlers.has(type)) throw new Error(`Duplicate GM request handler: ${type}`);
  handlers.set(type, handler);
}

function requestGm(type: string, payload: unknown): Promise<void> {
  const gm = game.users.activeGM;
  if (!gm) return Promise.reject(new Error(game.i18n.localize('srd35e.GM_REQUEST.NoActiveGm')));
  const id = foundry.utils.randomID();
  if (pending.has(id)) return Promise.reject(new Error('Duplicate GM request ID.'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(game.i18n.localize('srd35e.GM_REQUEST.Timeout')));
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
      else request.reject(new Error(game.i18n.localize('srd35e.GM_REQUEST.Rejected')));
      return;
    }
    if (data.eventType !== 'gmRequest' || typeof data.type !== 'string' || !isActiveGm()) return;
    const handler = handlers.get(data.type);
    if (!game.users.get(senderId)) return;
    void (async () => {
      const now = Date.now();
      for (const [key, entry] of handled) {
        if (entry.expiresAt !== null && entry.expiresAt <= now) handled.delete(key);
      }
      const key = `${senderId}\0${data.id}`;
      let entry = handled.get(key);
      if (!entry && handled.size >= maxHandledRequests) {
        const oldestCompleted = [...handled].find(([, candidate]) => candidate.expiresAt !== null);
        if (oldestCompleted) handled.delete(oldestCompleted[0]);
      }
      if (!entry && handled.size < maxHandledRequests) {
        const result = (async () => {
          try {
            if (!handler) throw new Error('Unregistered GM request.');
            await handler(data.payload, senderId);
            return true;
          } catch (error) {
            console.error(`srd35e | GM request ${data.type} failed`, error);
            return false;
          }
        })();
        entry = { result, expiresAt: null };
        handled.set(key, entry);
        const completedEntry = entry;
        void result.then(() => { completedEntry.expiresAt = Date.now() + replayWindowMs; });
      }
      const ok = entry ? await entry.result : false;
      game.socket.emit(channel, { eventType: 'gmResponse', id: data.id, ok }, { recipients: [senderId] });
    })();
  });
}

export { activateGmRequests, isActiveGm, registerGmRequest, requestGm };
