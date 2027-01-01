import type { GamepadNavEvents, NavDirection } from './GamepadSupport';

export type GamepadScreenKey =
  | 'drive'
  | 'home'
  | 'garage'
  | 'pause'
  | 'menu:settings'
  | 'menu:controls'
  | 'menu:records'
  | 'highlight'
  | 'result'
  | 'timeline'
  | 'replay'
  | 'practice-result'
  | 'error';

export interface GamepadUiCommands {
  startDrive(): void;
  togglePause(): void;
  endDrive(): void;
  skipHighlight(): void;
  exitReplay(): void;
  toggleReplay(): void;
  exitPractice(): void;
  backHome(): void;
  restart(): void;
  toggleView(): void;
  toggleLanguage(): void;
  toggleBgm(): void;
  toggleSfx(): void;
  feedback(kind: 'click' | 'back'): void;
  startReplay(): void;
  openTimeline(): void;
  openMenuPanel(panel: 'settings' | 'controls' | 'records'): void;
  isHome(): boolean;
  /** 切换界面或确认操作后锁定仍按住的按键，防止输入穿透到下一状态 */
  suppressHeld(): void;
  /** 通知界面层当前活跃屏幕发生变化，用于刷新底部手柄提示条 */
  onScreenChange?(screen: GamepadScreenKey | null): void;
}

// 明细正文供键盘 Tab 翻页，手柄随时可用右摇杆滚动，焦点仅停在能操作的控件上。
const FOCUSABLE_SELECTOR = 'button, input:not([type="hidden"]), select, #showroom, [tabindex]:not([tabindex="-1"],#result-sheet)';
const REPLAY_SEEK_STEP = 0.025;
const REPLAY_TRIGGER_SPEED = 0.48;
const SHOWROOM_KEY_STEP = 0.2;
const SHOWROOM_STICK_SPEED = 2.6;
const SCROLL_STICK_SPEED = 560;

function isElementVisible(el: HTMLElement): boolean {
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  if ('disabled' in el && (el as HTMLButtonElement | HTMLInputElement | HTMLSelectElement).disabled) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') return false;
  }
  return true;
}

function getActiveScope(): HTMLElement | null {
  const dialogs = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')];
  if (dialogs.length) return dialogs[dialogs.length - 1]!;
  const orderedIds = [
    'error-overlay',
    'highlight',
    'pause-overlay',
    'practice-result',
    'replay-bar',
    'result-overlay',
    'home',
  ];
  for (const id of orderedIds) {
    const el = document.getElementById(id);
    if (el && !el.hidden && !el.classList.contains('hidden') && !el.hasAttribute('inert')) return el;
  }
  return null;
}

export function resolveScreenKey(scope: HTMLElement | null, uiActive: boolean): GamepadScreenKey | null {
  if (!uiActive) return 'drive';
  if (!scope) return null;
  if (scope.id === 'menu') {
    for (const panel of ['settings', 'controls', 'records'] as const) {
      const section = scope.querySelector<HTMLElement>(`#${panel}`);
      if (section && !section.hidden) return `menu:${panel}`;
    }
    return 'menu:settings';
  }
  switch (scope.id) {
    case 'home': return 'home';
    case 'garage': return 'garage';
    case 'pause-overlay': return 'pause';
    case 'highlight': return 'highlight';
    case 'result-overlay': return 'result';
    case 'timeline': return 'timeline';
    case 'replay-bar': return 'replay';
    case 'practice-result': return 'practice-result';
    case 'error-overlay': return 'error';
    default: return null;
  }
}

function defaultTarget(scope: HTMLElement): HTMLElement | null {
  if (scope.id === 'timeline') {
    const firstCardBtn = scope.querySelector<HTMLElement>('.event-card button');
    if (firstCardBtn && isElementVisible(firstCardBtn)) return firstCardBtn;
  }
  if (scope.id === 'menu') {
    const firstInput = scope.querySelector<HTMLElement>('#settings input, #settings select');
    if (firstInput && isElementVisible(firstInput)) return firstInput;
  }
  const preferredIds = [
    'garage-drive',
    'btn-retry-load',
    'btn-skip',
    'btn-resume',
    'btn-practice-again',
    'btn-replay-play',
    'btn-restart',
    'btn-start',
    'btn-close-timeline',
    'btn-close',
  ];
  for (const id of preferredIds) {
    const el = scope.querySelector<HTMLElement>('#' + id);
    if (el && isElementVisible(el)) return el;
  }
  return getFocusable(scope)[0] ?? null;
}

