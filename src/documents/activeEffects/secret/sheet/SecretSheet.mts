import type { DocumentSheetConfiguration } from '@client/applications/api/document-sheet.mjs';
import { ActiveEffectConfigSrd35e } from '@effects/baseActiveEffect/sheet/ActiveEffectConfigSrd35e.mjs';
import type { Secret } from '@effects/secret/Secret.mjs';

import SecretSheetVue from './SecretSheet.vue';

type SecretSheetConfig = DocumentSheetConfiguration<Secret>;
type SecretSheetRenderContext = {
  document: Secret;
};

class SecretSheet extends ActiveEffectConfigSrd35e {
  get vueComponent () {
    return SecretSheetVue;
  }
}

export {
  SecretSheet,
};

export type {
  SecretSheetConfig,
  SecretSheetRenderContext,
};
