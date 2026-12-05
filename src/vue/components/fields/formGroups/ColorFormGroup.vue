<template>
  <FormGroup
    :label="label"
    :hint="hint"
    :field-path="fieldPath"
    :default-visibility="defaultVisibility"
    :default-editability="defaultEditability"
    :read-only="props.readOnly"
    :force-edit="props.forceEdit"
    class="color-form-group"
  >
    <input
      type="color"
      :value="editValue ?? DEFAULT_COLOR"
      :disabled="isDisabled"
      @change="onChange(($event.target as HTMLInputElement).value as HexColorString | null)"
      class="form-control"
    />
    <template #readonly>
      <div
        class="color-display"
        :style="{ backgroundColor: resolvedValue ?? DEFAULT_COLOR }"
      ></div>
      {{ resolvedValue ?? localize('srd35e.COMMON.NoColor') }}
    </template>
  </FormGroup>
</template>

<script setup lang="ts">
  import type { HexColorString } from '@common/constants.mjs';
  import type Color from '@common/utils/color.mjs';
  import type { DocumentSheetStore, RenderModeStore } from '@documents/document/index.mjs';
  import { DocumentSheetStoreSymbol, RenderModeStoreSymbol } from '@documents/document/index.mjs';
  import { computed, inject } from 'vue';

  import FormGroup from './FormGroup.vue';
  import { createSafeFieldUpdater } from './safeFieldUpdater.mjs';
  import type { ColorFormGroupProps } from './types.mts';

  const props = defineProps<ColorFormGroupProps>();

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
      createLocalizedComputed: localize,
    },
  } = inject(DocumentSheetStoreSymbol) as DocumentSheetStore;

  const resolvedValue = computed<HexColorString | null>(() => {
    const resolved = props.value !== undefined
      ? props.value
      : getViewAwareFieldValue<Color | null>(props.fieldPath) ?? null;

    return resolved instanceof foundry.utils.Color
      ? resolved.toString() as HexColorString
      : resolved as HexColorString | null; 
  });

  const isDisabled = computed(() => {
    if (props.disabled) return true;
    return !getIsFieldEditable(props.fieldPath, props.defaultEditability, !!props.forceEdit).value;
  });

  const safeFieldUpdater = createSafeFieldUpdater(
    (value: HexColorString | null) => (props.onUpdate ?? getViewAwareFieldUpdater(props.fieldPath))(value),
    'ColorFormGroup#onChange'
  );

  const sourceValue = computed(() => getSourceProperty<string | null>(props.fieldPath).value);
  const editValue = computed(() => {
    if (!isEditMode.value || props.value !== undefined) return resolvedValue.value;
    if (!isGM.value && isEditMode.value && hasMaskForField(props.fieldPath).value) return resolvedValue.value;
    return sourceValue.value as string | null;
  });

  const DEFAULT_COLOR = '#ffffff';

  function onChange(val: HexColorString | null) {
    if (isDisabled.value) {
      console.warn(`Cannot edit disabled field: ${props.fieldPath}`);
      return;
    }
    void safeFieldUpdater(val);
  }
</script>

<style scoped lang="scss">
  .color-form-group {
    .form-control {
      justify-self: center;
    }

    .color-display {
      width: 60px;
      height: 30px;
      border: 1px solid var(--color-border);
    }
  }
</style>
