<template>
  <FormGroup
    :label="label"
    :hint="hint"
    :field-path="fieldPath"
    :default-visibility="defaultVisibility"
    :default-editability="defaultEditability"
    :read-only="props.readOnly"
    :force-edit="props.forceEdit"
    :hideFieldControls="props.hideFieldControls"
    :value="resolvedValue"
    class="checkbox-form-group"
  >
    <input
      type="checkbox"
      :checked="editValue"
      :disabled="isDisabled"
      @change="onChange(($event.target as HTMLInputElement).checked)"
      class="checkbox-input"
    />
    <template #readonly>
      <slot name="readonly">
        <input
          type="checkbox"
          :checked="resolvedValue"
          disabled
        />
      </slot>
    </template>
  </FormGroup>
</template>

<script setup lang="ts">
  import type { DocumentSheetStore, RenderModeStore } from '@documents/document/index.mjs';
  import { DocumentSheetStoreSymbol, RenderModeStoreSymbol } from '@documents/document/index.mjs';
  import { computed, inject } from 'vue';

  import FormGroup from './FormGroup.vue';
  import { createSafeFieldUpdater } from './safeFieldUpdater.mjs';
  import type { CheckBoxFormGroupProps } from './types.mts';

  const props = defineProps<CheckBoxFormGroupProps>();

  const { isEditMode, isGM } = inject(RenderModeStoreSymbol) as RenderModeStore;
  const {
    documentGetters: {
      getIsFieldEditable,
      hasMaskForField,
      getViewAwareFieldValue,
    },
    documentActions: {
      getViewAwareFieldUpdater,
    },
    _storeUtils: {
      getSourceProperty,
    },
  } = inject(DocumentSheetStoreSymbol) as DocumentSheetStore;

  const resolvedValue = computed<boolean>(() => (
    props.value !== undefined
      ? (props.value ?? false)
      : (getViewAwareFieldValue<boolean>(props.fieldPath) ?? false)
  ));

  const isDisabled = computed(() => {
    if (props.disabled) return true;
    return !getIsFieldEditable(props.fieldPath, props.defaultEditability, !!props.forceEdit).value;
  });

  const safeFieldUpdater = createSafeFieldUpdater(
    (value: boolean) => (props.onUpdate ?? getViewAwareFieldUpdater(props.fieldPath))(value),
    'CheckBoxFormGroup#onChange'
  );

  const sourceValue = computed(() => getSourceProperty<boolean>(props.fieldPath).value);
  const editValue = computed(() => {
    if (!isEditMode.value || props.value !== undefined) return resolvedValue.value;
    if (!isGM.value && isEditMode.value && hasMaskForField(props.fieldPath).value) return resolvedValue.value;
    return sourceValue.value as boolean;
  });

  function onChange(val: boolean) {
    if (isDisabled.value) {
      console.warn(`Cannot edit disabled field: ${props.fieldPath}`);
      return;
    }
    void safeFieldUpdater(val);
  }
</script>

<style scoped>
.checkbox-form-group {
  .checkbox-input {
    justify-self: center;
  }
}
</style>
