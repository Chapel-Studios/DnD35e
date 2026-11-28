class ItemTypeNameCache {
  private cache: Set<string> | null = null;
  private pendingPromise: Promise<Set<string>> | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly field: string) {}

  async getNames(): Promise<Set<string>> {
    if (this.cache) return this.cache;

    const pending = this.pendingPromise ??= this.buildCache();
    try {
      const names = await pending;
      if (this.pendingPromise === pending) this.cache = names;
      return names;
    } finally {
      if (this.pendingPromise === pending) this.pendingPromise = null;
    }
  }

  private async buildCache(): Promise<Set<string>> {
    const names = new Set<string>();
    const itemPacks = game.packs.filter(pack => pack.documentName === 'Item');
    const indexes = await Promise.all(itemPacks.map(pack => pack.getIndex({ fields: [this.field] })));
    for (const index of indexes) {
      for (const entry of index) {
        if (foundry.utils.getProperty(entry, this.field) === true) names.add(entry.name);
      }
    }
    return names;
  }

  invalidate(): void {
    this.cache = null;
    this.pendingPromise = null;
    for (const listener of [...this.listeners]) listener();
  }

  onInvalidate(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
}

export { ItemTypeNameCache };