function getFocusable(scope: HTMLElement): HTMLElement[] {
  return [...scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(isElementVisible);
}

/** 根据 2D 几何位置选择某方向最近的可聚焦控件（不侵入键盘方向键，仅由手柄调用）。 */
export function findNextFocusable(
  current: HTMLElement,
  candidates: readonly HTMLElement[],
  dir: NavDirection,
): HTMLElement | null {
  const from = current.getBoundingClientRect();
  const fx = from.left + from.width / 2;
  const fy = from.top + from.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === current) continue;
    const to = el.getBoundingClientRect();
    const tx = to.left + to.width / 2;
    const ty = to.top + to.height / 2;
    const dx = tx - fx;
    const dy = ty - fy;

    let primary = 0;
    let cross = 0;
    let overlaps = false;

    if (dir === 'left') {
      if (dx >= -2) continue;
      primary = -dx;
      cross = Math.abs(dy);
      overlaps = Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top) > 0;
    } else if (dir === 'right') {
      if (dx <= 2) continue;
      primary = dx;
      cross = Math.abs(dy);
      overlaps = Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top) > 0;
    } else if (dir === 'up') {
      if (dy >= -2) continue;
      primary = -dy;
      cross = Math.abs(dx);
      overlaps = Math.min(from.right, to.right) - Math.max(from.left, to.left) > 0;
    } else {
      if (dy <= 2) continue;
      primary = dy;
      cross = Math.abs(dx);
      overlaps = Math.min(from.right, to.right) - Math.max(from.left, to.left) > 0;
    }

    const score = primary + cross * (overlaps ? 0.65 : 2.6);
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

function getScrollContainer(scope: HTMLElement): HTMLElement | null {
  if (scope.id === 'timeline') return scope.querySelector<HTMLElement>('#timeline-events');
  if (scope.id === 'menu') {
    return [...scope.querySelectorAll<HTMLElement>('section')].find(el => !el.hidden) ?? null;
  }
  if (scope.id === 'result-overlay') return scope.querySelector<HTMLElement>('#result-sheet[tabindex="0"]');
  return null;
}

/**
 * 轻量级手柄 UI 空间导航器（零依赖，不劫持键盘方向键）。
 * - 覆盖首页、暂停、设置/操作说明/本机成绩弹窗、重撞特写、结算、时间轴、回放、练习对照与报错页；
 * - 切屏自动聚焦默认操作项，所有功能键均提供手柄直达快捷映射；
 * - 支持右摇杆在长列表/结算页平滑滚动、在结算页左右旋转 3D 展车、回放中 LT/RT 丝滑拖动与 LB/RB 跳关键节点。
 */
export class GamepadUiNavigator {
  private lastMode: 'keyboard' | 'gamepad' | null = null;
  private lastScreen: GamepadScreenKey | null = null;
  private readonly padUses = new Map<string,number>();
  private readonly drivingButtons = [
    ['btn-pause','Menu','start'], ['btn-recover','View','select'], ['btn-siren','B','back'],
    ['btn-horn','L3','l3'], ['btn-view','Y','view'], ['item-rack','LB','prevTab'],
    ['touch-item','RB','nextTab'],
  ] as const;
  private readonly hudKbdOriginals = new Map<string, string>();
  private readonly onPointerOrKey = (e: Event): void => {
    // 跳过由手柄导航器自己合成的按键事件，避免误切回键盘提示。
    if (!e.isTrusted) return;
    this.setInputMode('keyboard');
  };

  constructor(private readonly commands: GamepadUiCommands) {}

  attach(target: Window = window): void {
    target.addEventListener('pointerdown', this.onPointerOrKey, { passive: true, capture: true });
    target.addEventListener('keydown', this.onPointerOrKey, { passive: true, capture: true });
  }

