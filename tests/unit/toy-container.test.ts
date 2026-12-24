import { describe, expect, it, vi } from 'vitest';
import { connectToyContainer, type ToyContainerSdk, type ToyContainerState } from '../../src/platform/bilibili/ToyContainer';

describe('Toy container', () => {
  it('applies and updates safe areas, resizes, and unsubscribes', async () => {
    const values = new Map<string, string>();
    const style = { setProperty: (name: string, value: string | null) => { values.set(name, value ?? ''); } };
    const resize = vi.fn();
    const unsubscribe = vi.fn();
    let listener: (state: ToyContainerState) => void = () => {};
    const sdk: ToyContainerSdk = {
      isSupport: async () => true,
      onContainerChange: cb => { listener = cb; return unsubscribe; },
    };
    const disconnect = await connectToyContainer(sdk, style, resize);
    listener({ safeArea: { top: 54, bottom: 20, left: -2, right: Number.NaN } });
    expect(Object.fromEntries(values)).toEqual({
      '--toy-safe-top': '54px', '--toy-safe-right': '0px',
      '--toy-safe-bottom': '20px', '--toy-safe-left': '0px',
    });
    expect(resize).toHaveBeenCalledTimes(1);
    listener({ safeArea: { top: 10 } });
    expect(values.get('--toy-safe-top')).toBe('10px');
    expect(values.get('--toy-safe-bottom')).toBe('0px');
    disconnect();
    listener({ safeArea: { top: 99 } });
    expect(values.get('--toy-safe-top')).toBe('10px');
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('falls back when the SDK is absent, unsupported, or throws', async () => {
    const style = { setProperty: vi.fn() };
    const resize = vi.fn();
    const unsupported: ToyContainerSdk = { isSupport: async () => false, onContainerChange: vi.fn() };
    const broken: ToyContainerSdk = { isSupport: async () => { throw new Error('unsupported'); }, onContainerChange: vi.fn() };
    for (const sdk of [undefined, unsupported, broken]) {
      const disconnect = await connectToyContainer(sdk, style, resize);
      disconnect();
    }
    expect(style.setProperty).not.toHaveBeenCalled();
    expect(resize).not.toHaveBeenCalled();
  });
});
