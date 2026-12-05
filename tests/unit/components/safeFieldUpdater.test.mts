import { createSafeFieldUpdater } from '@vc/fields/formGroups/safeFieldUpdater.mjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('createSafeFieldUpdater', () => {
  const onError = vi.fn();

  beforeEach(() => {
    onError.mockReset();
    vi.stubGlobal('Hooks', { onError });
  });

  it('starts updates without waiting for an earlier update', async () => {
    let releaseFirst!: () => void;
    const firstPending = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const calls: string[] = [];
    const updater = vi.fn(async (value: string) => {
      calls.push(`start:${value}`);
      if (value === 'first') await firstPending;
      calls.push(`end:${value}`);
    });
    const safeUpdater = createSafeFieldUpdater(updater, 'TestUpdater');

    const first = safeUpdater('first');
    const second = safeUpdater('second');

    expect(calls).toEqual(['start:first', 'start:second', 'end:second']);

    releaseFirst();
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
    expect(calls).toEqual(['start:first', 'start:second', 'end:second', 'end:first']);
  });

  it('surfaces synchronous throws', async () => {
    const safeUpdater = createSafeFieldUpdater(
      () => { throw new Error('sync failure'); },
      'TestUpdater'
    );

    await expect(safeUpdater('value')).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith(
      'TestUpdater',
      expect.objectContaining({ message: 'sync failure' }),
      { log: 'error', notify: 'error' }
    );
  });

  it('surfaces rejected promises', async () => {
    const safeUpdater = createSafeFieldUpdater(
      async () => { throw new Error('async failure'); },
      'TestUpdater'
    );

    await expect(safeUpdater('value')).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith(
      'TestUpdater',
      expect.objectContaining({ message: 'async failure' }),
      { log: 'error', notify: 'error' }
    );
  });

  it('surfaces false updater results', async () => {
    const safeUpdater = createSafeFieldUpdater(
      () => false,
      'TestUpdater'
    );

    await expect(safeUpdater('value')).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith(
      'TestUpdater',
      expect.objectContaining({ message: 'TestUpdater rejected the field update' }),
      { log: 'error', notify: 'error' }
    );
  });
});
