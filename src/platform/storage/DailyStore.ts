import { dailyChallenge, type DailyChallenge } from '../../core/world/DailyChallenge';

const key = 'cd_daily_v1';
type StorageIO = Pick<Storage, 'getItem' | 'setItem'>;
interface Entry {
  day: string;
  attempts: number;
  bestScore: number;
}
export type DailyProgress = Entry & DailyChallenge & { saved: boolean };

export function localDay(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return String(now.getFullYear()) + pad(now.getMonth() + 1) + pad(now.getDate());
}

function valid(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}

function read(raw: string | null): Entry[] {
  try {
    if (!raw) return [];
    const data = JSON.parse(raw);
    if (data?.version !== 1 || !Array.isArray(data.days)) return [];
    return data.days.filter((e: Entry) => typeof e?.day === 'string' && /^\d{8}$/.test(e.day) &&
      valid(e.attempts) && valid(e.bestScore)).slice(0, 7);
  } catch { return []; }
}

/** 成绩归开局日，跨午夜结算也不覆盖新一天。存储被禁用时在当前页面内照常计分。 */
export class DailyStore {
  private storage?: StorageIO;
  private days: Entry[] = [];

  constructor(storage?: StorageIO) {
    try { this.storage = storage ?? window.localStorage; }
    catch { this.storage = undefined; }
  }

  private load(day: string): Entry {
    if (this.storage) {
      try { this.days = read(this.storage.getItem(key)); }
      catch { this.storage = undefined; }
    }
    return this.days.find(e => e.day === day) ?? { day, attempts: 0, bestScore: 0 };
  }

  private progress(e: Entry): DailyProgress {
    return { ...dailyChallenge(e.day), attempts: e.attempts, bestScore: e.bestScore, saved: !!this.storage };
  }

  private save(e: Entry): DailyProgress {
    this.days = [e, ...this.days.filter(row => row.day !== e.day)].slice(0, 7);
    try { this.storage?.setItem(key, JSON.stringify({ version: 1, days: this.days })); }
    catch { this.storage = undefined; }
    return this.progress(e);
  }

  get(day = localDay()): DailyProgress {
    return this.progress(this.load(day));
  }

  begin(day = localDay()): DailyProgress {
    const e = this.load(day);
    e.attempts++;
    return this.save(e);
  }

  finish(day: string, score: number | undefined): DailyProgress {
    const e = this.load(day);
    if (!valid(score) || score <= e.bestScore || !e.attempts) return this.progress(e);
    e.bestScore = score;
    return this.save(e);
  }
}
