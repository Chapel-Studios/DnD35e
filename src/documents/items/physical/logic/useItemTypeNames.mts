import type { MaybeRefOrGetter } from 'vue';
import { computed, onScopeDispose, shallowRef, toValue } from 'vue';

interface ItemTypeNameCache {
  getNames(): Promise<Set<string>>;
  onInvalidate(listener: () => void): () => void;
}

/** Retain saved selections locally: an incomplete cache must not invalidate stored types. */
function useItemTypeNames(
  cache: ItemTypeNameCache,
  errorContext: string,
  selectedNames: MaybeRefOrGetter<Iterable<string>> = []
) {
  const names = shallowRef<ReadonlySet<string>>(new Set<string>());
  let version = 0;
  const refresh = async (): Promise<void> => {
    const request = ++version;
    try {
      const resolved = await cache.getNames();
      if (request === version) names.value = resolved;
    } catch (error: unknown) {
      if (request !== version) return;
      Hooks.onError(errorContext, error instanceof Error ? error : new Error(String(error)), {
        log: 'error', notify: 'error',
      });
    }
  };
  const unsubscribe = cache.onInvalidate(() => { void refresh(); });
  onScopeDispose(() => {
    ++version;
    unsubscribe();
  });
  void refresh();
  return computed<ReadonlySet<string>>(() => {
    const options = new Set(names.value);
    for (const name of toValue(selectedNames)) {
      if (name) options.add(name);
    }
    return options;
  });
}

export { useItemTypeNames };
