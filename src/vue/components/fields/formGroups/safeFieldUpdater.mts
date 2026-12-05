type FieldUpdater<TValue> = (
  value: TValue
) => void | boolean | Promise<void | boolean>;

const createSafeFieldUpdater = <TValue,>(
  updater: FieldUpdater<TValue>,
  context: string
): ((value: TValue) => Promise<boolean>) => {
  return async (value: TValue): Promise<boolean> => {
    try {
      const outcome = await updater(value);
      if (outcome === false) {
        Hooks.onError(
          context,
          new Error(`${context} rejected the field update`),
          { log: 'error', notify: 'error' }
        );
        return false;
      }
      return true;
    } catch (error) {
      Hooks.onError(
        context,
        error instanceof Error ? error : new Error(String(error)),
        { log: 'error', notify: 'error' }
      );
      return false;
    }
  };
};

export {
  createSafeFieldUpdater,
  type FieldUpdater,
};
