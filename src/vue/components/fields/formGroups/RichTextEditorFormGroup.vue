<template>
  <FormGroup
    :label="props.label"
    :hint="props.hint"
    :field-path="props.fieldPath"
    :default-visibility="props.defaultVisibility"
    :default-editability="props.defaultEditability"
    :read-only="props.readOnly"
    :force-edit="props.forceEdit"
    :hideFieldControls="props.hideFieldControls"
    :class="{ editing: isEditing }"
    class="rich-text-form-group"
  >
    <!-- Edit button in controls slot -->
    <template #controls="{ editable }">
      <button
        v-if="editable && isEditButtonVisible"
        type="button"
        class="field-control-btn edit-button"
        :aria-label="editAriaLabel"
        @click="startEditing"
      >
        <i class="fas fa-feather" />
      </button>
      <slot name="controls" :editable="editable" />
    </template>

    <!-- Editable: prose-mirror when editing, enriched HTML otherwise -->
    <div v-if="isEditing" class="editor-container">
      <prose-mirror
        :name="fieldPath"
        :value="editorValue"
        :document-uuid="documentUuid"
        class="sized"
        @save="onSave"
      />
    </div>
    <div v-else class="editor-content-container">
      <div v-if="!!enrichedHtml" class="editor-content" v-html="enrichedHtml" />
      <div v-else class="editor-content placeholder">
        {{ placeholder ? localize(placeholder) : '' }}
      </div>
    </div>

    <!-- Readonly: just enriched HTML (no editing possible) -->
    <template #readonly>
      <div v-if="!!enrichedHtml" class="editor-content" v-html="enrichedHtml" />
      <div v-else class="editor-content placeholder">
        {{ placeholder ? localize(placeholder) : '' }}
      </div>
    </template>
  </FormGroup>
</template>

<script setup lang="ts">
  import type { DocumentSheetStore, RenderModeStore } from '@documents/document/index.mjs';
  import { DocumentSheetStoreSymbol, RenderModeStoreSymbol } from '@documents/document/index.mjs';
  import { computed, inject, onMounted, ref, watch } from 'vue';

  import FormGroup from './FormGroup.vue';
  import { createSafeFieldUpdater } from './safeFieldUpdater.mjs';
  import type { RichTextEditorFormGroupProps } from './types.mts';
  const props = defineProps<RichTextEditorFormGroupProps>();

  const { isEditMode, isGM } = inject(RenderModeStoreSymbol) as RenderModeStore;
  const {
    documentGetters: {
      documentUuid,
      getViewAwareFieldValue,
      getIsFieldEditable,
      hasMaskForField,
    },
    documentActions: { getViewAwareFieldUpdater },
    _storeUtils: {
      getSourceProperty,
      getSchemaField,
      createLocalizedComputed: localize,
      enrichHTML,
    },
  } = inject(DocumentSheetStoreSymbol) as DocumentSheetStore;

  // Source value for editing (pre-active-effect data)
  const sourceRawValue = computed(() => getSourceProperty<string>(props.fieldPath).value);

  // Effective value considering view mode (shows override when viewing as unidentified)
  // Ensure it's always a string to avoid Vue patching errors with null
  const effectiveValue = computed(() =>
    getViewAwareFieldValue<string>(props.fieldPath) ?? ''
  );

  const editorValue = computed(() => {
    if (!isEditMode.value) return effectiveValue.value;
    if (!isGM.value && hasMaskForField(props.fieldPath).value) return effectiveValue.value;
    return sourceRawValue.value ?? '';
  });

  const safeFieldUpdater = createSafeFieldUpdater(
    (value: string) => getViewAwareFieldUpdater(props.fieldPath)(value),
    'RichTextEditorFormGroup#onSave'
  );
  const isDisabled = computed(() => (
    props.disabled || props.readOnly
    || !getIsFieldEditable(props.fieldPath, props.defaultEditability, !!props.forceEdit).value
  ));

  // Editing state
  const isEditing = ref(false);

  function startEditing() {
    isEditing.value = true;
  }

  const isEditButtonVisible = computed(() => !isEditing.value && isEditMode.value);
  const editAriaLabel = computed(() => {
    const localizedLabel = props.label
      ? game.i18n.localize(props.label)
      : (getSchemaField(props.fieldPath)?.options?.label as string | undefined)
        ?? game.i18n.localize('srd35e.UI.Content');
    return game.i18n.format('srd35e.UI.EditField', { field: localizedLabel });
  });

  async function onSave(event: Event) {
    if (isDisabled.value) {
      console.warn(`Cannot edit disabled field: ${props.fieldPath}`);
      return;
    }
    const target = event.target as HTMLElement & { value?: string };
    if (target.value !== undefined) {
      if (await safeFieldUpdater(target.value)) isEditing.value = false;
    }
  }

  // Enriched HTML for display mode
  const enrichedHtml = ref('');

  async function enrichContent() {
    const value = effectiveValue.value;
    if (!value) {
      enrichedHtml.value = '';
      return;
    }
    enrichedHtml.value = await enrichHTML(value);
  }

  onMounted(enrichContent);
  watch(effectiveValue, enrichContent);
</script>

<style scoped lang="scss">
  .rich-text-form-group {
    &.form-group {
      display: inline;
      border: 1px solid var(--color-border, #7a7971);
      padding: 0.75rem 0.5rem 0.5rem 0.5rem;
      margin-top: 0.75rem;
      position: relative;
    }

    &.editing {
      border-color: var(--color-fieldset-border-highlight, #7a7971);
    }

    &:deep(.form-group-label) {
      position: absolute;
      top: 0;
      left: 1.1rem;
      transform: translateY(-55%);
      background: var(--background); /* Foundry default variable */
    }

    &:deep(label) {
      font-family: var(--font-h4);
      font-size: var(--font-h4-size);
      color: var(--color-text-primary);
      font-weight: bold;
      display: grid;
      grid-auto-flow: column;
      justify-items: start;
      justify-content: start;
      grid-gap: 0.5rem;
    }

    &.stacked {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
  }

  .editor-content-container {
    margin-top: 0.25rem;
  }

  .editor-content {
    min-height: 2rem;
  }

  .editor-content.placeholder {
    font-style: italic;
    color: var(--color-text-light-6, #666);
  }

  .editor-container {
    min-height: 200px;
  }
</style>