  detach(target: Window = window): void {
    target.removeEventListener('pointerdown', this.onPointerOrKey, { capture: true });
    target.removeEventListener('keydown', this.onPointerOrKey, { capture: true });
  }

  setInputMode(mode: 'keyboard' | 'gamepad'): void {
    if (this.lastMode === mode) return;
    this.lastMode = mode;
    const root = document.documentElement;
    if (mode === 'gamepad') {
      root.dataset.input = 'gamepad';
      const scope = getActiveScope();
      if (scope && (!document.activeElement || !scope.contains(document.activeElement))) {
        this.focusElement(defaultTarget(scope));
      }
    } else {
      delete root.dataset.input;
    }
    this.updateHudBadges(mode);
  }

  /** 将桌面端 HUD 键帽在键盘按键与手柄按键之间原地切换，避免额外 DOM 造成窄屏溢出。 */
  private updateHudBadges(mode: 'keyboard' | 'gamepad'): void {
    for (const [id, padLabel] of this.drivingButtons) {
      const kbd = document.querySelector<HTMLElement>(`#${id} .hud-kbd`);
      if (!kbd) continue;
      if (!this.hudKbdOriginals.has(id)) {
        this.hudKbdOriginals.set(id, kbd.textContent ?? '');
      }
      const next = mode === 'gamepad' ? padLabel : this.hudKbdOriginals.get(id)!;
      if (kbd.textContent !== next) kbd.textContent = next;
      kbd.dataset.pad = padLabel;
    }
  }

