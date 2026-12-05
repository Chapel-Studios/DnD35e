<template>
  <div
    class="multi-option-toggle"
    :class="derivedClass"
  >
    <button
      v-for="option in props.options"
      :key="option.value"
      type="button"
      :class="getOptionClass(option)"
      :disabled="option.disabled || props.disabled"
      :aria-pressed="option.value === props.value"
      :aria-label="props.iconOnly ? localize(option.label) : undefined"
      :title="props.iconOnly ? localize(option.label) : undefined"
      @click="() => handleClick(option)"
      class="multi-option-toggle__option"
    >
      <i v-if="option.icon" :class="option.icon" class="multi-option-toggle__option-icon"></i>
      <span v-if="option.label && !props.iconOnly" class="multi-option-toggle__option-label">{{ localize(option.label) }}</span>
    </button>
  </div>
</template>

<script lang="ts">
  import type { SelectOption } from './index.mjs';

  export interface MultiOptionToggleProps<TType extends string = string> {
    /** The available options to toggle between. */
    options: SelectOption<TType>[];
    /** The currently selected option value. */
    value: TType;
    /** Disable all options and visually dim the wrapper. */
    disabled?: boolean;
    /** Render only the option icons (label becomes a hover tooltip instead of visible text). */
    iconOnly?: boolean;
  }
</script>

<script setup lang="ts" generic="TType extends string">
  import { computed } from 'vue';

  const localize = (key: string) => game.i18n.localize(key);
  const props = defineProps<MultiOptionToggleProps<TType>>();

  const emit = defineEmits<{
    update: [value: TType];
  }>();

  const handleClick = (option: SelectOption<TType>) => {
    if (!option.disabled && !props.disabled) {
      emit('update', option.value);
    }
  };

  const derivedClass = computed(() => {
    return {
      disabled: props.disabled
        || props.options.every(option => option.disabled),
    };
  });

  const getOptionClass = (option: SelectOption<TType>) => {
    return {
      active: option.value === props.value,
      disabled: option.disabled,
      // Visibility and editability for document-backed options are resolved by the
      // owning consumer; this generic control only owns enabled/disabled state.
    };
  };
</script>

<style lang="scss" scoped>
  .multi-option-toggle {
    display: flex;
    gap: 0.5rem;
    background-color: var(--color-cool-4);

    &__option {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.25rem 0.5rem;
      border-radius: 4px;
      border: 1px solid var(--color-tabs-border);
      background: none;
      font: inherit;
      cursor: pointer;
      color: var(--color-tabs-border);
      // background-color: var(--color-tabs-border);

      &:disabled {
        cursor: not-allowed;
      }

      &.active {
        // background-color: var(--vc-color-primary);
        color: var(--color-level-warning);
      }

      &-icon {
        font-size: 1rem;
      }

      &-label {
        font-size: 0.875rem;
      }
    }
  }
</style>
