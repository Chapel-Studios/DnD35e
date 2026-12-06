import { ItemTypeNameCache } from '@items/physical/logic/ItemTypeNameCache.mjs';

class BaseWeaponNameCache {
  private static readonly cache = new ItemTypeNameCache('system.isBaseWeaponType');

  static getNames() { return this.cache.getNames(); }
  static invalidate(): void { this.cache.invalidate(); }
  static onInvalidate(listener: () => void): () => void { return this.cache.onInvalidate(listener); }
}

export { BaseWeaponNameCache };