  /** 在非驾驶界面消费手柄导航事件；返回 true 表示本帧处于 UI 导航模式。 */
  update(nav: GamepadNavEvents, uiActive: boolean, dt: number): boolean {
    if (nav.anyActivity) this.setInputMode('gamepad');
    if (!uiActive && nav.anyActivity) {
      for (const [id,,edge] of this.drivingButtons) {
        if (!nav[edge]) continue;
        const uses = (this.padUses.get(id) ?? 0) + 1;
        this.padUses.set(id, uses);
        if (uses === 3) document.querySelector(`#${id} .hud-kbd`)?.classList.add('pad-faded');
      }
    }
    const scope = uiActive ? getActiveScope() : null;
    const screen = resolveScreenKey(scope, uiActive);

    if (screen !== this.lastScreen) {
      this.lastScreen = screen;
      this.commands.onScreenChange?.(screen);
      if (uiActive && scope && this.lastMode === 'gamepad') {
        this.focusElement(defaultTarget(scope));
      }
    }

    if (!uiActive && nav.dpadDown) this.commands.toggleSfx();
    if (!uiActive || !scope) return false;

    const dialogOpen = scope.tagName === 'DIALOG';
    const scopeId = scope.id;
    const safeDt = Math.max(dt, 1 / 120);
    if (scopeId === 'garage' && scope.classList.contains('departing')) {
      if (nav.confirm || nav.start || nav.back) {
        document.getElementById('garage-skip')?.click();
        this.commands.suppressHeld();
      }
      return true;
    }

    // 全局背景音乐开关（R3，对应键盘 M）。
    if (nav.r3) {
      this.commands.toggleBgm();
      this.commands.suppressHeld();
      return true;
    }

    // 全局语言切换（View 键）。
    if (nav.select && screen !== 'error' && screen !== 'highlight') {
      this.commands.toggleLanguage();
      this.commands.suppressHeld();
      return true;
    }

    // 先收起详情，再允许 B 返回首页。RB 不占用复盘与回放的快捷键。
    if (screen === 'result' && (nav.nextTab || nav.back)) {
      const toggle = document.getElementById('btn-result-details');
      if (toggle && (nav.nextTab || toggle.getAttribute('aria-expanded') === 'true')) {
        toggle.click();
        this.focusElement(toggle);
        this.commands.suppressHeld();
        return true;
      }
    }
    if (nav.l3 && (screen === 'home' || screen === 'result')) {
      const button = document.getElementById(screen === 'home' ? 'btn-garage' : 'btn-result-garage');
      if (button && isElementVisible(button)) button.click();
      this.commands.suppressHeld();
      return true;
    }
    if (scopeId === 'garage' && scope.classList.contains('photo-mode')) {
      if (nav.rightStickX || nav.rightStickY) {
        document.getElementById('garage-stage')?.dispatchEvent(new CustomEvent('garage-camera', {
          detail:[nav.rightStickX * SHOWROOM_STICK_SPEED * safeDt,-nav.rightStickY * safeDt],
        }));
      }
      if (nav.start) {
        document.getElementById('photo-save')?.click();
        this.commands.suppressHeld();
        return true;
      }
    }
    if (scopeId === 'garage' && !scope.matches('.photo-mode,.journal-mode')) {
      if (nav.prevTab || nav.nextTab) {
        scope.dispatchEvent(new CustomEvent('garage-step', {detail: nav.nextTab ? 1 : -1}));
        this.focusElement(scope.querySelector('#garage-cars [aria-pressed=true]'));
        this.commands.suppressHeld();
        return true;
      }
      if (nav.l3 || ((nav.x || nav.view) && !scope.classList.contains('inspecting'))) {
        const id = nav.x ? 'garage-repair' : nav.view ? 'garage-wash' : 'garage-reset';
        const button = document.getElementById(id);
        this.focusElement(nav.l3 ? document.getElementById('garage-stage') : button);
        button?.click();
        this.commands.suppressHeld();
        return true;
      }
      if (nav.prevPaint || nav.nextPaint) {
        const selector = scope.classList.contains('inspecting') ? '#garage-rims button' : '#garage-paint button';
        const paints = [...scope.querySelectorAll<HTMLButtonElement>(selector)].filter(isElementVisible);
        const index = paints.findIndex(el => el.getAttribute('aria-pressed') === 'true');
        if (index >= 0) {
          const paint = paints[(index + paints.length + (nav.nextPaint ? 1 : -1)) % paints.length]!;
          this.focusElement(paint);
          paint.click();
        }
        this.commands.suppressHeld();
        return true;
      }
      if (nav.start) {
        document.getElementById('garage-drive')?.click();
        this.commands.suppressHeld();
        return true;
      }
      if (nav.rightStickX || nav.rightStickY) {
        document.getElementById('garage-stage')?.dispatchEvent(new CustomEvent('garage-camera', {
          detail: [nav.rightStickX * SHOWROOM_STICK_SPEED * safeDt, -nav.rightStickY * safeDt],
        }));
      }
    }
    if (!dialogOpen && scopeId === 'result-overlay' && Math.abs(nav.rightStickX) > 0.01) {
      const showroom = document.getElementById('showroom');
      showroom?.dispatchEvent(new CustomEvent('showroom-rotate', {
        detail: nav.rightStickX * SHOWROOM_STICK_SPEED * safeDt,
      }));
    }
    if (Math.abs(nav.rightStickY) > 0.01) {
      const scroller = getScrollContainer(scope);
      if (scroller && scroller.scrollHeight > scroller.clientHeight + 1) {
        scroller.scrollTop += nav.rightStickY * SCROLL_STICK_SPEED * safeDt;
      }
    }

    // 弹窗切换标签页（LB / RB，仅切换当前确实位于 #menu 内的标签，避免抢走宽屏内嵌 #settings）。
    if (dialogOpen && scopeId === 'menu' && (nav.prevTab || nav.nextTab)) {
      const candidates: ('settings' | 'controls' | 'records')[] = this.commands.isHome()
        ? ['settings', 'controls', 'records']
        : ['settings', 'controls'];
      const panels = candidates.filter(p => scope.querySelector(`#${p}`));
      if (panels.length > 1) {
        const activeIdx = Math.max(0, panels.findIndex(p => !scope.querySelector<HTMLElement>(`#${p}`)?.hidden));
        const nextPanel = panels[(activeIdx + (nav.nextTab ? 1 : -1) + panels.length) % panels.length]!;
        this.commands.openMenuPanel(nextPanel);
      }
      this.commands.suppressHeld();
      return true;
    }

    // 回放模式专属：LT/RT 丝滑拖动进度条，LB/RB 跳转关键节点，X 循环倍速。
    if (!dialogOpen && scopeId === 'replay-bar') {
      const seekDelta = (nav.rt - nav.lt) * REPLAY_TRIGGER_SPEED * safeDt;
      if (Math.abs(seekDelta) > 0.0001) {
        this.scrubReplay(seekDelta);
      }
      if (nav.prevTab || nav.nextTab) {
        this.jumpReplayMarker(nav.nextTab ? 1 : -1);
        this.commands.suppressHeld();
        return true;
      }
      if (nav.x) {
        this.cycleSelect(document.getElementById('replay-rate') as HTMLSelectElement | null);
        this.commands.suppressHeld();
        return true;
      }
    }

    // 方向键：先处理回放滑块与 3D 展车的左右操作，否则执行空间焦点切换。
    if (nav.direction) {
      const active = document.activeElement instanceof HTMLElement && scope.contains(document.activeElement)
        ? document.activeElement
        : null;
      if (!active || !isElementVisible(active)) {
        this.focusElement(defaultTarget(scope));
      } else if (
        active.id === 'replay-seek' &&
        (nav.direction === 'left' || nav.direction === 'right')
      ) {
        this.scrubReplay(nav.direction === 'right' ? REPLAY_SEEK_STEP : -REPLAY_SEEK_STEP);
      } else if (
        active.id === 'showroom' &&
        (nav.direction === 'left' || nav.direction === 'right')
      ) {
        const delta = nav.direction === 'right' ? SHOWROOM_KEY_STEP : -SHOWROOM_KEY_STEP;
        active.dispatchEvent(new CustomEvent('showroom-rotate', { detail: delta }));
      } else if (active.id === 'garage-poke' && nav.direction === 'right') {
        this.focusElement(document.getElementById('garage-plus'));
      } else if (active.id === 'garage-plus' && nav.direction === 'left' &&
        scope.querySelector('#garage-poke:enabled')) {
        this.focusElement(document.getElementById('garage-poke'));
      } else {
        const next = findNextFocusable(active, getFocusable(scope), nav.direction);
        if (next) {
          this.focusElement(next);
          this.commands.feedback('click');
        }
      }
    }

    // 首页 LB/RB 快捷切换车型。
    if (!dialogOpen && scopeId === 'home' && (nav.prevTab || nav.nextTab)) {
      const buttons = [...scope.querySelectorAll<HTMLButtonElement>('[data-vehicle]')].filter(isElementVisible);
      if (buttons.length) {
        const currentIdx = Math.max(0, buttons.findIndex(b => b.getAttribute('aria-pressed') === 'true'));
        const step = nav.nextTab ? 1 : -1;
        buttons[(currentIdx + step + buttons.length) % buttons.length]!.click();
      }
    }

    // 首页快捷功能键：X 开关音乐、Y 打开设置。
    if (!dialogOpen && scopeId === 'home') {
      if (nav.x) {
        this.commands.toggleBgm();
        this.commands.suppressHeld();
        return true;
      }
      if (nav.view) {
        this.commands.openMenuPanel('settings');
        this.commands.suppressHeld();
        return true;
      }
    }

    // 暂停页快捷功能键：X 结束结算/练习、Y 返回首页/结算页。
    if (!dialogOpen && scopeId === 'pause-overlay') {
      if (nav.x) {
        this.commands.endDrive();
        this.commands.suppressHeld();
        return true;
      }
      if (nav.view) {
        document.getElementById('btn-home')?.click();
        this.commands.suppressHeld();
        return true;
      }
    }

    // 结算页快捷功能键：X 打开时间轴、Y 播放回放（仅按钮可见时触发）。
    if (!dialogOpen && scopeId === 'result-overlay') {
      if (nav.x) {
        const btn = document.getElementById('btn-timeline');
        if (btn && isElementVisible(btn)) this.commands.openTimeline();
        this.commands.suppressHeld();
        return true;
      }
      if (nav.view) {
        const btn = document.getElementById('btn-replay');
        if (btn && isElementVisible(btn)) this.commands.startReplay();
        this.commands.suppressHeld();
        return true;
      }
    }

    // A：确认 / 点击 / 勾选 / 循环下拉选项。
    if (nav.confirm) {
      const active = document.activeElement instanceof HTMLElement && scope.contains(document.activeElement)
        ? document.activeElement
        : null;
      const target = active && isElementVisible(active) ? active : defaultTarget(scope);
      if (target) {
        this.focusElement(target);
        if (target instanceof HTMLSelectElement) {
          this.cycleSelect(target);
        } else if (target.id === 'showroom' || target.id === 'garage-stage') {
          target.dispatchEvent(new Event('garage-poke'));
          this.commands.suppressHeld();
        } else if (target.id !== 'replay-seek') {
          target.click();
          this.commands.suppressHeld();
        }
      }
      return true;
    }

    // B：返回 / 关闭弹窗 / 恢复驾驶。
    if (nav.back) {
      if (scopeId === 'garage') {
        document.getElementById('garage-back')?.click();
        this.commands.suppressHeld();
        return true;
      }
      this.commands.feedback('back');
      if (dialogOpen) {
        (scope as HTMLDialogElement).close();
      } else if (scopeId === 'highlight') {
        this.commands.skipHighlight();
      } else if (scopeId === 'replay-bar') {
        this.commands.exitReplay();
      } else if (scopeId === 'pause-overlay') {
        this.commands.togglePause();
      } else if (scopeId === 'practice-result') {
        this.commands.exitPractice();
      } else if (scopeId === 'result-overlay') {
        this.commands.backHome();
      }
      this.commands.suppressHeld();
      return true;
    }

    // Menu/Start：各页面快捷主操作。
    if (nav.start && !dialogOpen) {
      if (scopeId === 'home') this.commands.startDrive();
      else if (scopeId === 'pause-overlay') this.commands.togglePause();
      else if (scopeId === 'highlight') this.commands.skipHighlight();
      else if (scopeId === 'replay-bar') this.commands.toggleReplay();
      else if (scopeId === 'result-overlay') this.commands.restart();
      else if (scopeId === 'practice-result') document.getElementById('btn-practice-again')?.click();
      else if (scopeId === 'error-overlay') document.getElementById('btn-retry-load')?.click();
      this.commands.suppressHeld();
      return true;
    }

    // 回放期间按 Y 切换跟车 / 驾驶舱视角。
    if (nav.view && !dialogOpen && scopeId === 'replay-bar') {
      this.commands.toggleView();
      this.commands.suppressHeld();
    }

    return true;
  }

