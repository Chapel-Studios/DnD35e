import { getAoOProvocations, isAoOOpportunityAvailable, isAoOProvocationPending } from '@documents/combat/aoo/eligibility.mjs';
import { requestAoOCard } from '@documents/combat/aoo/rounds.mjs';
import type { BonusRound } from '@documents/combat/bonusRounds.mjs';
import { getBonusRounds } from '@documents/combat/bonusRoundStore.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import templateSource from './aoo-card.hbs?raw';

const template = Handlebars.compile(templateSource, { preventIndent: true });
interface AoOCardFlags { combatId: string; roundId: string }

function buildAoOCardContent(combat: CombatDnd35e | undefined, round: BonusRound | undefined): string {
  const invitation = round?.aoo;
  const record = combat && invitation && getAoOProvocations(combat).find(record => record.id === invitation.provocationId);
  const pending = !!(combat?.started && round?.status === 'pending' && record && isAoOProvocationPending(record));
  return template({
    roundId: round?.id,
    provoker: record && combat?.combatants.get(record.provokerCombatantId)?.name,
    pending,
    status: game.i18n.localize(`dnd35e.COMBAT.AOO_CARD.${pending ? 'Pending' : 'Closed'}`),
    participants: record?.opportunities.map(opportunity => {
      const combatant = combat?.combatants.get(opportunity.combatantId);
      const selected = round?.aoo?.optedIn.includes(opportunity.combatantId);
      const available = !!combat && isAoOOpportunityAvailable(combat, record, opportunity);
      return {
        id: opportunity.combatantId,
        name: combatant?.name ?? game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.UnavailableCombatant'),
        selected,
        available,
        canRespond: pending && available && !!(game.user?.isGM || combatant?.isOwner),
        label: game.i18n.localize(`dnd35e.COMBAT.AOO_CARD.${selected ? 'Withdraw' : 'OptIn'}`),
      };
    }),
    canStart: pending && !!game.user?.isGM,
    startDisabled: !record?.opportunities.some(opportunity =>
      combat && invitation?.optedIn.includes(opportunity.combatantId) && isAoOOpportunityAvailable(combat, record, opportunity)),
  });
}

async function createAoOCard(combat: CombatDnd35e, round: BonusRound): Promise<void> {
  if (game.messages.some(message => {
    const flags = message.getFlag(SYSTEM_ID, 'aooCard') as AoOCardFlags | undefined;
    return !!message.author?.isGM && flags?.combatId === combat.id && flags.roundId === round.id;
  })) return;
  const message = await ChatMessage.create(new ChatMessage({
    content: buildAoOCardContent(combat, round),
    whisper: [],
    blind: false,
    flags: { dnd35e: { aooCard: { combatId: combat.id, roundId: round.id } satisfies AoOCardFlags } },
  }).toObject());
  if (!message) throw new Error('Could not create public AoO card.');
}

function wireAoOCardButtons(message: ChatMessage, html: HTMLElement): void {
  const root = html.querySelector<HTMLElement>('.aoo-card');
  if (!root) return;
  const flags = message.getFlag(SYSTEM_ID, 'aooCard') as AoOCardFlags | undefined;
  const combat = flags && game.combats.get(flags.combatId);
  const round = combat && getBonusRounds(combat).find(round => round.id === flags?.roundId);
  root.outerHTML = buildAoOCardContent(message.author?.isGM ? combat : undefined, round);
  let pending = false;
  for (const button of html.querySelectorAll<HTMLButtonElement>('.aoo-card button')) {
    button.addEventListener('click', () => {
      if (pending) return;
      pending = true;
      button.disabled = true;
      void requestAoOCard(message.id, button.dataset.combatantId ?? null, button.dataset.optedIn === 'true')
        .catch(error => {
          console.error('dnd35e | Could not update AoO opportunity', error);
          ui.notifications.error('dnd35e.COMBAT.AOO_CARD.Failed', { localize: true });
        }).finally(() => { pending = false; button.disabled = false; });
    });
  }
}

export { buildAoOCardContent, createAoOCard, wireAoOCardButtons };
export type { AoOCardFlags };
