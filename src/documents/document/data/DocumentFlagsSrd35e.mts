import type { FieldOverrides } from '@vc/fields/formGroups/fieldPermissions.mjs';

interface PreparationWarningOverride {
  /** Null restores the producer default, while the revision invalidates stale dismissal. */
  banner: boolean | null;
  revision: string;
}

/**
 * Base flags structure shared across all D&D 3.5e documents.
 * Use this as the base for Items, Actors, and ActiveEffects.
 */
interface BaseFlags {
  [key: string]: unknown;
  /** Per-field visibility/editability overrides set by GMs */
  fieldOverrides?: FieldOverrides;
  preparationWarningOverrides?: Record<string, PreparationWarningOverride>;
}

/**
 * Generic document flags type that includes srd35e namespace with optional extensions.
 * @template T - Additional srd35e-specific flags to include
 */
type DocumentFlagsSrd35e<T extends object = object> = Record<string, Record<string, unknown>> & {
  srd35e: BaseFlags & T;
};


export type {
  BaseFlags,
  DocumentFlagsSrd35e,
  PreparationWarningOverride,
};
