<template>
  <div  @click.stop.prevent v-if="!!link">
    <SelectFormGroup
      :label="'srd35e.WEAPON.ACTIONS.Fields.trigger.label'"
      :value="link?.trigger ?? ACTION_TRIGGER.ALWAYS"
      :options="ActionTriggerSelectOptions"
      :fieldPath="getFieldPath('trigger')"
      :onUpdate="(v) => updateTrigger(v ?? ACTION_TRIGGER.ALWAYS)"
      :read-only="!isChainEditable"
    />
  </div>
</template>
<script setup lang="ts">
  import type { DocumentSheetStore } from '@documents/document/index.mjs';
  import { DocumentSheetStoreSymbol } from '@documents/document/index.mjs';
  import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
  import type { ActionEditorStore } from '@items/baseItem/actions/ActionEditorStore.mts';
  import { ACTION_TRIGGER, ActionTriggerSelectOptions } from '@items/baseItem/actions/constants.mjs';
  import { SelectFormGroup } from '@vc/fields/index.mjs';
  import { computed, inject } from 'vue';

  const {
    getters: { link, chainOwnerFieldPath },
    actions: { updateTrigger, getFieldPath },
  } = inject(ActionEditorStoreSymbol) as ActionEditorStore;

  const {
    documentGetters: { getIsFieldEditable },
  } = inject(DocumentSheetStoreSymbol) as DocumentSheetStore;

  // Links belong to the parent's chain, not the referenced action.
  const isChainEditable = computed(() => !!chainOwnerFieldPath.value
    && getIsFieldEditable(chainOwnerFieldPath.value).value);
  
</script>
