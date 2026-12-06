import type { DocumentSheetConfiguration } from '@client/applications/api/document-sheet.mjs';
import { ActiveEffectConfigSrd35e } from '@effects/baseActiveEffect/sheet/ActiveEffectConfigSrd35e.mjs';
import type { General } from '@effects/general/General.mjs';

import GeneralSheetVue from './GeneralSheet.vue';

type GeneralSheetConfig = DocumentSheetConfiguration<General>;
type GeneralSheetRenderContext = {
  document: General;
};

class GeneralSheet extends ActiveEffectConfigSrd35e {
  get vueComponent () {
    return GeneralSheetVue;
  }
}

export {
  GeneralSheet,
};

export type {
  GeneralSheetConfig,
  GeneralSheetRenderContext,
};
