type Edge = 'top' | 'right' | 'bottom' | 'left';

export interface ToyContainerState {
  safeArea?: Partial<Record<Edge, number>>;
}

export interface ToyContainerSdk {
  isSupport(ability: 'onContainerChange'): Promise<boolean>;
  onContainerChange(listener: (state: ToyContainerState) => void): () => void;
}

/** SDK 不可用时仍保留浏览器原有布局。 */
export async function connectToyContainer(
  sdk: ToyContainerSdk | undefined,
  style: Pick<CSSStyleDeclaration, 'setProperty'>,
  resize: () => void,
): Promise<() => void> {
  if (!sdk) return () => {};
  try {
    if (!await sdk.isSupport('onContainerChange')) return () => {};
    let active = true;
    const unsubscribe = sdk.onContainerChange(state => {
      if (!active) return;
      for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
        const value = state?.safeArea?.[edge];
        style.setProperty(`--toy-safe-${edge}`, `${typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0}px`);
      }
      resize();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  } catch {
    // 桌面、旧客户端或 SDK 请求失败时使用标准 CSS 安全区。
    return () => {};
  }
}
