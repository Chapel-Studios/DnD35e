type FieldUpdater<TValue> = (
  value: TValue
) => void | boolean | Promise<void | boolean>;

const createSafeFieldUpdater = <TValue,>(
  updater: FieldUpdater<TValue>,
  context: string
): ((value: TValue) => Promise<boolean>) => {
  let tail: Promise<void> = Promise.resolve();

  return (value: TValue): Promise<boolean> => {
    const result = tail.then(async (): Promise<boolean> => {
      try {
        const outcome = await Promise.resolve(updater(value));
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
    });

    tail = result.then(() => undefined, () => undefined);
    return result;
  };
};

export {
  createSafeFieldUpdater,
  type FieldUpdater,
};
