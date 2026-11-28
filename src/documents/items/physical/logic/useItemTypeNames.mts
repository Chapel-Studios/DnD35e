import { onScopeDispose, readonly, shallowRef } from 'vue';

interface ItemTypeNameCache {
  getNames(): Promise<Set<string>>;
  onInvalidate(listener: () => void): () => void;
}

function useItemTypeNames(cache: ItemTypeNameCache, errorContext: string) {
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
  return readonly(names);
}

export { useItemTypeNames };
