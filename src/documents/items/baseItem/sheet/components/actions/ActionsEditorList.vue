<template>
  <div>
    <div class="actions-list-header">
      <label>{{ localize('srd35e.WEAPON.ACTIONS.TabLabel') }}</label>
      <div class="actions-list-controls">
        <div v-if="isActionListEditable" ref="addActionControls" class="add-action-controls">
          <button type="button" class="field-control-btn add-action-btn" @click="toggleAddPicker()">
            <i class="fa-solid fa-plus" /> {{ localize('srd35e.WEAPON.ACTIONS.AddAction') }}
          </button>
          <div
            v-if="showAddPicker"
            class="add-action-picker"
            role="group"
            :aria-label="localize('srd35e.WEAPON.ACTIONS.AddActionType')"
          >
            <button
              v-for="opt in WeaponActionTypeSelectOptions"
              :key="opt.value"
              type="button"
              class="field-control-btn"
              @click="addActionOfType(opt.value)"
            >
              {{ localize(opt.label) }}
            </button>
          </div>
        </div>
        <FieldControls field-path="system.actions" />
      </div>
    </div>
    <p v-if="!topLevelActions.length" class="actions-empty">{{ localize('srd35e.WEAPON.ACTIONS.Empty') }}</p>
    <ul v-else class="action-accordion-list">
      <ActionAccordionRow
        v-for="action in topLevelActions"
        :key="action._id"
        :actionId="action._id"
        :actionType="action.type"
      />
    </ul>
  </div>
</template>

<script setup lang="ts">
  import { DocumentSheetStoreSymbol } from '@documents/document/index.mjs';
  import { WeaponActionTypeSelectOptions } from '@items/baseItem/actions/constants.mjs';
  import type { WeaponStore } from '@items/physical/weapon/index.mjs';
  import FieldControls from '@vc/fields/formGroups/FieldControls.vue';
  import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue';

  import ActionAccordionRow from './ActionAccordionRow.vue';

  const localize = (key: string) => game.i18n.localize(key);
  
  const {
    documentGetters: { topLevelActions, getIsFieldEditable },
    documentActions: { addAction },
  } = inject(DocumentSheetStoreSymbol) as WeaponStore;
  const isActionListEditable = computed(() => getIsFieldEditable('system.actions').value);
  const showAddPicker = ref(false);
  const addActionControls = ref<HTMLDivElement | null>(null);

  const closePickerOnOutsideClick = (event: MouseEvent) => {
    if (showAddPicker.value && addActionControls.value && !event.composedPath().includes(addActionControls.value)) {
      showAddPicker.value = false;
    }
  };

  onMounted(() => document.addEventListener('click', closePickerOnOutsideClick, true));
  onBeforeUnmount(() => document.removeEventListener('click', closePickerOnOutsideClick, true));

  const toggleAddPicker = () => {
    showAddPicker.value = !showAddPicker.value;
  };

  const addActionOfType = async (actionType: (typeof WeaponActionTypeSelectOptions)[number]['value']) => {
    if (await addAction(actionType)) showAddPicker.value = false;
  };
</script>

<style scoped lang="scss">
  .actions-empty {
    font-style: italic;
    color: var(--color-text-muted, #888);
  }

  .actions-list-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 4px;
  }

  .actions-list-controls {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .add-action-controls {
    position: relative;

    .add-action-picker {
      display: flex;
      flex-direction: column;
      gap: 2px;
      position: absolute;
      right: 0;
      z-index: 1;
      background: var(--background-color, #302831);
      border: 1px solid var(--color-border-light-tertiary, #ccc);
      border-radius: 3px;
      padding: 4px;

      .field-control-btn {
        width: max-content;
      }
    }
  }

  .action-accordion-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }
</style>
