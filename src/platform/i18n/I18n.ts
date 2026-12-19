export type LocaleCode = 'zh-CN' | 'en';

export type LocaleDict = Record<string, string>;

const STORAGE_KEY = 'cd_locale_v1';

function isDictionary(value: unknown): value is LocaleDict {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const required = ['startDriving', 'loadingTitle', 'loadingSub', 'errTitle', 'errBody', 'errRetry'];
  return required.every(key => Object.hasOwn(value, key)) &&
    Object.values(value).every(text => typeof text === 'string' && text.trim().length > 0);
}

/**
 * 站内多语言管理器（对应 doc/plan.md §7.2 & doc/architecture.md §5.13）
 * 规则：
 * - 游戏名始终中英同屏，不进词条切换
 * - 切换语言不重开对局、不丢进度
 * - 仅从站内 ./locales/*.json 加载
 */
export class I18n {
  private locale: LocaleCode = 'zh-CN';
  private readonly dicts = new Map<LocaleCode, LocaleDict>();
  private readonly listeners = new Set<(locale: LocaleCode) => void>();

  constructor() {
    this.locale = this.readSavedLocale();
    // 启动词条随入口发布，即使语言包本身缺失也可按上次选择显示重试界面。
    this.dicts.set('zh-CN', {
      loadingTitle: '正在加载首段高速公路资源',
      loadingSub: '资源由本站提供，声音在设备上合成。',
      errTitle: '关键资源加载失败',
      errBody: '无法加载语言包，请检查网络连接并重试。',
      errRetry: '重新加载资源',
    });
    this.dicts.set('en', {
      loadingTitle: 'Loading the highway',
      loadingSub: 'All assets are local. Audio is synthesized on your device.',
      errTitle: 'Critical resource unavailable',
      errBody: 'Unable to load language files. Check your connection and try again.',
      errRetry: 'Retry',
    });
    this.syncDocumentLang();
  }

  async loadAll(baseUrl = './locales'): Promise<void> {
    const [zhRes, enRes] = await Promise.all([
      fetch(`${baseUrl}/zh-CN.json`),
      fetch(`${baseUrl}/en.json`),
    ]);
    if (!zhRes.ok) throw new Error(`语言包加载失败: zh-CN.json (${zhRes.status})`);
    if (!enRes.ok) throw new Error(`语言包加载失败: en.json (${enRes.status})`);

    const [zh, en] = await Promise.all([zhRes.json(), enRes.json()]);
    // HTTP 200 也可能返回半份旧词表。两个语言包都可用后再替换内置的重试文案。
    if (!isDictionary(zh) || !isDictionary(en) || Object.keys(zh).length !== Object.keys(en).length ||
        Object.keys(zh).some(key => !Object.hasOwn(en, key))) {
      throw new Error('Invalid locale data');
    }
    this.dicts.set('zh-CN', zh);
    this.dicts.set('en', en);
    this.syncDocumentLang();
  }

  get current(): LocaleCode {
    return this.locale;
  }

  setLocale(next: LocaleCode): void {
    if (this.locale === next) return;
    this.locale = next;
    this.saveLocale(next);
    this.syncDocumentLang();
    this.applyToDom();
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  toggle(): LocaleCode {
    const next: LocaleCode = this.locale === 'zh-CN' ? 'en' : 'zh-CN';
    this.setLocale(next);
    return next;
  }

  onChange(listener: (locale: LocaleCode) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  t(key: string, params?: Record<string, string | number>): string {
    const dict = this.dicts.get(this.locale) ?? this.dicts.get('zh-CN');
    let text = dict?.[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replaceAll(`{${k}}`, String(v));
      }
    }
    return text;
  }

  applyToDom(root: ParentNode = document): void {
    root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      if (key) {
        el.textContent = this.t(key);
      }
    });
  }

  private syncDocumentLang(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = this.locale;
    }
  }

  private readSavedLocale(): LocaleCode {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'en' || saved === 'zh-CN') return saved;
    } catch {
      // 浏览器存储不可用时静默回退默认简体中文
    }
    return 'zh-CN';
  }

  private saveLocale(code: LocaleCode): void {
    try {
      localStorage.setItem(STORAGE_KEY, code);
    } catch {
      // 存储不可用时忽略
    }
  }
}
