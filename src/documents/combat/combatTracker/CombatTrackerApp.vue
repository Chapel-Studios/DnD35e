<script setup lang="ts">
  import type { CombatTrackerContext } from '@documents/combat/combatTrackerTypes.mjs';

  import CombatTrackerRow from './CombatTrackerRow.vue';

  interface Props {
    context: CombatTrackerContext;
  }

  defineProps<Props>();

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
        <template v-if="context.isGM && !context.bonusRound">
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
        <Transition :name="context.bonusRound ? 'to-bonus' : 'to-normal'">
          <span :key="context.bonusRound ? 'bonus' : 'normal'">
            <template v-if="context.bonusRound">
              {{ localize('srd35e.COMBAT.BONUS_ROUND.TrackerRound', { round: context.bonusRound.round, total: context.bonusRound.total }) }}
            </template>
            <template v-else-if="context.combats.length">
              {{ context.combatRound ? localize('COMBAT.Round', { round: context.combatRound }) : localize('COMBAT.NotStarted') }}
            </template>
            <template v-else>{{ localize('COMBAT.None') }}</template>
          </span>
        </Transition>
      </strong>

      <div class="control-buttons right flexrow">
        <button
          v-if="context.bonusRound && context.isGM"
          type="button"
          class="inline-control"
          data-action="skipBonusTurn"
          :data-bonus-id="context.bonusRound.id"
          :data-bonus-revision="context.bonusRound.revision"
          :disabled="context.bonusRound.awaitingEnd"
        >
          {{ localize('srd35e.COMBAT.BONUS_ROUND.Skip') }}
        </button>
        <div v-else class="spacer" />
        <button
          v-if="context.isGM"
          type="button"
          class="inline-control combat-control icon fa-solid fa-bullseye"
          data-action="recoverAmmo"
          :disabled="context.recoveringAmmo || !context.hasRecoverableAmmo"
          data-tooltip
          :aria-label="localize('srd35e.COMBAT.AMMO_RECOVERY.Recover')"
        />
        <button
          type="button"
          class="encounter-context-menu inline-control combat-control icon fa-solid fa-ellipsis-vertical"
          :disabled="!(context.isGM && context.hasCombat)"
        />
      </div>
    </div>
  </header>

  <p v-if="context.bonusRound?.resumesParent" class="bonus-round" data-bonus-resumes-parent>
    {{ localize('srd35e.COMBAT.BONUS_ROUND.ResumesParent') }}
  </p>

  <section v-if="context.isGM && context.combatRound" class="bonus-round">
    <button type="button" class="inline-control" data-action="createBonusRound">
      {{ localize('srd35e.COMBAT.BONUS_ROUND.Create') }}
    </button>
    <div v-for="pending in context.pendingBonusRounds" :key="pending.id" class="bonus-pending">
      <span>{{ localize('srd35e.COMBAT.BONUS_ROUND.PendingSummary', { count: pending.total }) }}: {{ pending.participants.join(', ') }}</span>
      <button type="button" data-action="editBonusRound" :data-bonus-id="pending.id">
        {{ localize('srd35e.COMBAT.BONUS_ROUND.Edit') }}
      </button>
      <button type="button" data-action="startBonusRound" :data-bonus-id="pending.id" :disabled="!!context.bonusRound">
        {{ localize('srd35e.COMBAT.BONUS_ROUND.Start') }}
      </button>
      <button type="button" data-action="discardBonusRound" :data-bonus-id="pending.id">
        {{ localize('srd35e.COMBAT.BONUS_ROUND.Discard') }}
      </button>
    </div>
  </section>

  <section v-if="context.bonusRound && (context.bonusRound.awaitingEnd || (context.isGM && context.pendingBonusOperations.length))" class="bonus-round">
    <p v-if="context.bonusRound.awaitingEnd">{{ localize('srd35e.COMBAT.BONUS_ROUND.AwaitingEnd') }}</p>
    <div v-if="context.isGM && context.pendingBonusOperations.length">
      <p>{{ localize('srd35e.COMBAT.BONUS_ROUND.PendingActions') }}</p>
      <div v-for="operation in context.pendingBonusOperations" :key="`${operation.flag}-${operation.id}`">
        <small>{{ operation.flag }} / {{ operation.id }} / {{ operation.status }}</small>
        <button type="button" data-action="reconcileBonusOperation" :data-receipt-flag="operation.flag" :data-receipt-id="operation.id">
          {{ localize('srd35e.COMBAT.BONUS_ROUND.Reconcile') }}
        </button>
      </div>
    </div>
  </section>

  <div class="tracker-stage">
    <Transition :name="context.bonusRound ? 'to-bonus' : 'to-normal'">
      <ol :key="context.bonusRound ? 'bonus' : 'normal'" class="combat-tracker plain">
        <CombatTrackerRow
          v-for="turn in context.bonusRound ? context.bonusTurns : context.turns"
          :key="turn.id"
          :turn="turn"
          :is-g-m="context.isGM"
          :has-decimals="context.hasDecimals"
          :initiative-icon="context.initiativeIcon"
        />
      </ol>
    </Transition>
  </div>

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
          <button
            v-if="context.bonusRound"
            type="button"
            class="combat-control combat-control-lg"
            data-action="endBonusRound"
            :data-bonus-id="context.bonusRound.id"
            :data-bonus-revision="context.bonusRound.revision"
          >
            <i class="fa-solid fa-xmark" inert />
            <span>{{ localize('srd35e.COMBAT.BONUS_ROUND.End') }}</span>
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

  .bonus-pending {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }

  .tracker-stage {
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .tracker-stage > .combat-tracker {
    grid-area: 1 / 1;
    min-height: 0;
  }

  .encounter-title {
    display: grid;
    overflow: hidden;
  }
  .encounter-title > span { grid-area: 1 / 1; }

  .to-bonus-enter-active, .to-bonus-leave-active,
  .to-normal-enter-active, .to-normal-leave-active {
    transition: transform 250ms ease;
  }
  .to-bonus-leave-active, .to-normal-leave-active { pointer-events: none; }
  .to-bonus-enter-from, .to-normal-leave-to { transform: translateX(-100%); }
  .to-bonus-leave-to, .to-normal-enter-from { transform: translateX(100%); }

  @media (prefers-reduced-motion: reduce) {
    .to-bonus-enter-active, .to-bonus-leave-active,
    .to-normal-enter-active, .to-normal-leave-active { transition: none; }
  }
</style>
