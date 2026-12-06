import type { ActorSrd35e } from '@actors/baseActor/ActorSrd35e.mjs';
import type { ActiveEffectSrd35e } from '@effects/baseActiveEffect/ActiveEffectSrd35e.mjs';
import type { ItemSrd35e } from '@items/baseItem/ItemSrd35e.mjs';

import type { PreparationWarningOverride } from './data/DocumentFlagsSrd35e.mjs';
import type { PreparationWarning } from './preparationWarnings.mjs';

type WarningSource = ActorSrd35e | ItemSrd35e | ActiveEffectSrd35e;

function resolveWarningSource(warning: PreparationWarning): WarningSource | null {
  if (!warning.sourceUuid) return null;

  const embedded = warning.sourceUuid.startsWith('Compendium.')
    ? foundry.utils.parseUuid(warning.sourceUuid)?.embedded ?? []
    : [];
  const primaryUuid = embedded.length
    ? warning.sourceUuid.split('.').slice(0, -embedded.length).join('.')
    : warning.sourceUuid;
  let source = foundry.utils.fromUuidSync(primaryUuid);
  // Resolve embedded compendium sources from their loaded root; fromUuidSync rejects their UUIDs.
  for (let index = 0; index < embedded.length; index += 2) {
    if (!source || !('getEmbeddedDocument' in source)) return null;
    source = source.getEmbeddedDocument(embedded[index], embedded[index + 1]) ?? null;
  }
  if (!source || !('_preparationWarnings' in source)) return null;
  return source as WarningSource;
}

function preparationWarningKey(warning: PreparationWarning): string {
  return encodeURIComponent(warning.id ?? warning.field).replace(/\./g, '%2E');
}

function getPreparationWarningBannerState(warning: PreparationWarning): { banner: boolean; revision: string } {
  const source = resolveWarningSource(warning);
  const preference = source?.getFlag(
    'srd35e', `preparationWarningOverrides.${preparationWarningKey(warning)}`
  ) as PreparationWarningOverride | undefined;
  return {
    banner: preference?.banner ?? warning.defaultBanner ?? true,
    revision: preference?.revision ?? '',
  };
}

async function setPreparationWarningBanner(warning: PreparationWarning, banner: boolean | null): Promise<void> {
  if (!game.user?.isGM) throw new Error(game.i18n.localize('srd35e.COMMON.PreparationWarningGMOnly'));
  const source = warning.sourceUuid
    ? await foundry.utils.fromUuid<WarningSource>(warning.sourceUuid)
    : null;

  if (!source || !('_preparationWarnings' in source)) {
    throw new Error(game.i18n.localize('srd35e.COMMON.PreparationWarningSourceMissing'));
  }
  if (source.pack && game.packs.get(source.pack)?.locked) {
    throw new Error(game.i18n.localize('srd35e.COMMON.PreparationWarningSourceLocked'));
  }

  const preference: PreparationWarningOverride = { banner, revision: foundry.utils.randomID() };
  const updated = await source.update({
    [`flags.srd35e.preparationWarningOverrides.${preparationWarningKey(warning)}`]: preference,
  });
  
  if (!updated) throw new Error(game.i18n.localize('srd35e.COMMON.PreparationWarningUpdateFailed'));
}

export { getPreparationWarningBannerState, preparationWarningKey, setPreparationWarningBanner };
