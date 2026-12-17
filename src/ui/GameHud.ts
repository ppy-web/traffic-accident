import type { AppCommands, HudSnapshot, UIStore } from '../app/UIStore';
import type { I18n } from '../platform/i18n/I18n';
import { iconMarkup } from './icons';

function element(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(id);
  return node;
}

export class GameHud {
  private readonly home = element('home');
  private readonly hud = document.querySelector<HTMLElement>('.hud-layer')!;
  private readonly pause = element('pause-overlay');
  private readonly menu = element('menu') as HTMLDialogElement;
  private readonly speed = element('hud-speed-val');
  private readonly distance = element('hud-dist-val');
  private readonly damage = element('hud-damage-val');
  private readonly view = element('view-btn-label');
  private warnedIncident: string | null = null;
  private audio: AudioContext | null = null;
  private readonly pointers = new Map<number, HTMLElement>();

  constructor(store: UIStore, private readonly i18n: I18n, private readonly commands: AppCommands) {
    this.injectIcons();
    for (const key of ['loadingTitle', 'errTitle', 'errRetry']) {
      document.querySelector<HTMLElement>('[data-i18n="' + key + '"]')!.textContent = i18n.t(key);
    }
    const click = (id: string, run: () => void) => element(id).addEventListener('click', run);
    click('btn-start', () => { this.initAudio(); commands.startDrive(); });
    click('btn-pause', commands.togglePause);
    click('btn-resume', commands.togglePause);
    click('btn-home', commands.backHome);
    click('btn-end', commands.endDrive);
    click('btn-restart', commands.restart);
    click('btn-result-home', commands.backHome);
    click('btn-replay', commands.startReplay);
    click('btn-replay-exit', commands.exitReplay);
    click('btn-replay-view', commands.toggleView);
    click('btn-replay-play', commands.toggleReplay);
    click('touch-slowmo', commands.slowmo);
    (element('replay-seek') as HTMLInputElement).addEventListener('input', e => commands.seekReplay(Number((e.target as HTMLInputElement).value)));
    for (const [id, key] of [['setting-warning', 'warning'], ['setting-distance', 'distanceHint'], ['setting-lane', 'laneAssist']] as const) {
      (element(id) as HTMLInputElement).addEventListener('change', e => commands.setAssist(key, (e.target as HTMLInputElement).checked));
    }
    (element('setting-slowmo') as HTMLSelectElement).addEventListener('change', e => commands.setSlowMode((e.target as HTMLSelectElement).value as 'auto' | 'manual' | 'off'));
    click('btn-view', commands.toggleView);
    click('btn-retry-load', commands.retryBoot);
    click('btn-close', () => this.menu.close());
    document.querySelectorAll('[data-language]').forEach(btn => btn.addEventListener('click', commands.toggleLanguage));
    document.querySelectorAll<HTMLElement>('[data-panel]').forEach(btn => {
      btn.addEventListener('click', () => {
        const panel = btn.dataset.panel!;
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
    this.hud.hidden = snap.home || (!!snap.result && !snap.replay);
    this.hud.inert = snap.paused || snap.replay;
    element('result-overlay').hidden = !snap.result || snap.replay;
    element('replay-bar').hidden = !snap.replay;
    (element('setting-warning') as HTMLInputElement).checked = snap.warning;
    (element('setting-distance') as HTMLInputElement).checked = snap.distanceHint;
    (element('setting-lane') as HTMLInputElement).checked = snap.laneAssist;
    (element('setting-slowmo') as HTMLSelectElement).value = snap.slowMode;
    element('touch-slowmo').hidden = snap.slowMode !== 'manual' || snap.replay;
    const warning = !!snap.incident && snap.incident.outcome === 'active' && snap.warning && !snap.result;
    element('hazard-warning').hidden = !warning;
    if (!snap.incident) this.warnedIncident = null;
    if (warning && this.warnedIncident !== snap.incident?.id) { this.warnedIncident = snap.incident!.id; this.playWarning(); }
    const hint = element('distance-hint');
    hint.hidden = !snap.distanceHint || snap.gapMeters === null || !!snap.result;
    if (!hint.hidden) hint.textContent = this.i18n.t(snap.gapMeters! < Math.max(10, snap.speedKmh / 3.6 * 1.5) ? 'distDanger' : 'distSafe', { meters: Math.round(snap.gapMeters!) });
    (element('replay-seek') as HTMLInputElement).value = String(snap.replayProgress);
    element('replay-time').textContent = snap.replaySeconds.toFixed(1) + ' s';
    element('btn-replay-play').textContent = this.i18n.t(snap.replayPlaying ? 'pause' : 'continueDriving');
    this.renderResult(snap);
    this.pause.hidden = !snap.paused;
    if (snap.paused || snap.home) this.resetPointers();
    element('fallback-banner').classList.toggle('visible', snap.modelMode === 'fallback' && !snap.paused);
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
    if (snap.paused) update(element('trip-km'), this.distance.textContent!);
  }

  private initAudio(): void {
    try { this.audio ??= new AudioContext(); void this.audio.resume(); } catch { /* visual warning remains available */ }
  }

  private playWarning(): void {
    if (!this.audio || this.audio.state !== 'running') return;
    const osc = this.audio.createOscillator();
    const gain = this.audio.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.08, this.audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.audio.currentTime + 0.18);
    osc.connect(gain).connect(this.audio.destination);
    osc.start(); osc.stop(this.audio.currentTime + 0.18);
  }

  private renderResult(snap: HudSnapshot): void {
    const result = snap.result;
    if (!result) return;
    const scored = result.score !== null;
    element('result-title').textContent = this.i18n.t(scored ? 'resultTitle' : 'resultUnscoredTitle');
    element('result-distance').textContent = (result.distanceMeters / 1000).toFixed(2) + ' km';
    element('result-damage').textContent = Math.round(result.damagePct) + '%';
    element('result-scored').hidden = !scored;
    element('result-unscored').hidden = scored;
    element('btn-replay').hidden = !result.incident;
    if (!scored) return;
    const score = result.score!;
    const grade = score >= 95 ? 'S' : score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : 'D';
    element('result-score').textContent = String(score);
    element('result-grade').textContent = grade + ' · ' + this.i18n.t('grade' + grade);
    const keys = ['scoreCar', 'scoreOccupant', 'scoreOthers', 'scoreReaction', 'scoreManeuver'];
    element('result-components').replaceChildren(...keys.map((key, index) => {
      const row = document.createElement('div');
      row.className = 'result-component';
      const label = document.createElement('span'); label.textContent = this.i18n.t(key);
      const value = document.createElement('strong'); value.textContent = result.components[index]!.toFixed(1);
      row.append(label, value); return row;
    }));
    const event = result.incident;
    element('result-incident').textContent = event ? this.i18n.t('incA') + ' · ' + this.i18n.t(event.outcome === 'avoided' ? 'outcomeAvoided' : event.outcome === 'collision' ? (result.reason === 'normal' ? 'outcomeMinor' : 'outcomeSevere') : 'outcomeInterrupted') +
      (event.firstInput === null ? '' : ' · ' + (event.firstInput - event.start).toFixed(1) + ' s') : '';
  }

  private resetPointers(): void {
    for (const btn of this.pointers.values()) btn.classList.remove('is-pressed');
    this.pointers.clear();
  }

  private bindTouchPedals(): void {
    const map: Array<{ id: string; key: 'left' | 'right' | 'throttle' | 'brake' }> = [
      { id: '#touch-left', key: 'left' },
      { id: '#touch-right', key: 'right' },
      { id: '#touch-brake', key: 'brake' },
      { id: '#touch-gas', key: 'throttle' },
    ];

    for (const item of map) {
      const btn = document.querySelector<HTMLElement>(item.id);
      if (!btn) continue;

      const setPressed = (pressed: boolean) => {
        btn.classList.toggle('is-pressed', pressed);
        this.commands.setTouchButton(item.key, pressed);
      };

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, btn);
        setPressed(true);
      });
      const release = (e: PointerEvent) => {
        if (!this.pointers.delete(e.pointerId)) return;
        if (![...this.pointers.values()].includes(btn)) setPressed(false);
      };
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
