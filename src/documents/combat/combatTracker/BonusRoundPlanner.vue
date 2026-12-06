<script setup lang="ts">
  import { FULL_ROUND_ACTION, MOVE_ACTION, STANDARD_ACTION } from '@constants/actionEconomy.mjs';
  import { BONUS_ROUND_GRANTS, type BonusRoundGrant } from '@documents/combat/bonusRounds.mjs';
  import type { BonusRoundPlan, BonusRoundPlanRow } from '@documents/combat/combatTrackerTypes.mjs';
  import { RenderModeStoreSymbol, useRenderModeStore } from '@documents/document/index.mjs';
  import { EDIT } from '@helpers/formulae/types.mjs';
  import ToggleSwitch from '@vc/fields/ToggleSwitch.vue';
  import { provide, reactive, ref } from 'vue';

  const props = defineProps<{
    initialPlan: BonusRoundPlan;
    editing: boolean;
    onSave: (plan: BonusRoundPlan, start: boolean) => Promise<void>;
    onCancel: () => void;
  }>();

  provide(RenderModeStoreSymbol, useRenderModeStore(true, false, EDIT, true));
  const plan = reactive<BonusRoundPlan>({
    roundCount: props.initialPlan.roundCount,
    participants: props.initialPlan.participants.map(row => ({ ...row, grants: [...row.grants] })),
  });
  const saving = ref(false);
  const error = ref('');

  function localize(key: string, data?: Record<string, string>): string {
    return data ? game.i18n.format(key, data) : game.i18n.localize(key);
  }

  function setGrant(row: BonusRoundPlanRow, grant: BonusRoundGrant, checked: boolean): void {
    row.grants = row.grants.filter(existing => existing !== grant);
    if (!checked) return;
    if (grant === FULL_ROUND_ACTION) {
      row.grants = row.grants.filter(existing => existing !== STANDARD_ACTION && existing !== MOVE_ACTION);
    } else if (grant === STANDARD_ACTION || grant === MOVE_ACTION) {
      row.grants = row.grants.filter(existing => existing !== FULL_ROUND_ACTION);
    }
    row.grants.push(grant);
  }

  function move(index: number, direction: -1 | 1): void {
    const target = index + direction;
    if (target < 0 || target >= plan.participants.length) return;
    const [row] = plan.participants.splice(index, 1);
    plan.participants.splice(target, 0, row);
  }

  async function save(start: boolean): Promise<void> {
    const selected = plan.participants.filter(row => row.active);
    if (!selected.length) {
      error.value = localize('srd35e.COMBAT.BONUS_ROUND.NoParticipants');
      return;
    }
    if (selected.some(row => !row.grants.length)) {
      error.value = localize('srd35e.COMBAT.BONUS_ROUND.NoGrants');
      return;
    }
    if (selected.some(row => row.unavailable)) {
      error.value = localize('srd35e.COMBAT.BONUS_ROUND.RemoveUnavailable');
      return;
    }
    error.value = '';
    saving.value = true;
    try {
      await props.onSave(plan, start);
    } finally {
      saving.value = false;
    }
  }

  function submit(event: SubmitEvent): void {
    void save(event.submitter instanceof HTMLButtonElement && event.submitter.value === 'start');
  }
</script>

<template>
  <form class="bonus-planner" @submit.prevent="submit">
    <p class="notes">{{ localize('srd35e.COMBAT.BONUS_ROUND.GrantHint') }}</p>
    <label class="round-count">
      {{ localize('srd35e.COMBAT.BONUS_ROUND.RoundCount') }}
      <input v-model.number="plan.roundCount" type="number" name="roundCount" min="1" max="100" step="1" required>
    </label>
    <div class="table-container">
      <table>
        <thead>
          <tr>
            <th scope="col">{{ localize('srd35e.COMBAT.BONUS_ROUND.Participant') }}</th>
            <th scope="col">{{ localize('srd35e.COMBAT.BONUS_ROUND.Active') }}</th>
            <th v-for="grant in BONUS_ROUND_GRANTS" :key="grant" scope="col">
              {{ localize(`srd35e.COMBAT.BONUS_ROUND.Grant.${grant}`) }}
            </th>
            <th scope="col">{{ localize('srd35e.COMBAT.BONUS_ROUND.Order') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, index) in plan.participants" :key="row.combatantId" :data-participant-id="row.combatantId">
            <th scope="row">
              {{ row.name }}
              <small v-if="row.unavailable">({{ localize('srd35e.COMBAT.BONUS_ROUND.UnavailableCombatant') }})</small>
            </th>
            <td>
              <ToggleSwitch :checked="row.active" :disabled="saving" @update="row.active = $event">
                <template #true><span class="screen-reader-only">{{ localize('srd35e.COMBAT.BONUS_ROUND.ToggleParticipant', { name: row.name }) }}</span></template>
              </ToggleSwitch>
            </td>
            <td v-for="grant in BONUS_ROUND_GRANTS" :key="grant">
              <input
                type="checkbox"
                :checked="row.grants.includes(grant)"
                :disabled="saving || !row.active"
                :aria-label="localize('srd35e.COMBAT.BONUS_ROUND.GrantParticipant', { name: row.name, grant: localize(`srd35e.COMBAT.BONUS_ROUND.Grant.${grant}`) })"
                @change="setGrant(row, grant, ($event.target as HTMLInputElement).checked)"
              >
            </td>
            <td class="order-controls">
              <button type="button" :disabled="saving || index === 0" :aria-label="localize('srd35e.COMBAT.BONUS_ROUND.MoveUp', { name: row.name })" @click="move(index, -1)">
                <i class="fa-solid fa-arrow-up" inert />
              </button>
              <button type="button" :disabled="saving || index === plan.participants.length - 1" :aria-label="localize('srd35e.COMBAT.BONUS_ROUND.MoveDown', { name: row.name })" @click="move(index, 1)">
                <i class="fa-solid fa-arrow-down" inert />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <footer>
      <button type="submit" :disabled="saving">{{ localize(editing ? 'srd35e.COMBAT.BONUS_ROUND.Save' : 'srd35e.COMBAT.BONUS_ROUND.CreatePending') }}</button>
      <button type="submit" value="start" :disabled="saving">{{ localize(editing ? 'srd35e.COMBAT.BONUS_ROUND.SaveAndStart' : 'srd35e.COMBAT.BONUS_ROUND.CreateAndStart') }}</button>
      <button type="button" :disabled="saving" @click="onCancel">{{ localize('Cancel') }}</button>
    </footer>
  </form>
</template>

<style scoped lang="scss">
  .bonus-planner { display: grid; gap: 0.75rem; }
  .round-count { display: flex; gap: 0.5rem; align-items: center; }
  .round-count input { width: 5rem; }
  .table-container { overflow-x: auto; }
  table { width: 100%; }
  td { text-align: center; }
  .order-controls { white-space: nowrap; }
  .order-controls button { width: auto; }
  footer { display: flex; gap: 0.5rem; }
  .screen-reader-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
