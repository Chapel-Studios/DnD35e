<template>
  <FormGroup
    v-bind="attrs"
    :label="props.label"
    :hint="displayHint"
    :tooltip="props.tooltip"
    :field-path="props.fieldPath"
    :default-visibility="props.defaultVisibility"
    :default-editability="props.defaultEditability"
    :read-only="props.readOnly || !writePathEditable"
    :hide-field-controls="props.hideFieldControls"
    :hide-label="props.hideLabel"
  >
    <template #readonly>
      <slot v-if="slots.readonly" name="readonly" />
      <div v-else class="formula-display">
        <span v-if="!readonlyDisplayHtml" class="formula-result">—</span>
        <span v-else class="formula-result" v-html="readonlyDisplayHtml" />
      </div>
    </template>
    <div class="formula-form-group">
      <FamiliarOverlayInput
        ref="overlayRef"
        :model-value="localValue"
        :disabled="!isEditable"
        :placeholder="resolvedPlaceholder"
        input-class="formula-input"
        highlight-class="highlight-layer"
        input-wrapper-class="formula-input-wrapper"
        edit-container-class="formula-edit-container"
        :input-state-classes="{ 'has-error': formulaErrors.length > 0 }"
        :highlighted-html="highlightedHTML"
        :show-familiar="showFamiliar"
        :familiar-options="familiarOptions"
        :familiar-index="familiarIndex"
        :familiar-position="familiarPosition"
        @input="onInput"
        @blur="onBlur"
        @keydown="onKeyDown"
        @focus="onFocus"
        @scroll="syncScroll"
        @select="onFamiliarSelect"
      >
        <!--
          Rendered as an overlay button INSIDE the text field itself (not
          FormGroup's #controls slot) so it stays visible regardless of
          `hideFieldControls`/`hideLabel`/hint visibility — those compact
          inline usages (e.g. the AE Changes table row) still need the
          advanced editor affordance. Same rationale for `overrideFieldPath`'s
          `HasActiveEffectsNotification` sparkle — consumers that hide
          FormGroup's own `FieldControls` (which normally carries the
          sparkle) still need the effect-attribution tooltip to be reachable.
        -->
        <template v-if="(!props.hideAdvancedEditor && isEditable) || props.overrideFieldPath" #decoration>
          <HasActiveEffectsNotification v-if="props.overrideFieldPath" :field-path="props.overrideFieldPath" />
          <button
            v-if="!props.hideAdvancedEditor && isEditable"
            type="button"
            class="field-control-btn"
            :aria-label="advancedEditorLabel"
            :title="advancedEditorLabel"
            @click="isModalOpen = true"
          >
            <i class="fas fa-expand-arrows-alt" />
          </button>
        </template>
      </FamiliarOverlayInput>
    </div>
  </FormGroup>

  <FormulaMultilineModal
    v-if="!props.hideAdvancedEditor"
    :open="isModalOpen && isEditable"
    :formula="displayFormula"
    :contexts="contexts"
    :expected-type="resolvedExpectedType"
    :label="props.label"
    :placeholder="resolvedPlaceholder"
    :on-commit="commitFormula"
    @close="isModalOpen = false"
  />
</template>


