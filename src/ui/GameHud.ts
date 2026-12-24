import { PLAYER_VEHICLES, WRONG_WAY_LIMIT_METERS, type AppCommands, type HudSnapshot, type PlayerVehicle, type UIStore } from '../app/UIStore';
import type { I18n } from '../platform/i18n/I18n';
import { JudgeHud } from './JudgeHud';
import { iconMarkup } from './icons';

import type { GamepadScreenKey } from '../platform/input/GamepadUiNavigator';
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
  private readonly judge: JudgeHud;
  private readonly reviews: ReviewScreens;
  private readonly widePause = matchMedia('(min-width: 940px) and (min-height: 560px)');
  private readonly pointers = new Map<number, { button: HTMLElement; key: Parameters<AppCommands['setTouchButton']>[0] }>();
  private readonly vehicleButtons = document.querySelectorAll<HTMLButtonElement>('[data-vehicle]');
  private pickerLocale = '';
  private picked?: PlayerVehicle;
  private lastToastId = 0;
  private gamepadConnected = false;
  private gamepadScreen: GamepadScreenKey | null = 'home';
  private gamepadPromptKey = '';
  private gamepadToastTimer = 0;
  private lastStoreSnap: HudSnapshot;

  constructor(store: UIStore, private readonly i18n: I18n, private readonly commands: AppCommands) {
    this.lastStoreSnap = store.snapshot;
    this.judge = new JudgeHud(i18n, commands);
    this.reviews = new ReviewScreens(i18n,commands);
    this.injectIcons();
    this.widePause.addEventListener('change', () => this.render(store.snapshot));
    for (const key of ['loadingTitle', 'loadingSub', 'errTitle', 'errRetry']) {
      document.querySelector<HTMLElement>('[data-i18n="' + key + '"]')!.textContent = i18n.t(key);
    }
    const click = (id: string, run: () => void) => element(id).addEventListener('click', run);
    click('btn-start', commands.startDrive);
    this.vehicleButtons.forEach(button => {
      button.addEventListener('click', () => commands.setVehicle(button.dataset.vehicle as PlayerVehicle));
    });
    click('btn-bgm', () => commands.setAssist('bgm', !store.snapshot.bgm));
    click('btn-pause', commands.togglePause);
    click('btn-recover', commands.recoverVehicle);
    click('btn-siren', commands.toggleSiren);
    click('btn-resume', commands.togglePause);
    click('btn-home', () => store.snapshot.practiceOriginal ? commands.exitPractice() : commands.backHome());
    click('btn-end', commands.endDrive);
    click('touch-slowmo', commands.slowmo);
    for (const [id, key] of [
      ['setting-warning', 'warning'],
      ['setting-distance', 'distanceHint'],
      ['setting-lane', 'laneAssist'],
      ['setting-reduced-motion', 'reducedMotion'],
      ['setting-bgm', 'bgm'],
    ] as const) {
      (element(id) as HTMLInputElement).addEventListener('change', e => commands.setAssist(key, (e.target as HTMLInputElement).checked));
    }
    (element('setting-slowmo') as HTMLSelectElement).addEventListener('change', e => commands.setSlowMode((e.target as HTMLSelectElement).value as 'auto' | 'manual' | 'off'));
    click('btn-view', commands.toggleView);
    click('btn-retry-load', commands.retryBoot);
    click('btn-close', () => this.menu.close());
    this.menu.addEventListener('close', () => {
      this.syncPromptBarHost();
      this.render(store.snapshot);
    });
    document.querySelectorAll('[data-language]').forEach(btn => btn.addEventListener('click', commands.toggleLanguage));
    document.querySelectorAll<HTMLElement>('[data-panel]').forEach(btn => {
      btn.addEventListener('click', () => this.openMenuPanel(btn.dataset.panel as 'settings' | 'controls' | 'records'));
    });
    this.bindTouchPedals();
    window.addEventListener('blur', () => this.resetPointers());
    i18n.onChange(() => {
      this.renderGamepadPrompts();
      this.render(store.snapshot);
    });
    store.subscribe(snap => {
      this.lastStoreSnap = snap;
      this.render(snap);
    });
  }

  openMenuPanel(panel: 'settings' | 'controls' | 'records'): void {
    this.menu.classList.toggle('records-menu', panel === 'records');
    const title = element('menu-title');
    title.dataset.i18n = panel;
    title.textContent = this.i18n.t(panel);
    this.menu.querySelectorAll('section').forEach(el => el.hidden = el.id !== panel);
    if (!this.menu.open) this.menu.showModal();
    this.syncPromptBarHost();
    this.renderGamepadPrompts();
  }

  openTimeline(): void {
    const timeline = element('timeline') as HTMLDialogElement;
    if (!timeline.open) timeline.showModal();
    this.syncPromptBarHost();
    this.renderGamepadPrompts();
  }

  getMirrorElements() {
    return { left: element('mirror-left'), center: element('mirror-center'), right: element('mirror-right') };
  }

  setGamepadConnected(connected: boolean, _id = ''): void {
    this.gamepadConnected = connected;
    element('gamepad-controls').hidden = !connected;
    if (!connected) {
      this.syncPromptBarHost(true);
      element('gamepad-prompt-bar').replaceChildren();
    } else {
      this.renderGamepadPrompts();
    }
    this.renderVehiclePicker(this.lastStoreSnap.vehicle);
    this.render(this.lastStoreSnap);
  }

  setGamepadScreen(screen: GamepadScreenKey | null): void {
    this.gamepadScreen = screen;
    this.syncPromptBarHost();
    this.renderGamepadPrompts();
  }

  showGamepadToast(connected: boolean, rawId: string): void {
    const toast = element('gamepad-toast');
    const shortName = rawId.replace(/\s*\(.*?\)\s*/g, '').trim() || this.i18n.t('controlsGamepad');
    toast.textContent = connected
      ? this.i18n.t('gamepadConnected', { name: shortName })
      : this.i18n.t('gamepadDisconnected');
    toast.dataset.state = connected ? 'connected' : 'disconnected';
    toast.hidden = false;
    toast.classList.remove('is-leaving');
    window.clearTimeout(this.gamepadToastTimer);
    this.gamepadToastTimer = window.setTimeout(() => {
      toast.classList.add('is-leaving');
      this.gamepadToastTimer = window.setTimeout(() => { toast.hidden = true; }, 260);
    }, connected ? 2800 : 2200);
  }

  /** 对话框位于浏览器 top layer，打开时将提示条移入弹窗内避免被遮罩压暗。 */
  private syncPromptBarHost(forceApp = false): void {
    const bar = element('gamepad-prompt-bar');
    if (forceApp) {
      element('app').append(bar);
      return;
    }
    const openDialogs = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')];
    const host = openDialogs.length ? openDialogs[openDialogs.length - 1]! : element('app');
    if (bar.parentElement !== host) host.append(bar);
  }

  private renderGamepadPrompts(): void {
    const bar = element('gamepad-prompt-bar');
    if (!this.gamepadConnected) {
      this.gamepadPromptKey = '';
      bar.replaceChildren();
      return;
    }
    const s = this.lastStoreSnap;
    const screen = this.gamepadScreen;
    const canCycleTabs = s.home || !!document.querySelector('#menu #settings');
    const cacheKey = [
      this.i18n.current,
      screen ?? '',
      s.slowMode,
      s.vehicle,
      canCycleTabs ? 1 : 0,
      s.result?.incidents.length ? 1 : 0,
      s.result?.replayAvailable ? 1 : 0,
    ].join('|');
    if (cacheKey === this.gamepadPromptKey) return;
    this.gamepadPromptKey = cacheKey;
    bar.dataset.screen = screen ?? '';
    const t = (key: string) => this.i18n.t(key);
    const items: [string, string][] = [];
    if (screen === 'home') {
      items.push(['LS / ✚', 'padHintMove'], ['A', 'padHintConfirm'], ['LB / RB', 'padHintVehicle'],
        ['X', 'padHintBgm'], ['Y', 'padHintSettings'], ['View', 'padHintLang'], ['Menu', 'padHintStart']);
    } else if (screen === 'drive') {
      items.push(['RT', 'padHintGas'], ['LT', 'padHintBrake'], ['LS', 'padHintSteer'],
        ['A', 'padHintBoost'], ['LB', 'cycleItem'], ['RB', 'useItem']);
      if (s.slowMode === 'manual') items.push(['X', 'padHintSlowmo']);
      if (s.vehicle === 'police') items.push(['B', 'padHintSiren']);
      items.push(['R3', 'padHintBgm']);
    } else if (screen === 'pause') {
      items.push(['LS / ✚', 'padHintMove'], ['A', 'padHintConfirm'], ['B / Menu', 'padHintResume'],
        ['X', 'padHintEnd'], ['Y', 'padHintHome'], ['View', 'padHintLang']);
    } else if (screen === 'menu:settings' || screen === 'menu:controls' || screen === 'menu:records') {
      if (canCycleTabs) items.push(['LB / RB', 'padHintTabs']);
      items.push(['LS / ✚', 'padHintMove'], ['A', 'padHintConfirm'], ['RS', 'padHintScroll'],
        ['View', 'padHintLang'], ['B', 'padHintBack']);
    } else if (screen === 'result') {
      items.push(['RS', 'padHintRotate'], ['RS ↕', 'padHintScroll']);
      if (s.result?.incidents.length) items.push(['X', 'padHintTimeline']);
      if (s.result?.replayAvailable) items.push(['Y', 'padHintReplay']);
      items.push(['View', 'padHintLang'], ['B', 'padHintHome'], ['Menu', 'padHintRestart']);
    } else if (screen === 'timeline') {
      items.push(['LS / ✚', 'padHintMove'], ['RS ↕', 'padHintScroll'], ['A', 'padHintConfirm'],
        ['View', 'padHintLang'], ['B', 'padHintBack']);
    } else if (screen === 'replay') {
      items.push(['LT / RT', 'padHintScrub'], ['LB / RB', 'padHintMarkers'], ['X', 'padHintRate'],
        ['Y', 'padHintView'], ['Menu', 'padHintPlay'], ['View', 'padHintLang'], ['B', 'padHintBack']);
    } else if (screen === 'practice-result') {
      items.push(['A / Menu', 'padHintTryAgain'], ['View', 'padHintLang'], ['B', 'padHintBack']);
    } else if (screen === 'highlight') {
      items.push(['A / B / Menu', 'padHintSkip']);
    } else if (screen === 'error') {
      items.push(['A / Menu', 'padHintTryAgain']);
    }
    const nodes = items.map(([keys, labelKey]) => {
      const item = document.createElement('span');
      item.className = 'pad-prompt';
      const kbd = document.createElement('kbd');
      kbd.textContent = keys;
      const text = document.createElement('span');
      text.textContent = t(labelKey);
      item.append(kbd, text);
      return item;
    });
    bar.replaceChildren(...nodes);
  }

  private renderVehiclePicker(id: PlayerVehicle): void {
    if (this.picked === id && this.pickerLocale === this.i18n.current) return;
    this.picked = id;
    this.pickerLocale = this.i18n.current;
    const spec = PLAYER_VEHICLES[id];
    const info = element('vehicle-info');
    const hint = this.i18n.t('vehicleHint_' + id, {
      speed: spec.maxSpeedKmh, sway: spec.swayAboveKmh ?? 0,
    });
    this.vehicleButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.vehicle === id)));
    info.textContent = hint;
    info.classList.toggle('challenge', !!spec.fragileBrakes);
    element('key-drive').textContent = this.i18n.t(spec.fragileBrakes ? 'keyAccelerate' : 'keyThrottle');
    element('key-stop').textContent = this.i18n.t(spec.fragileBrakes ? 'keyBrakeFailure' : 'keyReverse');
    const hideSirenKey = id !== 'police';
    element('key-siren-dt').hidden = hideSirenKey;
    element('key-siren-dd').hidden = hideSirenKey;
    element('pad-drive').textContent = this.i18n.t(spec.fragileBrakes ? 'keyAccelerate' : 'keyThrottle');
    element('pad-stop').textContent = this.i18n.t(spec.fragileBrakes ? 'keyBrakeFailure' : 'keyReverse');
    element('touch-tip').textContent = this.i18n.t(spec.fragileBrakes ? 'challengeTip' : 'mobileTip', {
      sway: spec.swayAboveKmh ?? 0,
    });
    element('traffic-rules').textContent = this.i18n.t('trafficRules', { limit: WRONG_WAY_LIMIT_METERS / 1000 });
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
    this.renderVehiclePicker(snap.vehicle);
    this.reviews.render(snap);
    this.judge.render(snap);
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
    (element('setting-reduced-motion') as HTMLInputElement).checked = snap.reducedMotion;
    (element('setting-bgm') as HTMLInputElement).checked = snap.bgm;
    (element('setting-slowmo') as HTMLSelectElement).value = snap.slowMode;
    const bgmLabel = element('bgm-pill-label');
    const bgmText = this.i18n.t(snap.bgm ? 'bgmOn' : 'bgmOff');
    if (bgmLabel.textContent !== bgmText) bgmLabel.textContent = bgmText;
    element('btn-bgm').classList.toggle('is-on', snap.bgm);
    element('touch-slowmo').hidden = snap.slowMode !== 'manual' || snap.replay;
    const alert = element('driving-alert');
    const wrongWay = snap.wrongWayMeters >= 1;
    const flipped = snap.flipped && !snap.replay;
    const faultDanger = snap.tireBlowout || snap.nailPunctured || snap.skidding;
    const danger = wrongWay || flipped || faultDanger || snap.brakeFailed;
    element('btn-recover').classList.toggle('is-alert', flipped && !snap.home && !snap.paused && !snap.result);
    const sirenBtn = element('btn-siren');
    sirenBtn.hidden = snap.vehicle !== 'police' || snap.replay;
    sirenBtn.classList.toggle('is-on', snap.policeSiren);
    sirenBtn.setAttribute('aria-pressed', String(snap.policeSiren));
    const sirenLabel = element('siren-btn-label');
    const sirenText = this.i18n.t(snap.policeSiren ? 'sirenOn' : 'sirenOff');
    if (sirenLabel.textContent !== sirenText) sirenLabel.textContent = sirenText;

    const activePolice = !snap.home && !snap.paused && !snap.result && !snap.replay && !snap.highlight;
    const policeStatus = activePolice ? snap.policeAlert.status : 'none';
    const atmo = element('police-atmosphere');
    if (atmo.dataset.mode !== policeStatus) atmo.dataset.mode = policeStatus;
    atmo.classList.toggle('reduced', snap.reducedMotion);
    element('police-wanted').hidden = policeStatus !== 'wanted';
    element('arrest-overlay').hidden = policeStatus !== 'arrested';

    element('hud-brake-warn').hidden = !snap.brakeFailed || snap.home || (!!snap.result && !snap.replay);
    element('mirror-center').classList.toggle(
      'is-danger',
      !snap.home && !snap.result && (snap.rearTruckHonking || snap.activeIncidents.some(i => i.type === 'rearTruck')),
    );

    // I 险情：进隧道暗适应黑洞效应与出隧道强光闪眼慢慢恢复
    const veil = element('vision-adapt');
    const showVeil = !snap.home && (!snap.result || snap.replay) && !snap.highlight;
    if (showVeil && snap.glareAdapt > 0.015) {
      veil.style.background = 'radial-gradient(circle at 50% 42%, #ffffff 0%, #fff6dd 65%, #ffecc4 100%)';
      veil.style.opacity = String(Math.min(0.92, snap.glareAdapt * 0.92));
    } else if (showVeil && snap.darkAdapt > 0.015) {
      veil.style.background = 'radial-gradient(circle at 50% 48%, rgba(8, 12, 16, 0.86) 0%, rgba(4, 7, 10, 0.96) 100%)';
      veil.style.opacity = String(Math.min(0.84, snap.darkAdapt * 0.84));
    } else {
      veil.style.opacity = '0';
    }

    alert.hidden = !danger || snap.home || !!snap.result && !snap.replay;
    if (!alert.hidden) {
      const remaining = Math.max(0, WRONG_WAY_LIMIT_METERS - snap.wrongWayMeters);
      const text = wrongWay
        ? this.i18n.t(remaining >= 1000 ? 'wrongWayAlertKm' : 'wrongWayAlert', {
          remaining: remaining >= 1000 ? (Math.ceil(remaining / 10) / 100).toFixed(2) : remaining,
        })
        : flipped
          ? this.i18n.t(this.gamepadConnected ? 'flippedAlertPad' : 'flippedAlert')
          : snap.tireBlowout
            ? this.i18n.t('tireBlowoutAlert')
            : snap.nailPunctured
              ? this.i18n.t('nailPuncturedAlert')
              : snap.skidding
                ? this.i18n.t(
                  snap.skidKind === 'banana' ? 'skidBananaAlert'
                    : snap.skidKind === 'snow' ? 'skidSnowAlert' : 'skidPuddleAlert',
                )
                : this.i18n.t('brakeFailure');
      if (alert.textContent !== text) alert.textContent = text;
    }
    element('reverse-gear').hidden = !snap.reversing;
    const brakeLabel = element('brake-label');
    const pedal = this.i18n.t(snap.brakeFailed ? 'brokenBtn' : snap.reversing ? 'reverseBtn' : 'brakeBtn');
    if (brakeLabel.textContent !== pedal) brakeLabel.textContent = pedal;
    element('touch-brake').classList.toggle('broken', snap.brakeFailed);

    const activeList = snap.activeIncidents.length
      ? snap.activeIncidents.filter(i => i.outcome === 'active')
      : (snap.incident?.outcome === 'active' ? [snap.incident] : []);
    const showWarning = !wrongWay && activeList.length > 0 && snap.warning && !snap.result;
    const risk = element('hazard-warning');
    const risk2 = element('hazard-warning-secondary');
    risk.hidden = !showWarning;
    risk2.hidden = !(showWarning && activeList.length > 1);
    const formatWarning = (event: HudSnapshot['activeIncidents'][number], dualPrefix = false) => {
      const side = event.direction;
      const key =
        event.type === 'fallingCargo' ? 'warnCargo' :
        event.type === 'suddenBrake' ? 'warnBrake' :
        event.type === 'etrikeSwerve' ? 'warnEtrike' :
        event.type === 'ebikeWeave' ? 'warnEbike' :
        event.type === 'wrongWay' ? 'warnWrongWay' :
        event.type === 'reversingCar' ? 'warnReversing' :
        event.type === 'nailBlowout' ? 'warnNails' :
        event.type === 'slowBlockade' ? 'warnBlockade' :
        event.type === 'tunnelAccident' ? (event.tunnelPhase === 'exit' ? 'warnTunnelExit' : 'warnTunnelEnter') :
        event.type === 'rearTruck' ? 'warnRearTruck' :
        event.type === 'slipperySkid' ? (
          event.hazardKind === 'banana' ? 'warnSlipBanana' :
          event.hazardKind === 'snow' ? 'warnSlipSnow' : 'warnSlipPuddle'
        ) :
        side === 'left' ? 'warnCutIn' : 'warnCutInRight';
      const arrow = side === 'left' ? '◀  ' : side === 'right' ? '▶  ' : side === 'rear' ? '▼  ' : '▲  ';
      const prefix = dualPrefix ? this.i18n.t('dualHazardTag') + ' · ' : '';
      return arrow + prefix + this.i18n.t(key);
    };
    if (showWarning) {
      const msg1 = formatWarning(activeList[0]!);
      if (risk.textContent !== msg1) risk.textContent = msg1;
      if (activeList.length > 1) {
        const msg2 = formatWarning(activeList[1]!, true);
        if (risk2.textContent !== msg2) risk2.textContent = msg2;
      }
    }

    // 地平线风格大号夺目奖励浮层与实时速度倍率条（仅极速狂飙模式活跃驾驶时显示）
    const popup = snap.arcade.popup;
    const showToast = !danger && snap.gameMode === 'arcade' && !snap.home && !snap.paused && !snap.result &&
      !!popup && snap.simTime - popup.at >= 0 && snap.simTime - popup.at < 2.4;
    const toast = element('arcade-toast');
    toast.hidden = !showToast;
    if (showToast && popup) {
      toast.dataset.tone = popup.tone;
      const comboSuffix = popup.combo > 1 ? `  ×${popup.combo}` : '';
      const text = `${this.i18n.t(popup.key)}  ${popup.points > 0 ? '+' : ''}${popup.points}${comboSuffix}`;
      if (toast.textContent !== text) toast.textContent = text;
      if (popup.id !== this.lastToastId) {
        this.lastToastId = popup.id;
        toast.classList.remove('pop');
        void toast.offsetWidth;
        toast.classList.add('pop');
      }
    }
    const strip = element('arcade-strip');
    const showStrip = snap.gameMode === 'arcade' && !snap.home && !snap.replay;
    strip.hidden = !showStrip;
    if (showStrip) {
      const multText = snap.arcade.combo > 1
        ? `${snap.arcade.speedMult.toFixed(1)}× · C${snap.arcade.combo}`
        : `${snap.arcade.speedMult.toFixed(1)}×`;
      const ptsText = snap.arcade.funScore.toLocaleString();
      if (element('arcade-mult').textContent !== multText) element('arcade-mult').textContent = multText;
      if (element('arcade-pts').textContent !== ptsText) element('arcade-pts').textContent = ptsText;
    }
    element('practice-badge').hidden = !snap.practiceOriginal || !!snap.result;
    const slow = element('slowmo-state');
    slow.hidden = snap.slowRemaining <= 0 || snap.paused || !!snap.result;
    if (!slow.hidden) {
      element('slowmo-text').textContent = this.i18n.t('slowmoActive',{ scale: snap.timeScale.toFixed(2) });
      slow.style.setProperty('--remaining',snap.slowRemaining / 3 * 100 + '%');
    }
    const hint = element('distance-hint');
    hint.hidden = danger || snap.reversing || !snap.distanceHint || snap.gapMeters === null || !!snap.result;
    if (!hint.hidden) hint.textContent = this.i18n.t(snap.gapMeters! < Math.max(10, snap.speedKmh / 3.6 * 1.5) ? 'distDanger' : 'distSafe', { meters: Math.round(snap.gapMeters!) });
    this.pause.hidden = !snap.paused;
    if (snap.paused || snap.home || snap.result) this.resetPointers();
    element('fallback-banner').classList.toggle('visible', (!snap.glbLoaded || snap.modelMode === 'fallback') && !snap.paused && !snap.result);
    const cockpit = snap.cameraMode === 'cockpit';
    const speedBox = element('hud-speed-box');
    speedBox.classList.toggle('is-hidden', cockpit);
    speedBox.classList.toggle('speed-fast', snap.speedKmh >= 160 && snap.speedKmh < 200);
    speedBox.classList.toggle('speed-super', snap.speedKmh >= 200 && snap.speedKmh < 240);
    speedBox.classList.toggle('speed-max', snap.speedKmh >= 240);
    speedBox.classList.toggle('brake-failed', snap.brakeFailed);
    const update = (el: HTMLElement, text: string) => {
      if (el.textContent !== text) el.textContent = text;
    };
    update(this.view, this.i18n.t(cockpit ? 'view3rd' : 'view1st'));
    update(this.speed, String(snap.speedKmh));
    update(this.distance, snap.distanceKm.toFixed(2) + ' km');
    update(this.damage, snap.damagePct + '%');
    (document.querySelector('.hud-bar-fill') as HTMLElement).style.width = snap.damagePct + '%';
    this.damage.classList.toggle('negative', snap.damagePct > 0);
    document.querySelector('.hud-damage-box')?.classList.toggle('damage-critical', snap.damagePct >= 80 && snap.damagePct < 100);
    if (snap.paused) {
      update(element('trip-km'), this.distance.textContent!);
      update(element('trip-biome'),this.i18n.t(segments[snap.biome]));
      const funWrap = element('trip-fun-wrap');
      funWrap.hidden = snap.gameMode !== 'arcade';
      if (!funWrap.hidden) update(element('trip-fun'), snap.arcade.funScore.toLocaleString());
      update(element('trip-damage'),snap.damagePct + '%');
      update(element('trip-avoided'),String(snap.avoidedCount));
      update(element('btn-home-label'),this.i18n.t(snap.practiceOriginal ? 'backResult' : 'backHome'));
      update(element('btn-end-label'),this.i18n.t(snap.practiceOriginal ? 'endPractice' : 'endDrive'));
    }
    const showroomCaption = document.getElementById('drag-caption');
    if (showroomCaption && snap.result) {
      const key = this.gamepadConnected ? 'drag360Pad' : (snap.result.damagePct > 0 ? 'drag360' : 'drag360Clean');
      update(showroomCaption, this.i18n.t(key));
    }
    if (this.gamepadConnected) this.renderGamepadPrompts();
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
