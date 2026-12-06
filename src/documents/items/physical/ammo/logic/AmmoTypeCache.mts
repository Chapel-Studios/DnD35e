import { ItemTypeNameCache } from '@items/physical/logic/ItemTypeNameCache.mjs';

class AmmoTypeCache {
  private static readonly cache = new ItemTypeNameCache('system.isBaseAmmoType');

  static getNames() { return this.cache.getNames(); }
  static invalidate(): void { this.cache.invalidate(); }
  static onInvalidate(listener: () => void): () => void { return this.cache.onInvalidate(listener); }
}

export { AmmoTypeCache };
