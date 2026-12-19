import type { AppCommands, HudSnapshot, UIStore } from '../app/UIStore';
import type { I18n } from '../platform/i18n/I18n';
import { iconMarkup } from './icons';

import { element, ReviewScreens, segments } from './ReviewScreens';

export class GameHud {
  private readonly home = element('home');
  private readonly hud = document.querySelector<HTMLElement>('.hud-layer')!;
  private readonly pause = element('pause-overlay');
  private readonly menu = element('menu') as HTMLDialogElement;
  private readonly speed = element('hud-speed-val');
  private readonly distance = element('hud-dist-val');
  private readonly damage = element('hud-damage-val');
  private readonly view = element('view-btn-label');
  private readonly reviews: ReviewScreens;
  private readonly widePause = matchMedia('(min-width: 940px) and (min-height: 560px)');
  private readonly pointers = new Map<number, { button: HTMLElement; key: Parameters<AppCommands['setTouchButton']>[0] }>();

  constructor(store: UIStore, private readonly i18n: I18n, private readonly commands: AppCommands) {
    this.reviews = new ReviewScreens(i18n,commands);
    this.injectIcons();
    this.widePause.addEventListener('change', () => this.render(store.snapshot));
    for (const key of ['loadingTitle', 'loadingSub', 'errTitle', 'errRetry']) {
      document.querySelector<HTMLElement>('[data-i18n="' + key + '"]')!.textContent = i18n.t(key);
    }
    const click = (id: string, run: () => void) => element(id).addEventListener('click', run);
    click('btn-start', commands.startDrive);
    click('btn-pause', commands.togglePause);
    click('btn-resume', commands.togglePause);
    click('btn-home', () => store.snapshot.practiceOriginal ? commands.exitPractice() : commands.backHome());
    click('btn-end', commands.endDrive);
    click('touch-slowmo', commands.slowmo);
    for (const [id, key] of [['setting-warning', 'warning'], ['setting-distance', 'distanceHint'], ['setting-lane', 'laneAssist']] as const) {
      (element(id) as HTMLInputElement).addEventListener('change', e => commands.setAssist(key, (e.target as HTMLInputElement).checked));
    }
    (element('setting-slowmo') as HTMLSelectElement).addEventListener('change', e => commands.setSlowMode((e.target as HTMLSelectElement).value as 'auto' | 'manual' | 'off'));
    click('btn-view', commands.toggleView);
    click('btn-retry-load', commands.retryBoot);
    click('btn-close', () => this.menu.close());
    this.menu.addEventListener('close', () => this.render(store.snapshot));
    document.querySelectorAll('[data-language]').forEach(btn => btn.addEventListener('click', commands.toggleLanguage));
    document.querySelectorAll<HTMLElement>('[data-panel]').forEach(btn => {
      btn.addEventListener('click', () => {
        const panel = btn.dataset.panel!;
        this.menu.classList.toggle('records-menu', panel === 'records');
        element('menu-title').dataset.i18n = panel;
        element('menu-title').textContent = i18n.t(panel);
        this.menu.querySelectorAll('section').forEach(el => el.hidden = el.id !== panel);
        this.menu.showModal();
      });
    });
    this.bindTouchPedals();
    window.addEventListener('blur', () => this.resetPointers());
    i18n.onChange(() => this.render(store.snapshot));
    store.subscribe(snap => this.render(snap));
  }

  getMirrorElements() {
    return { left: element('mirror-left'), center: element('mirror-center'), right: element('mirror-right') };
  }