  private scrubReplay(delta: number): void {
    const range = document.getElementById('replay-seek') as HTMLInputElement | null;
    if (!range) return;
    const next = Math.max(0, Math.min(1, (range.valueAsNumber || 0) + delta));
    range.value = String(next);
    range.dispatchEvent(new Event('input', { bubbles: true }));
  }

  private jumpReplayMarker(step: -1 | 1): void {
    // 窄屏会折叠标签，不依赖可见性或翻译后的秒数精度。
    const positions = [...document.querySelectorAll<HTMLButtonElement>('#replay-markers button[data-progress]')]
      .map(btn => ({btn, p:Number(btn.dataset.progress)}))
      .filter(item => Number.isFinite(item.p))
      .sort((a,b) => a.p-b.p);
    if (!positions.length) return;
    const range = document.getElementById('replay-seek') as HTMLInputElement | null;
    const current = range?.valueAsNumber || 0;
    const target = step > 0
      ? positions.find(item => item.p > current + 0.015) ?? positions[0]!
      : [...positions].reverse().find(item => item.p < current - 0.015) ?? positions[positions.length - 1]!;
    target.btn.click();
  }

  private cycleSelect(select: HTMLSelectElement | null): void {
    if (!select || select.options.length === 0) return;
    select.selectedIndex = (select.selectedIndex + 1) % select.options.length;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  private focusElement(el: HTMLElement | null): void {
    if (!el) return;
    el.focus({ preventScroll: true });
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
}
