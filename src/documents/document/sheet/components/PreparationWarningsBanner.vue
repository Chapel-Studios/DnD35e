<template>
  <div
    v-if="!dismissed && warnings.length > 0"
    class="preparation-warnings-banner"
    role="button"
    tabindex="0"
    :aria-label="localize('srd35e.COMMON.PreparationWarningsGoToTab')"
    @click="goToAlertsTab"
    @keydown.enter.self.prevent="goToAlertsTab"
    @keydown.space.self.prevent="goToAlertsTab"
  >
    <i class="fas fa-triangle-exclamation"></i>
    <span class="preparation-warnings-banner-summary">
      {{ warningSummary }}
    </span>
    <button
      type="button"
      class="field-control-btn preparation-warnings-banner-dismiss"
      :aria-label="localize('srd35e.COMMON.Dismiss')"
      @click.stop="dismiss"
    >
      <i class="fas fa-xmark"></i>
    </button>
  </div>
</template>

<script lang="ts" setup>
  import type { DocumentSheetStore, TabStore } from '@documents/document/index.mjs';
  import { DocumentSheetStoreSymbol, preparationWarningsTab, TabStoreSymbol } from '@documents/document/index.mjs';
  import { getPreparationWarningBannerState } from '@documents/document/preparationWarningPreferences.mjs';
  import { computed, inject } from 'vue';

  import { dismissPreparationWarnings, isPreparationWarningsDismissed } from './preparationWarningsDismissal.mjs';

  const localize = (key: string): string => game.i18n.localize(key);

  const { documentGetters } = inject(DocumentSheetStoreSymbol) as DocumentSheetStore;
  const { activateTab } = inject(TabStoreSymbol) as TabStore;
  const warnings = computed(() => documentGetters.preparationWarnings.value.filter(
    warning => getPreparationWarningBannerState(warning).banner
  ));
  const documentUuid = documentGetters.documentUuid;

  // Dismissable per-document for the browser session (see preparationWarningsDismissal.mts) -
  // New diagnostic identities or preference revisions reopen the banner; removals do not.
  const dismissed = computed(() => isPreparationWarningsDismissed(documentUuid.value, warnings.value));
  const dismiss = () => dismissPreparationWarnings(documentUuid.value, warnings.value);
  const goToAlertsTab = () => activateTab(preparationWarningsTab.id);

  const warningSummary = computed(() => game.i18n.format('srd35e.COMMON.PreparationWarningsSummary', { count: warnings.value.length }));
</script>

<style lang="scss" scoped>
  .preparation-warnings-banner {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.75rem;
    background: var(--srd35e-color-warning-bg, rgba(219, 166, 33, 0.15));
    border-bottom: 1px solid var(--srd35e-color-warning, #c9902a);
    color: var(--srd35e-color-warning, #c9902a);
    font-size: 0.85rem;
    cursor: pointer;

    i.fa-triangle-exclamation {
      flex: 0 0 auto;
    }

    .preparation-warnings-banner-summary {
      flex: 1 1 auto;
    }

    .preparation-warnings-banner-dismiss {
      flex: 0 0 auto;
    }
  }
</style>