  private render(snap: HudSnapshot): void {
    element('loading-overlay').classList.toggle('hidden', !snap.loading);
    element('error-overlay').classList.toggle('hidden', !snap.errorModule);
    if (snap.loading) {
      element('loading-bar-fill').style.width = Math.round(snap.loadingProgress * 100) + '%';
      const status = this.i18n.t(snap.loadingStatus);
      element('loading-status').textContent = status === snap.loadingStatus ? '…' : status;
      return;
    }
    if (snap.errorModule) {
      element('error-body').textContent = this.i18n.t('errBody', { module: snap.errorModule });
      return;
    }

    if (snap.home && (this.home.hidden || this.home.inert)) {
      this.home.hidden = false;
      this.home.inert = false;
      this.home.classList.remove('leaving');
    } else if (!snap.home && !this.home.inert) {
      this.home.classList.add('leaving');
      this.home.inert = true;
      window.setTimeout(() => { if (this.home.inert) this.home.hidden = true; }, 280);
    }
    this.reviews.render(snap);
    this.hud.hidden = snap.home || (!!snap.result && !snap.replay);
    this.hud.classList.toggle('replaying',snap.replay);
    this.hud.inert = snap.paused || snap.replay;
    const inline = snap.paused && this.widePause.matches;
    const settings = element('settings');
    if (inline && settings.parentElement !== element('inline-settings') && !this.menu.open) {
      element('inline-settings').append(settings);
      settings.hidden = false;
    } else if (!inline && settings.parentElement === element('inline-settings')) {
      element('controls').before(settings);
      settings.hidden = true;
    }
    (element('setting-warning') as HTMLInputElement).checked = snap.warning;
    (element('setting-distance') as HTMLInputElement).checked = snap.distanceHint;
    (element('setting-lane') as HTMLInputElement).checked = snap.laneAssist;
    (element('setting-slowmo') as HTMLSelectElement).value = snap.slowMode;
    element('touch-slowmo').hidden = snap.slowMode !== 'manual' || snap.replay;
    const warning = !!snap.incident && snap.incident.outcome === 'active' && snap.warning && !snap.result;
    const risk = element('hazard-warning');
    risk.hidden = !warning;
    if (warning) {
      const event = snap.incident!;
      const side = event.direction;
      const key = event.type === 'fallingCargo' ? 'warnCargo' : event.type === 'suddenBrake' ?
        'warnBrake' : side === 'left' ? 'warnCutIn' : 'warnCutInRight';
      const message = (side === 'left' ? '◀  ' : side === 'right' ? '▶  ' : '▲  ') + this.i18n.t(key);
      if (risk.textContent !== message) risk.textContent = message;
    }
    element('practice-badge').hidden = !snap.practiceOriginal || !!snap.result;
    const slow = element('slowmo-state');
    slow.hidden = snap.slowRemaining <= 0 || snap.paused || !!snap.result;
    if (!slow.hidden) {
      element('slowmo-text').textContent = this.i18n.t('slowmoActive',{ scale: snap.timeScale.toFixed(2) });
      slow.style.setProperty('--remaining',snap.slowRemaining / 3 * 100 + '%');
    }
    const hint = element('distance-hint');
    hint.hidden = !snap.distanceHint || snap.gapMeters === null || !!snap.result;
    if (!hint.hidden) hint.textContent = this.i18n.t(snap.gapMeters! < Math.max(10, snap.speedKmh / 3.6 * 1.5) ? 'distDanger' : 'distSafe', { meters: Math.round(snap.gapMeters!) });
    this.pause.hidden = !snap.paused;
    if (snap.paused || snap.home || snap.result) this.resetPointers();
    element('fallback-banner').classList.toggle('visible', (!snap.glbLoaded || snap.modelMode === 'fallback') && !snap.paused && !snap.result);
    const cockpit = snap.cameraMode === 'cockpit';
    element('hud-speed-box').classList.toggle('is-hidden', cockpit);
    const update = (el: HTMLElement, text: string) => {
      if (el.textContent !== text) el.textContent = text;
    };
    update(this.view, this.i18n.t(cockpit ? 'view3rd' : 'view1st'));
    update(this.speed, String(snap.speedKmh));
    update(this.distance, snap.distanceKm.toFixed(2) + ' km');
    update(this.damage, snap.damagePct + '%');
    (document.querySelector('.hud-bar-fill') as HTMLElement).style.width = snap.damagePct + '%';
    this.damage.classList.toggle('negative', snap.damagePct > 0);
    if (snap.paused) {
      update(element('trip-km'), this.distance.textContent!);
      update(element('trip-biome'),this.i18n.t(segments[snap.biome]));
      update(element('trip-damage'),snap.damagePct + '%');
      update(element('trip-avoided'),String(snap.avoidedCount));
      update(element('btn-home'),this.i18n.t(snap.practiceOriginal ? 'backResult' : 'backHome'));
      update(element('btn-end'),this.i18n.t(snap.practiceOriginal ? 'endPractice' : 'endDrive'));
    }
  }

  private resetPointers(): void {
    for (const {button, key} of this.pointers.values()) {
      button.classList.remove('is-pressed');
      this.commands.setTouchButton(key,false);
    }
    this.pointers.clear();
  }

  private bindTouchPedals(): void {
    const map: Array<{ id: string; key: 'left' | 'right' | 'throttle' | 'brake' }> = [
      { id: '#touch-left', key: 'left' },
      { id: '#touch-right', key: 'right' },
      { id: '#touch-brake', key: 'brake' },
      { id: '#touch-gas', key: 'throttle' },
    ];

    const controls = map.map(item => ({ key: item.key, button: document.querySelector<HTMLElement>(item.id)! }));
    const release = (e: PointerEvent) => {
      const held = this.pointers.get(e.pointerId);
      if (!held) return;
      this.pointers.delete(e.pointerId);
      if ([...this.pointers.values()].includes(held)) return;
      held.button.classList.remove('is-pressed');
      this.commands.setTouchButton(held.key, false);
    };
    const press = (e: PointerEvent, item: typeof controls[number]) => {
      this.pointers.set(e.pointerId, item);
      item.button.classList.add('is-pressed');
      this.commands.setTouchButton(item.key, true);
    };
    for (const control of controls) {
      const btn = control.button;
      // 指针事件负责驾驶。手指抬起时原按钮可能已被特写或结算替换，
      // 禁止浏览器再向同一坐标合成一次点击，避免误跳过特写或重开。
      btn.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        press(e,control);
      });
      // 捕获原指针，在两枚方向键之间滑动时保留另一根手指的踏板输入。
      btn.addEventListener('pointermove', e => {
        const held = this.pointers.get(e.pointerId);
        if (!held || (held.key !== 'left' && held.key !== 'right')) return;
        const other = controls.find(c => c.key === (held.key === 'left' ? 'right' : 'left'))!;
        if (!other.button.contains(document.elementFromPoint(e.clientX,e.clientY))) return;
        release(e);
        press(e,other);
      });
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
    }
  }

  private injectIcons(): void {
    document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
      const key = el.dataset.icon as Parameters<typeof iconMarkup>[0] | undefined;
      if (key) {
        el.innerHTML = iconMarkup(key);
      }
    });
  }
}
