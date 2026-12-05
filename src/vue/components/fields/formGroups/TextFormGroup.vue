<template>
  <FormGroup
    :label="props.label"
    :hint="props.hint"
    :field-path="props.fieldPath"
    :default-visibility="props.defaultVisibility"
    :default-editability="props.defaultEditability"
    :value="resolvedValue"
    :read-only="props.readOnly"
    :force-edit="props.forceEdit"
    :hideFieldControls="props.hideFieldControls"
  >
    <template v-if="slots.controls" #controls="{ editable }">
      <slot name="controls" :editable="editable" />
    </template>
    <template v-if="slots.editOnlyControls" #edit-only-controls="{ editable }">
      <slot name="edit-only-controls" :editable="editable" />
    </template>
    <template #readonly>
      <slot name="readonly">
        <span>{{ readonlyLabel }}</span>
      </slot>
    </template>
    <input
      type="text"
      :value="editValue"
      :disabled="isDisabled"
      :minlength="props.minLength"
      :maxlength="props.maxLength"
      @change="onChange(($event.target as HTMLInputElement).value)"
    />
  </FormGroup>
</template>

<script setup lang="ts">
  import type { DocumentSheetStore, RenderModeStore } from '@documents/document/index.mjs';
  import { DocumentSheetStoreSymbol, RenderModeStoreSymbol } from '@documents/document/index.mjs';
  import { computed, inject, useSlots } from 'vue';

  import FormGroup from './FormGroup.vue';
  import { createSafeFieldUpdater } from './safeFieldUpdater.mjs';
  import type { TextFormGroupProps } from './types.mts';

  const slots = useSlots();
  const props = defineProps<TextFormGroupProps>();

  const { isEditMode, isGM } = inject(RenderModeStoreSymbol) as RenderModeStore;
  const {
    documentGetters: { getIsFieldEditable, hasMaskForField, getViewAwareFieldValue },
    documentActions: { getViewAwareFieldUpdater },
    _storeUtils: { getSourceProperty },
  } = inject(DocumentSheetStoreSymbol) as DocumentSheetStore;

  const resolvedValue = computed<string>(() => (
    props.value !== undefined
      ? (props.value ?? '')
      : (getViewAwareFieldValue<string>(props.fieldPath) ?? '')
  ));
  
  const isDisabled = computed(() => {
    if (props.disabled) return true;
    return !getIsFieldEditable(props.fieldPath, props.defaultEditability, !!props.forceEdit).value;
  });

  const sourceValue = computed(() => getSourceProperty<string>(props.fieldPath).value);
  const safeFieldUpdater = createSafeFieldUpdater(
    (value: string) => (props.onUpdate ?? getViewAwareFieldUpdater(props.fieldPath))(value),
    'TextFormGroup#onChange'
  );
  const editValue = computed(() => {
    if (!isEditMode.value || props.value !== undefined) return resolvedValue.value;
    if (!isGM.value && isEditMode.value && hasMaskForField(props.fieldPath).value) return resolvedValue.value;
    return sourceValue.value as string;
  });

  function onChange(val: string) {
    if (isDisabled.value) {
      console.warn(`Cannot edit disabled field: ${props.fieldPath}`);
      return;
    }
    void safeFieldUpdater(val);
  }

  const readonlyLabel = computed(() => {
    return resolvedValue.value || '-';
  });
</script>
