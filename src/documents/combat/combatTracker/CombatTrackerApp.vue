<script setup lang="ts">
  import type { CombatTrackerContext } from '@documents/combat/combatTrackerTypes.mjs';
  import { ref } from 'vue';

  import CombatTrackerRow from './CombatTrackerRow.vue';

  interface Props {
    context: CombatTrackerContext;
  }

  defineProps<Props>();
  const showBonusSetup = ref(false);

  function localize (key: string, data?: Record<string, string | number | boolean>): string {
    return data ? game.i18n.format(key, data) : game.i18n.localize(key);
  }
</script>

<template>
  <header class="combat-tracker-header">
    <nav v-if="context.isGM" class="encounters" :class="context.css" :aria-label="localize('COMBAT.NavLabel')">
      <template v-if="context.displayCycle">
        <button
          type="button"
          class="inline-control icon fa-solid fa-plus"
          data-action="createCombat"
          data-tooltip
          :aria-label="localize('COMBAT.Create')"
        />
        <div class="cycle-combats">
          <button
            type="button"
            class="inline-control icon fa-solid fa-caret-left"
            data-action="cycleCombat"
            :data-combat-id="context.previousId"
            :disabled="!context.previousId"
            data-tooltip
            :aria-label="localize('COMBAT.EncounterPrevious')"
          />
          <div class="encounter-count">
            <span class="value">{{ context.currentIndex }}</span>
            <span class="separator">/</span>
            <span class="max">{{ context.combats.length }}</span>
          </div>
          <button
            type="button"
            class="inline-control icon fa-solid fa-caret-right"
            data-action="cycleCombat"
            :data-combat-id="context.nextId"
            :disabled="!context.nextId"
            data-tooltip
            :aria-label="localize('COMBAT.EncounterNext')"
          />
        </div>
        <button type="button" class="inline-control icon fa-solid fa-gear" data-action="trackerSettings" data-tooltip :aria-label="localize('COMBAT.Settings')" />
      </template>
      <template v-else-if="context.combats.length">
        <button type="button" class="inline-control icon fa-solid fa-plus" data-action="createCombat" data-tooltip :aria-label="localize('COMBAT.Create')" />
        <button
          v-for="combat in context.combats"
          :key="combat.id"
          type="button"
          class="inline-control"
          :class="{ active: combat.active }"
          data-action="cycleCombat"
          :data-combat-id="combat.id"
          data-tooltip
          :aria-label="combat.name"
        >
          {{ combat.label }}
        </button>
        <button type="button" class="inline-control icon fa-solid fa-gear" data-action="trackerSettings" data-tooltip :aria-label="localize('COMBAT.Settings')" />
      </template>
      <template v-else>
        <button type="button" class="combat-control-lg" data-action="createCombat">
          <i class="fa-solid fa-plus" inert />
          <span>{{ localize('COMBAT.Create') }}</span>
        </button>
      </template>
    </nav>

    <h2 v-if="context.combatName" class="encounter-name">{{ context.combatName }}</h2>

    <div class="encounter-controls" :class="{ combat: context.hasCombat }">
      <div class="control-buttons left flexrow">
        <template v-if="context.isGM">
          <button
            type="button"
            class="inline-control combat-control icon fa-solid fa-users"
            data-action="rollAll"
            :disabled="!context.combatTurnsLength"
            data-tooltip="COMBAT.RollAll"
            :aria-label="localize('COMBAT.RollAll')"
          />
          <button
            type="button"
            class="inline-control combat-control icon fa-solid fa-users-cog"
            data-action="rollNPC"
            :disabled="!context.combatTurnsLength"
            data-tooltip="COMBAT.RollNPC"
            :aria-label="localize('COMBAT.RollNPC')"
          />
        </template>
        <template v-else>
          <div class="spacer" />
          <div class="spacer" />
        </template>
      </div>

      <strong class="encounter-title">
        <template v-if="context.combats.length">
          {{ context.combatRound ? localize('COMBAT.Round', { round: context.combatRound }) : localize('COMBAT.NotStarted') }}
        </template>
        <template v-else>{{ localize('COMBAT.None') }}</template>
      </strong>

      <div class="control-buttons right flexrow">
        <div class="spacer" />
        <button
          type="button"
          class="encounter-context-menu inline-control combat-control icon fa-solid fa-ellipsis-vertical"
          :disabled="!(context.isGM && context.hasCombat)"
        />
      </div>
    </div>
  </header>

  <section v-if="context.isGM && context.combatRound" class="bonus-round">
    <button type="button" class="inline-control" @click="showBonusSetup = !showBonusSetup">
      {{ localize('dnd35e.COMBAT.BONUS_ROUND.Create') }}
    </button>
    <form v-if="showBonusSetup" @submit.prevent>
      <p>{{ localize('dnd35e.COMBAT.BONUS_ROUND.SetupLimitations') }}</p>
      <label>
        {{ localize('dnd35e.COMBAT.BONUS_ROUND.RoundCount') }}
        <input type="number" name="roundCount" value="1" min="1" max="100">
      </label>
      <div v-for="turn in context.turns" :key="turn.id" class="bonus-setup-participant" data-bonus-participant>
        <label><input type="checkbox" name="participant" :value="turn.id"> {{ turn.name }}</label>
        <select multiple :aria-label="localize('dnd35e.COMBAT.BONUS_ROUND.GrantLabel')">
          <option value="fullRound" selected>{{ localize('dnd35e.COMBAT.BONUS_ROUND.Grant.fullRound') }}</option>
          <option value="standard">{{ localize('dnd35e.COMBAT.BONUS_ROUND.Grant.standard') }}</option>
          <option value="move">{{ localize('dnd35e.COMBAT.BONUS_ROUND.Grant.move') }}</option>
          <option value="aoo" disabled>{{ localize('dnd35e.COMBAT.BONUS_ROUND.Grant.aoo') }}</option>
        </select>
      </div>
      <button type="button" data-action="createBonusRound">{{ localize('dnd35e.COMBAT.BONUS_ROUND.CreatePending') }}</button>
    </form>
    <div v-for="pending in context.pendingBonusRounds" :key="pending.id" class="bonus-pending">
      <span>{{ localize('dnd35e.COMBAT.BONUS_ROUND.PendingSummary', { count: pending.total }) }}: {{ pending.participants.join(', ') }}</span>
      <button type="button" data-action="startBonusRound" :data-bonus-id="pending.id" :disabled="!!context.bonusRound">
        {{ localize('dnd35e.COMBAT.BONUS_ROUND.Start') }}
      </button>
      <button type="button" data-action="discardBonusRound" :data-bonus-id="pending.id">
        {{ localize('dnd35e.COMBAT.BONUS_ROUND.Discard') }}
      </button>
    </div>
  </section>

  <section v-if="context.bonusRound" class="bonus-round" :aria-label="localize('dnd35e.COMBAT.BONUS_ROUND.Label')">
    <header class="bonus-round-header">
      <strong>{{ localize('dnd35e.COMBAT.BONUS_ROUND.TrackerRound', { round: context.bonusRound.round, total: context.bonusRound.total }) }}</strong>
      <button
        v-if="context.isGM"
        type="button"
        class="inline-control"
        data-action="skipBonusTurn"
        :data-bonus-id="context.bonusRound.id"
        :data-bonus-revision="context.bonusRound.revision"
        :disabled="context.bonusRound.awaitingEnd"
      >
        {{ localize('dnd35e.COMBAT.BONUS_ROUND.Skip') }}
      </button>
    </header>
    <ol class="bonus-round-participants plain">
      <li
        v-for="participant in context.bonusRound.participants"
        :key="participant.id"
        :class="{ active: participant.active }"
        :aria-current="participant.active ? 'step' : undefined"
      >
        <strong>{{ participant.name ?? localize('dnd35e.COMBAT.BONUS_ROUND.UnavailableCombatant') }}</strong>
        <span v-if="participant.active">{{ localize('dnd35e.COMBAT.BONUS_ROUND.Current') }}</span>
        <span>{{ localize(`dnd35e.COMBAT.BONUS_ROUND.Status.${participant.status}`) }}</span>
        <small>{{ participant.grants.map(grant => localize(`dnd35e.COMBAT.BONUS_ROUND.Grant.${grant}`)).join(', ') }}</small>
      </li>
    </ol>
    <p v-if="context.bonusRound.awaitingEnd">{{ localize('dnd35e.COMBAT.BONUS_ROUND.AwaitingEnd') }}</p>
    <div v-if="context.isGM && context.pendingBonusOperations.length">
      <p>{{ localize('dnd35e.COMBAT.BONUS_ROUND.PendingActions') }}</p>
      <div v-for="operation in context.pendingBonusOperations" :key="`${operation.flag}-${operation.id}`">
        <small>{{ operation.flag }} / {{ operation.id }} / {{ operation.status }}</small>
        <button type="button" data-action="reconcileBonusOperation" :data-receipt-flag="operation.flag" :data-receipt-id="operation.id">
          {{ localize('dnd35e.COMBAT.BONUS_ROUND.Reconcile') }}
        </button>
      </div>
    </div>
  </section>

  <ol class="combat-tracker plain">
    <CombatTrackerRow
      v-for="turn in context.turns"
      :key="turn.id"
      :turn="turn"
      :is-g-m="context.isGM"
      :has-decimals="context.hasDecimals"
      :initiative-icon="context.initiativeIcon"
    />
  </ol>

  <nav v-if="context.hasCombat && context.combatRound" class="combat-controls end-turn-controls">
    <button
      type="button"
      class="combat-control combat-control-lg"
      data-action="nextTurn"
      :disabled="!(context.isGM || context.control)"
    >
      <i class="fa-solid fa-check" inert />
      <span>{{ localize('COMBAT.TurnEnd') }}</span>
    </button>
  </nav>

  <nav class="combat-controls" data-tooltip-direction="UP">
    <template v-if="context.hasCombat">
      <template v-if="context.isGM">
        <template v-if="context.combatRound">
          <button type="button" class="inline-control combat-control icon fa-solid fa-backward-step" data-action="previousRound" data-tooltip :aria-label="localize('COMBAT.RoundPrev')" />
          <button type="button" class="inline-control combat-control icon fa-solid fa-arrow-left" data-action="previousTurn" data-tooltip :aria-label="localize('COMBAT.TurnPrev')" />
          <button v-if="context.bonusRound" type="button" class="combat-control combat-control-lg" data-action="endBonusRound">
            <i class="fa-solid fa-xmark" inert />
            <span>{{ localize('dnd35e.COMBAT.BONUS_ROUND.End') }}</span>
          </button>
          <button v-else type="button" class="combat-control combat-control-lg" data-action="endCombat">
            <i class="fa-solid fa-xmark" inert />
            <span>{{ localize('COMBAT.End') }}</span>
          </button>
          <button type="button" class="inline-control combat-control icon fa-solid fa-arrow-right" data-action="nextTurn" data-tooltip :aria-label="localize('COMBAT.TurnNext')" />
          <button type="button" class="inline-control combat-control icon fa-solid fa-forward-step" data-action="nextRound" data-tooltip :aria-label="localize('COMBAT.RoundNext')" />
        </template>

        <template v-else>
          <button type="button" class="combat-control combat-control-lg" data-action="startCombat">
            <i class="fa-solid fa-swords" inert />
            <span>{{ localize('COMBAT.Begin') }}</span>
          </button>
        </template>
      </template>
      <template v-else-if="context.control">
        <button v-if="!context.bonusRound" type="button" class="inline-control combat-control icon fa-solid fa-arrow-left" data-action="previousTurn" data-tooltip :aria-label="localize('COMBAT.TurnPrev')" />
        <button type="button" class="combat-control combat-control-lg" data-action="nextTurn">
          <i class="fa-solid fa-check" />
          <span>{{ localize('COMBAT.TurnEnd') }}</span>
        </button>
        <button type="button" class="inline-control combat-control icon fa-solid fa-arrow-right" data-action="nextTurn" data-tooltip :aria-label="localize('COMBAT.TurnNext')" />
      </template>
    </template>
  </nav>
</template>

<style scoped lang="scss">
  .bonus-round {
    padding: 0.5rem;
    border-block: 1px solid var(--color-border-light-2);
  }

  .bonus-round-header,
  .bonus-round-participants li,
  .bonus-setup-participant,
  .bonus-pending {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }

  .bonus-round-header strong,
  .bonus-round-participants li strong {
    flex: 1;
  }

  .bonus-round-participants li.active {
    outline: 1px solid var(--color-border-highlight);
  }

  .bonus-round-participants small {
    opacity: 0.8;
  }
</style>