<script setup lang="ts">
  import type { DocumentSheetStore } from '@documents/document/sheet/DocumentSheetStore.mjs';
  import { DocumentSheetStoreSymbol } from '@documents/document/sheet/DocumentSheetStore.mjs';
  import type { RenderModeStore } from '@documents/document/sheet/stores/RenderModeStore.mjs';
  import { RenderModeStoreSymbol } from '@documents/document/sheet/stores/RenderModeStore.mjs';
  import FamiliarOverlayInput from '@vc/fields/formGroups/FamiliarOverlayInput.vue';
  import FormGroup from '@vc/fields/formGroups/FormGroup.vue';
  import HasActiveEffectsNotification from '@vc/fields/formGroups/HasActiveEffectsNotification.vue';
  import { createSafeFieldUpdater } from '@vc/fields/formGroups/safeFieldUpdater.mjs';
  import type { PropType } from 'vue';
  import { computed, inject, ref, useAttrs, useSlots, watch } from 'vue';

  import type { FormulaData } from './FormulaData.mjs';
  import { FormulaField } from './FormulaField.mjs';
  import FormulaMultilineModal from './FormulaMultilineModal.vue';
  import { FormulaResolver } from './FormulaResolver.mjs';
  import type { FamiliarSchema, FormulaExpectedType } from './types.mts';
  import { useFormulaEditor } from './useFormulaEditor.mjs';
  import { renderFormulaDisplayHTML } from './utils.mjs';

  // Template renders two root nodes (`FormGroup` + `FormulaMultilineModal`), which makes
  // Vue treat this component as a fragment root and disables automatic `$attrs` (class,
  // style, etc.) fallthrough onto `FormGroup`. Forward them explicitly instead.
  defineOptions({ inheritAttrs: false });
  const attrs = useAttrs();

  const slots = useSlots();

  // Use runtime props definition for better compatibility
  const props = defineProps({
    label: { type: String, default: undefined },
    hint: { type: String, default: undefined },
    /** Localization key shown on the label's hover tooltip. Independent of `hint` — both can be set at once. */
    tooltip: { type: String, default: undefined },
    isDmOnly: { type: Boolean, default: false },
    /** Formula string (legacy). When formulaData is provided, this is ignored. */
    value: { type: String, default: '' },
    /**
     * True authored (pre-AE, `_source`) formula text. When provided, edit mode shows and
     * edits this instead of `value`/`formulaData.formula` (which may be the AE-merged
     * prepared value) — mirrors the sourceValue/editValue pattern used by other FormGroups.
     * Play/true mode and the readonly slot always show the effective value regardless.
     */
    sourceValue: { type: String, default: undefined },
    onUpdate: { type: Function as PropType<(value: string) => void>, default: undefined },
    disabled: { type: Boolean, default: false },
    readOnly: { type: Boolean, default: false },
    /** Explicit familiar contexts. When omitted, auto-derived from the store's document. */
    contexts: { type: Object as PropType<FamiliarSchema>, default: undefined },
    fieldPath: { type: String, required: true },
    defaultVisibility: { type: String as PropType<'everyone' | 'ownerPlus' | 'gmOnly'>, default: undefined },
    defaultEditability: { type: String as PropType<'normal' | 'gmOnly'>, default: undefined },
    hideFieldControls: { type: Boolean, default: false },
    hideLabel: { type: Boolean, default: false },
    /**
     * Index-based field path (e.g. `system.actions.0.attackFormula.formula`) used to look
     * up `effectOverrides` AE-attribution history for the sparkle tooltip — distinct from
     * `fieldPath` (which may be `_id`-based and is only used for reads/writes/permissions).
     * When provided, renders `HasActiveEffectsNotification` in the decoration slot so it
     * stays visible even when `hideFieldControls` suppresses `FormGroup`'s own copy.
     */
    overrideFieldPath: { type: String, default: undefined },
    /** FormulaData instance for formula/unidentified formula access. */
    formulaData: { type: Object as PropType<FormulaData | null>, default: undefined },
    /** Whether to focus the input on mount. Used by the name field to focus on edit. */
    focusOnMount: { type: Boolean, default: false },
    /**
     * Explicit expectedType override. Takes priority over formulaData/schema inference —
     * needed for fields whose schema type isn't a FormulaField (e.g. a plain StringField
     * that is always semantically boolean, such as an AE change's `condition`).
     */
    expectedType: { type: String as PropType<FormulaExpectedType>, default: undefined },
    /**
     * Suppress the auto-generated "Available Contexts: [...]" hint text.
     * Used when a consumer renders that hint itself once, shared across
     * several sibling fields (e.g. the AE Changes table's row-context line).
     * Validation errors still surface via `update:error` regardless.
     */
    hideContextHint: { type: Boolean, default: false },
    /**
     * Suppress the advanced (multiline) formula editor modal button (poc §7.10).
     * Used by consumers that don't want the expand-to-modal affordance, e.g.
     * very compact inline fields.
     */
    hideAdvancedEditor: { type: Boolean, default: false },
    /** Input placeholder text. Defaults to a generic formula hint. */
    placeholder: { type: String, default: undefined },
  });

  const emit = defineEmits<{
    /** Current validation/type-mismatch error message for this field, or null when valid. */
    'update:error': [error: string | null];
  }>();

  const { isEditMode, isGM } = inject(RenderModeStoreSymbol) as RenderModeStore;
  const sheetStore = inject(DocumentSheetStoreSymbol, null) as DocumentSheetStore | null;

  // Effective formula — from FormulaData, or legacy value prop
  const effectiveFormula = computed(() => {
    if (props.formulaData) {
      return props.formulaData.formula || '';
    }
    return props.value || '';
  });

  // Masked player edits must not expose authored source text.
  const displayFormula = computed(() => {
    if (isEditMode.value && !isGM.value && sheetStore?.documentGetters.hasMaskForField(props.fieldPath).value) {
      const value = sheetStore.documentGetters.getViewAwareFieldValue<unknown>(props.fieldPath);
      if (typeof value === 'string') return value;
      if (value && typeof value === 'object' && 'formula' in value && typeof value.formula === 'string') {
        return value.formula;
      }
      if (value != null) console.warn(`[FormulaFormGroup] Invalid masked formula value for ${props.fieldPath}`, value);
      return '';
    }
    if (
      isEditMode.value
      && props.sourceValue !== undefined
    ) return props.sourceValue;
    return effectiveFormula.value;
  });

  // Resolve the FormulaField schema entry for this field path to read excludedFields
  const formulaField = computed((): FormulaField | undefined => {
    return sheetStore?._storeUtils?.getSchemaField?.(props.fieldPath) as FormulaField | undefined;
  });

  // Expected type — explicit prop override > FormulaData > the schema's FormulaField,
  // used for type-mismatch validation
  const resolvedExpectedType = computed((): FormulaExpectedType | undefined => {
    return props.expectedType ?? props.formulaData?.expectedType ?? formulaField.value?.expectedType;
  });

  // If no explicit updater is provided, infer write path from fieldPath:
  // - FormulaField path (e.g. system.nameFormula) => write to .formula leaf
  // - Leaf formula path (e.g. system.changes.0.value) => write directly
  const inferredUpdatePath = computed((): string => {
    if (props.fieldPath.endsWith('.formula')) return props.fieldPath;
    const schemaField = sheetStore?._storeUtils?.getSchemaField?.(props.fieldPath);
    if (schemaField instanceof FormulaField) {
      return `${props.fieldPath}.formula`;
    }
    return props.fieldPath;
  });

  // Effective contexts — explicit prop > store schema > FormulaData bindings > empty
  // Then filter out excludedFields declared on the FormulaField.
  const contexts = computed((): FamiliarSchema => {
    let schema: FamiliarSchema = {};
    if (props.contexts) {
      const raw = props.contexts;
      if (typeof raw === 'object' && '__v_isRef' in raw) {
        schema = (raw as any).value ?? {};
      } else {
        schema = raw;
      }
    } else if (sheetStore?.documentGetters?.familiarSchema?.value) {
      const storeSchema = sheetStore.documentGetters.familiarSchema.value;
      if (Object.keys(storeSchema).length > 0) schema = storeSchema;
    }

    const excluded = formulaField.value?.excludedFields ?? [];
    return FormulaResolver.filterExcludedFields(schema, excluded);
  });

  // Refs
  const overlayRef = ref<InstanceType<typeof FamiliarOverlayInput>>();

  const getInputElement = (): HTMLInputElement | undefined => overlayRef.value?.getInputElement();
  const getHighlightElement = (): HTMLDivElement | undefined => overlayRef.value?.getHighlightElement();
  const getDropdownMenuElement = (): HTMLElement | undefined => overlayRef.value?.getDropdownMenuElement();

  // Read isEditable from the store, with disabled prop as override
  const fieldEditable = computed(() => (
    sheetStore?.documentGetters.getIsFieldEditable(props.fieldPath, props.defaultEditability)
  ));
  const writePathEditable = computed(() => (
    sheetStore?.documentGetters.getIsFieldEditable(inferredUpdatePath.value, props.defaultEditability).value ?? true
  ));
  const isEditable = computed(() => {
    if (props.disabled || props.readOnly) return false;
    return isEditMode.value && (fieldEditable.value?.value ?? true) && writePathEditable.value;
  });

  const resolvedPlaceholder = computed(() => props.placeholder ?? game.i18n.localize('srd35e.Formula.DefaultPlaceholder'));

  /** Auto-generate hint from context keys, e.g. "Available Contexts: [Self, Owner]" */
  const dynamicHint = computed(() => {
    if (props.hint) return props.hint;
    if (props.hideContextHint) return '';
    const keys = Object.keys(contexts.value);
    if (keys.length === 0) return '';
    const names = Object.entries(contexts.value).map(([k, ctx]) => ctx.display ?? (k.charAt(0).toUpperCase() + k.slice(1)));
    const localizedPrefix = game.i18n.localize('srd35e.Formula.availableContexts');
    return `${localizedPrefix}: [${names.join(', ')}]`;
  });

  const readonlyDisplayHtml = computed(() => {
    if (isEditMode.value && !isGM.value && sheetStore?.documentGetters.hasMaskForField(props.fieldPath).value) {
      return renderFormulaDisplayHTML(displayFormula.value, contexts.value);
    }
    if (!effectiveFormula.value) {
      return props.formulaData?.resolvedValue ?? props.value ?? '';
    }
    return renderFormulaDisplayHTML(effectiveFormula.value, contexts.value);
  });

  const isModalOpen = ref(false);
  const advancedEditorLabel = computed(() => game.i18n.localize('srd35e.Formula.AdvancedEditor'));

  /** Shared commit path for both the inline single-line field and the advanced editor modal. */
  const commitFormula = (canonical: string) => {
    if (!isEditable.value) {
      console.warn(`Cannot edit disabled field: ${props.fieldPath}`);
      return;
    }
    if (typeof props.onUpdate === 'function') {
      void createSafeFieldUpdater(props.onUpdate, 'FormulaFormGroup#commitFormula')(canonical);
      return;
    }

    const maskedParent = !isGM.value
      && formulaField.value
      && sheetStore?.documentGetters.hasMaskForField(props.fieldPath).value;
    const updatePath = maskedParent ? props.fieldPath : inferredUpdatePath.value;
    const updater = sheetStore?.documentActions?.getViewAwareFieldUpdater?.(updatePath);
    if (updater) {
      void createSafeFieldUpdater(updater, 'FormulaFormGroup#commitFormula')(canonical || '');
      return;
    }

    console.warn(`[FormulaFormGroup] No updater available for ${props.fieldPath}. Provide onUpdate or ensure DocumentSheetStore is injected.`);
  };

  const {
    familiarOptions,
    showFamiliar,
    familiarIndex,
    familiarPosition,
    localValue,
    formulaErrors,
    highlightedHTML,
    syncScroll,
    onInput,
    onBlur,
    onKeyDown,
    onFocus,
    onFamiliarSelect,
  } = useFormulaEditor({
    contexts,
    currentValue: displayFormula,
    getInputElement,
    getHighlightElement,
    getDropdownMenuElement,
    onCommit: commitFormula,
    focusOnMount: () => isEditable.value && props.focusOnMount,
    expectedType: resolvedExpectedType,
  });

  // Any error-severity validation issue (type mismatch, unresolvable context/property,
  // unbalanced parens, etc.) — exposed separately so consumers can surface it (e.g.
  // combined into a shared row-context error line) even when the dynamic context hint
  // itself is suppressed via `hideContextHint`. Variable-specific errors (non-empty
  // `context`) come first in `formulaErrors` (see `updateValidation`), so they take
  // priority over the appended type-mismatch error when both are present.
  const currentError = computed((): string | null => {
    const error = formulaErrors.value.find(e => e.severity === 'error');
    return error?.error ?? null;
  });

  const displayHint = computed(() => {
    if (!isEditMode.value) return props.hint ?? '';
    // A current validation error takes priority over the dynamic context hint —
    // surface it to the user instead of silently falling back. Suppressed when the
    // context hint is hidden — the consumer (e.g. the AE Changes table row) is
    // already showing this error via the `update:error` emit in a shared line.
    if (currentError.value && !props.hideContextHint) return currentError.value;
    return dynamicHint.value;
  });

  watch(currentError, (error) => emit('update:error', error), { immediate: true });
</script>
<style scoped lang="scss">
// Readonly slot content (sibling of .formula-form-group)
.formula-display {
  padding: 0.65rem;
  min-height: 2.5rem;
  border: 1px solid transparent;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.03);
  font-family: 'Courier New', 'Consolas', monospace;
  font-size: 0.9rem;
  line-height: 1.5;
  color: #d4d4d4;
  user-select: none;
  word-break: break-word;
  white-space: pre-wrap;
}

// NOTE: `.formula-input` and `.highlight-layer` styling lives in the GLOBAL
// stylesheet (src/styles/core.scss), NOT here. Those elements are rendered
// inside the child <FamiliarOverlayInput> component, so Vue scoped CSS cannot
// reach them from this parent. The class names are also intentionally shared
// with FormulaSettingsGroup, so a single global source of truth keeps every
// formula editor's transparent-input + colored-overlay treatment consistent.

</style>
