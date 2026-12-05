import type { documents } from '@client/_module.mjs';
import type EffectsCanvasGroup from '@client/canvas/groups/effects.mjs';
import type AmbientLight from '@client/canvas/placeables/light.mjs';
import type MeasuredTemplate from '@client/canvas/placeables/template.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import type { RegionDocumentSrd35e } from '@scene/regionDocument/RegionDocumentSrd35e.mjs';
import type { SceneSrd35e } from '@scene/SceneSrd35e.mjs';
import type { TokenDocumentSrd35e } from '@scene/tokenDocument/index.mjs';

import type { RegionSrd35e } from './RegionSrd35e.mjs';

export type CanvasSrd35e = foundry.canvas.Canvas<
    SceneSrd35e,
    AmbientLight<documents.AmbientLightDocument<SceneSrd35e>>,
    MeasuredTemplate<MeasuredTemplateDocument<SceneSrd35e>>,
    TokenSrd35e<TokenDocumentSrd35e<SceneSrd35e>>,
    EffectsCanvasGroup,
    RegionSrd35e<RegionDocumentSrd35e<SceneSrd35e>>
>;
