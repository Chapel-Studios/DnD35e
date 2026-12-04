import { ActorSrd35e } from '@actors/baseActor/ActorSrd35e.mjs';
import type { documents, Game } from '@client/_module.mjs';
import type { ui as globalUiConst } from '@client/_module.mjs';
import type TokenHUD from '@client/applications/hud/token-hud.mjs';
import type CompendiumDirectory from '@client/applications/sidebar/tabs/compendium-directory.mjs';
import type Hotbar from '@client/applications/ui/hotbar.mjs';
import type EffectsCanvasGroup from '@client/canvas/groups/effects.mjs';
import type Config from '@client/config.mjs';
import type Localization from '@client/helpers/localization.mjs';
import { ActiveEffectSrd35e } from '@documents/activeEffects/index.mjs';
import type { DocumentSheetStore } from '@documents/document/index.mjs';
import type { ActiveEffectConfigStore } from '@effects/baseActiveEffect/index.mjs';
import type { ItemSheetStore } from '@items/baseItem/index.mjs';
import { ItemSrd35e } from '@items/baseItem/index.mjs';
import type { ItemType } from '@items/itemTypes.mjs';
import type { AmmoTypeCache } from '@items/physical/ammo/logic/AmmoTypeCache.mjs';
import type { BaseWeaponNameCache } from '@items/physical/weapon/logic/BaseWeaponNameCache.mjs';

import type { CanvasSrd35e } from './canvas/CanvasSrd35e.mjs';
import { CombatantSrd35e } from './documents/combat/combatant/CombatantSrd35e.mjs';
import { CombatSrd35e } from './documents/combat/CombatSrd35e.mjs';
import type { CombatTrackerSrd35e } from './documents/combat/CombatTrackerSrd35e.mjs';
import { RegionDocumentSrd35e } from './documents/scene/regionDocument/RegionDocumentSrd35e.mjs';
import { SceneSrd35e } from './documents/scene/SceneSrd35e.mjs';
import type { TokenDocumentSrd35e } from './documents/scene/tokenDocument/index.mjs';

type I18nLocalizationSrd35e = Localization & {
    localizeWithFallback(key: string, fallback: string): string;
  }

type GameSrd35e = Omit<Game<
  ActorSrd35e<null>,
  fd.collections.Actors<ActorSrd35e<null>>,
  documents.ChatMessage,
  CombatSrd35e,
  ItemSrd35e<ItemType, ActorSrd35e<null>>,
  documents.Macro,
  SceneSrd35e,
  documents.User
>, 'i18n'> & {
  i18n: I18nLocalizationSrd35e;
  srd35e: {
    stores: {
      Actor: Record<string, DocumentSheetStore<any>>;
      Item: Record<string, ItemSheetStore<any>>;
      ActiveEffect: Record<string, ActiveEffectConfigStore>;
    };
    baseWeaponNameCache: typeof BaseWeaponNameCache;
    ammoTypeCache: typeof AmmoTypeCache;
  }
};

type ThisConfig = Config<
  documents.AmbientLightDocument<SceneSrd35e | null>,
  // srd35e type-fix: use the concrete `ActiveEffectSrd35e` class directly rather than
  // `documents.ActiveEffect<ActorSrd35e | ItemSrd35e | null>` — ActiveEffectSrd35e's own
  // "parent" is fixed to a core `Actor | Item` union (see ActiveEffectSrd35e.mts), so
  // parameterizing the ambient core type with srd35e's ActorSrd35e/ItemSrd35e here would
  // not match what ActiveEffectSrd35e actually reports.
  ActiveEffectSrd35e,
  ActorSrd35e,
  documents.ActorDelta<TokenDocumentSrd35e | null>,
  fa.sidebar.tabs.ChatLog,
  documents.ChatMessage,
  CombatSrd35e,
  CombatantSrd35e,
  CombatTrackerSrd35e,
  CompendiumDirectory,
  Hotbar<documents.Macro>,
  ItemSrd35e,
  documents.Macro,
  documents.MeasuredTemplateDocument<SceneSrd35e | null>,
  RegionDocumentSrd35e,
  documents.RegionBehavior<RegionDocumentSrd35e | null>,
  documents.TileDocument<SceneSrd35e | null>,
  TokenDocumentSrd35e,
  documents.WallDocument<SceneSrd35e | null>,
  SceneSrd35e,
  documents.User,
  EffectsCanvasGroup
>;

declare global {
  interface ConfigSrd35e extends ThisConfig {
    /** Ambient `Config['Token']` (types/foundry/client/config.d.mts) doesn't declare `hudClass` (see TokenHudSrd35e.mts's registration) — backfilled here rather than editing the generated ambient type. */
    Token: ThisConfig['Token'] & {
      hudClass: typeof TokenHUD;
    };
    srd35e: {
      VERSION: string;
      item: {
        enums: {
          sizes: Record<string, { label: string }>;
          weaponTypes: Record<string, { label: string }>;
        };
        documentClasses: Record<string, new (...args: any[]) => ItemSrd35e>;
      },
      activeEffect: {
        documentClasses: Record<string, new (...args: any[]) => ActiveEffectSrd35e>;
      },
      gameRules: {
        damageReductionTypes: Record<string, { label: string }>;
        availableLanguageOptions: Record<string, { label: string }>;
      },
      actor: {
        documentClasses: Record<string, new (...args: any[]) => ActorSrd35e>;
      }
    };
  }
  const CONFIG: ConfigSrd35e;
  const canvas: CanvasSrd35e;
  const ui: typeof globalUiConst;

  namespace globalThis {
    const game: GameSrd35e;
    export import fa = foundry.applications;
    export import fc = foundry.canvas;
    export import fd = foundry.documents;
    export import fh = foundry.helpers;
    export import fu = foundry.utils;
  }
}

/** Augment Foundry's change type registry with system-registered change types. */
declare module '@common/constants.mjs' {
  interface SystemActiveEffectChangeTypes {
    MASK: 'mask';
  }
}
