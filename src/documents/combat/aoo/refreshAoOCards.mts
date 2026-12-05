import { SYSTEM_ID } from '@settings/shared.mjs';
import { type AoOCardFlags, wireAoOCardButtons } from '@source/dice/chatCards/aooCard/aooCard.mjs';

import { getBonusRounds } from '../bonusRoundStore.mjs';
import type { CombatSrd35e } from '../CombatSrd35e.mjs';
import { getAoOProvocations, isAoOProvocationPending } from './eligibility.mjs';
import type { AoOProvocation } from './provocations.mjs';

interface AffectedCard {
  combatId?: string;
  combatantId?: string;
  tokenUuid?: string;
  actorUuid?: string;
}

interface DocumentIdentity {
  id?: string;
  uuid?: string;
  documentName?: string;
  parent?: DocumentIdentity | null;
  actor?: DocumentIdentity | null;
}

const COMBAT_CARD_PATHS = [
  'round', 'turn', 'scene', 'active',
  `flags.${SYSTEM_ID}.aooProvocations`,
  `flags.${SYSTEM_ID}.bonusRounds`,
  `flags.${SYSTEM_ID}.bonusAttackReceipts`,
];

function affectsCombatCards(changes: Record<string, unknown>): boolean {
  return Object.keys(foundry.utils.flattenObject(changes)).some(key => {
    const path = key.replace(/(^|\.)-=/g, '$1');
    return COMBAT_CARD_PATHS.some(relevant =>
      path === relevant || path.startsWith(`${relevant}.`) || relevant.startsWith(`${path}.`));
  });
}

function actorUuid(document: DocumentIdentity | null | undefined): string | undefined {
  if (document?.documentName === 'Actor') return document.uuid;
  return document?.actor?.uuid ?? (document?.parent?.documentName === 'Actor' ? document.parent.uuid : undefined);
}

function affectsRecord(combat: CombatSrd35e, record: AoOProvocation, affected: AffectedCard): boolean {
  if (affected.combatId && affected.combatId !== combat.id) return false;
  const combatantIds = [record.provokerCombatantId, ...record.opportunities.map(opportunity => opportunity.combatantId)];
  if (affected.combatantId) return combatantIds.includes(affected.combatantId);
  if (affected.tokenUuid) {
    return record.provokerTokenUuid === affected.tokenUuid
      || record.opportunities.some(opportunity => opportunity.tokenUuid === affected.tokenUuid);
  }
  if (affected.actorUuid) {
    return combatantIds.some(id => combat.combatants.get(id)?.actor?.uuid === affected.actorUuid);
  }
  return !!affected.combatId;
}

function refreshAoOCards(affected: readonly AffectedCard[]): void {
  for (const root of document.querySelectorAll<HTMLElement>('.chat-message[data-message-id] .aoo-card')) {
    try {
      const html = root.closest<HTMLElement>('.chat-message[data-message-id]');
      const message = html?.dataset.messageId ? game.messages.get(html.dataset.messageId) : undefined;
      const flags = message?.getFlag(SYSTEM_ID, 'aooCard') as AoOCardFlags | undefined;
      if (!html || !message || !flags) continue;
      if (root.dataset.pending !== 'true' && !affected.some(change => change.combatId === flags.combatId)) continue;
      const combat = game.combats.get(flags.combatId);
      const round = combat && getBonusRounds(combat).find(candidate => candidate.id === flags.roundId);
      const record = combat && round?.aoo
        && getAoOProvocations(combat).find(candidate => candidate.id === round.aoo?.provocationId);
      const pending = !!(combat?.started && round?.status === 'pending' && record && isAoOProvocationPending(record));
      if (root.dataset.pending !== 'true' && !pending) continue;
      if (!affected.some(change => combat && record
        ? affectsRecord(combat, record, change)
        : change.combatId === flags.combatId && !change.combatantId)) continue;
      wireAoOCardButtons(message, html);
    } catch (error) {
      console.error('srd35e | Could not refresh AoO card', error);
      ui.notifications.error('srd35e.COMBAT.AOO_CARD.Failed', { localize: true });
    }
  }
}

function registerAoOCardRefresh(): void {
  const changes: AffectedCard[] = [];
  function schedule(affected: AffectedCard): void {
    if (!affected.combatId && !affected.tokenUuid && !affected.actorUuid) return;
    changes.push(affected);
    if (changes.length !== 1) return;
    queueMicrotask(() => refreshAoOCards(changes.splice(0)));
  }

  Hooks.on('updateCombat', (document: unknown, changes: unknown) => {
    if (changes && typeof changes === 'object' && affectsCombatCards(changes as Record<string, unknown>)) {
      schedule({ combatId: (document as DocumentIdentity).id });
    }
  });
  Hooks.on('deleteCombat', (document: unknown) => schedule({ combatId: (document as DocumentIdentity).id }));
  for (const event of ['updateCombatant', 'deleteCombatant']) {
    Hooks.on(event, (document: unknown) => {
      const combatant = document as DocumentIdentity;
      schedule({ combatId: combatant.parent?.id, combatantId: combatant.id });
    });
  }
  Hooks.on('updateToken', (token: unknown) => schedule({ tokenUuid: (token as DocumentIdentity).uuid }));
  Hooks.on('updateActor', actor => schedule({ actorUuid: actor.uuid }));
  for (const event of ['createItem', 'updateItem', 'deleteItem']) {
    Hooks.on(event, (document: unknown) => schedule({ actorUuid: actorUuid(document as DocumentIdentity) }));
  }
  for (const event of ['createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect']) {
    Hooks.on(event, (document: unknown) => schedule({ actorUuid: actorUuid((document as DocumentIdentity).parent) }));
  }
}

export { refreshAoOCards, registerAoOCardRefresh };
