import {
  ARCADE_DAMAGE_LIMIT, nextExit, PLAYER_VEHICLES, wreckReserve, WRONG_WAY_LIMIT_METERS,
  type AppCommands, type HudSnapshot, type PlayerVehicle, type UIStore,
} from '../app/UIStore';
import type { I18n } from '../platform/i18n/I18n';
import { JudgeHud } from './JudgeHud';
import { RollingNumber } from './RollingNumber';
import { su7AeroStage } from '../app/DriverControls';
import { GarageScreen } from './GarageScreen';
import { choiceKeys, speedFacts } from './VehicleChoice';
import { vehicleAssetUrl } from '../platform/assets/AssetPipeline';
import { drivingProfile, garageModel, vehicleAssets, type GarageModel } from '../app/Garage';
import { iconMarkup } from './icons';
import { computeTouchSteer } from '../platform/input/InputSystem';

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
  private readonly loadingOverlay = element('loading-overlay');
  private readonly errorOverlay = element('error-overlay');
  private readonly loadingBarFill = element('loading-bar-fill');
  private readonly loadingStatus = element('loading-status');
  private readonly errorBody = element('error-body');
  private readonly settingsEl = element('settings');
  private readonly inlineSettings = element('inline-settings');
  private readonly controlsEl = element('controls');
  private readonly settingWarning = element('setting-warning') as HTMLInputElement;
  private readonly settingDistance = element('setting-distance') as HTMLInputElement;
  private readonly settingLane = element('setting-lane') as HTMLInputElement;
  private readonly settingGarageHome = element('setting-garage-home') as HTMLInputElement;
  private readonly settingReducedMotion = element('setting-reduced-motion') as HTMLInputElement;
  private readonly settingBgm = element('setting-bgm') as HTMLInputElement;
  private readonly settingItemSfx = element('setting-item-sfx') as HTMLInputElement;
  private readonly settingSlowmo = element('setting-slowmo') as HTMLSelectElement;
  private readonly settingMirrors = element('setting-mirrors') as HTMLSelectElement;
  private readonly bgmLabel = element('bgm-pill-label');
  private readonly bgmBtn = element('btn-bgm');
  private readonly itemSfxLabel = element('item-sfx-pill-label');
  private readonly itemSfxBtn = element('btn-item-sfx');
  private readonly touchSlowmo = element('touch-slowmo');
  private readonly drivingAlert = element('driving-alert');
  private readonly recoverBtn = element('btn-recover');
  private readonly hornBtn = element('btn-horn');
  private readonly sirenBtn = element('btn-siren');
  private readonly sirenLabel = element('siren-btn-label');
  private readonly policeAtmo = element('police-atmosphere');
  private readonly policeWanted = element('police-wanted');
  private readonly arrestOverlay = element('arrest-overlay');
  private readonly brakeWarn = element('hud-brake-warn');
  private readonly mirrorCenter = element('mirror-center');
  private readonly mirrorLeft = element('mirror-left');
  private readonly mirrorRight = element('mirror-right');
  private readonly speedVignette = element('speed-vignette');
  private readonly visionAdapt = element('vision-adapt');
  private readonly reverseGear = element('reverse-gear');
  private readonly brakeLabel = element('brake-label');
  private readonly touchBrake = element('touch-brake');
  private readonly touchSteerPad = element('touch-steer-pad');
  private readonly touchLeft = element('touch-left');
  private readonly touchRight = element('touch-right');
  private readonly touchSteerFill = document.getElementById('touch-steer-fill');
  private readonly touchSteerKnobWrap = document.getElementById('touch-steer-knob-wrap');
  private readonly hudSteerFill = document.getElementById('hud-steer-fill');
  private readonly hudGasFill = document.getElementById('hud-gas-fill');
  private readonly hudBrakeFill = document.getElementById('hud-brake-fill');
  private liveSteer = 0;
  private liveThrottle = 0;
  private liveBrake = 0;
  private liveBoost = false;
  private steerPointerId: number | null = null;
  private readonly hazardWarning = element('hazard-warning');
  private readonly hazardWarningSecondary = element('hazard-warning-secondary');
  private readonly arcadeToast = element('arcade-toast');
  private readonly truckRamCaption = element('truck-ram-caption');
  private readonly arcadeStrip = element('arcade-strip');
  private readonly arcadeMult = element('arcade-mult');
  private readonly arcadePts = element('arcade-pts');
  private readonly practiceBadge = element('practice-badge');
  private readonly slowmoState = element('slowmo-state');
  private readonly slowmoText = element('slowmo-text');
  private readonly distanceHint = element('distance-hint');
  private readonly fallbackBanner = element('fallback-banner');
  private readonly speedBox = element('hud-speed-box');
  private readonly speedArc = document.getElementById('hud-speed-arc') as SVGGeometryElement | null;
  private readonly dmgZones = {
    front: document.getElementById('dmg-zone-front'),
    rear: document.getElementById('dmg-zone-rear'),
    left: document.getElementById('dmg-zone-left'),
    right: document.getElementById('dmg-zone-right'),
  };
  private readonly routeFill = document.getElementById('route-progress-fill');
  private readonly routeProgress = element('route-progress');
  private readonly routeExitDot = element('route-exit-dot');
  private readonly etcPass = element('etc-pass');
  private readonly routePitDot = document.getElementById('route-pit-dot');
  private readonly routeTargetDot = document.getElementById('route-target-dot');
  private readonly damageBarFill = document.querySelector<HTMLElement>('.hud-bar-fill')!;
  private readonly damageBox = document.querySelector<HTMLElement>('.hud-damage-box');
  private readonly tripKm = element('trip-km');
  private readonly tripBiome = element('trip-biome');
  private readonly tripFunWrap = element('trip-fun-wrap');
  private readonly tripFun = element('trip-fun');
  private readonly tripDamage = element('trip-damage');
  private readonly tripAvoided = element('trip-avoided');
  private readonly btnHomeLabel = element('btn-home-label');
  private readonly btnEndLabel = element('btn-end-label');
  private readonly dragCaption = element('drag-caption');
  private readonly damageLabel = element('hud-damage-label');
  private lastDamageMeter = -1;
  private wreckNoticeUntil = 0;
  private readonly wreckNotice = element('wreck-alert');
  private lastZones = { front: 0, rear: 0, left: 0, right: 0 };
  private lastSpeedBand = -1;
  private lastVeilMode: 'none' | 'glare' | 'dark' = 'none';
  private lastVeilOpacity = '0';
  private lastVignetteOpacity = '0';
  private readonly score = new RollingNumber();
  private readonly powerLabel = element('power-label');
  private readonly powerTicks = element('power-ticks');
  private readonly loadArc = element('axle-load');
  private readonly frontArc = element('load-front');
  private readonly rearArc = element('load-rear');
  private readonly notices = ['driving-alert','hazard-warning','hazard-warning-secondary','police-wanted','wreck-alert',
    'pursuit-notice','ramp-notice','item-picked','arcade-toast','slowmo-state','mission-badge','etc-pass'].map(id => element(id));
  private readonly kbdUsage = new Map<string, number>();
  private readonly judge: JudgeHud;
  private readonly reviews: ReviewScreens;
  private readonly widePause = matchMedia('(min-width: 940px) and (min-height: 560px)');
  private readonly pointers = new Map<number, { button: HTMLElement; key: Parameters<AppCommands['setTouchButton']>[0] }>();
  private readonly vehicleButtons = document.querySelectorAll<HTMLButtonElement>('[data-vehicle]');
  private pickerLocale = '';
  private pickerMode?: HudSnapshot['gameMode'];
  private pickerJournal?: HudSnapshot['journal'];
  private pickerPaints?: HudSnapshot['paints'];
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
    new GarageScreen(store, i18n, commands);
    this.injectIcons();
    this.widePause.addEventListener('change', () => this.render(store.snapshot));
    for (const key of ['loadingTitle', 'loadingSub', 'errTitle', 'errRetry']) {
      document.querySelector<HTMLElement>('[data-i18n="' + key + '"]')!.textContent = i18n.t(key);
    }
    const click = (id: string, run: () => void) => element(id).addEventListener('click', run);
    click('btn-start', commands.startDrive);
    choiceKeys(element('vehicle-picker'),true);
    this.vehicleButtons.forEach(button => {
      const model = button.dataset.vehicle as GarageModel;
      button.addEventListener('click', () => commands.setVehicle(drivingProfile(model, store.snapshot.paints?.[model])));
    });
    click('btn-bgm', () => commands.setAssist('bgm', !store.snapshot.bgm));
    click('btn-item-sfx', () => commands.setAssist('itemSfx', !store.snapshot.itemSfx));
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
      ['setting-garage-home', 'garageHome'],
      ['setting-reduced-motion', 'reducedMotion'],
      ['setting-bgm', 'bgm'],
      ['setting-item-sfx', 'itemSfx'],
    ] as const) {
      (element(id) as HTMLInputElement).addEventListener('change', e => commands.setAssist(key, (e.target as HTMLInputElement).checked));
    }
    (element('setting-slowmo') as HTMLSelectElement).addEventListener('change', e => commands.setSlowMode((e.target as HTMLSelectElement).value as 'auto' | 'manual' | 'off'));
    this.settingMirrors.addEventListener('change', e => commands.setMirrorMode((e.target as HTMLSelectElement).value as 'always' | 'smart' | 'center'));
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
    this.bindAdaptiveKeyHints();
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
      this.gamepadPromptKey = '';
      element('gamepad-prompt-bar').replaceChildren();
    } else {
      this.syncPromptBarHost();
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

  showGamepadToast(connected: boolean, rawId: string, audioHint = false): void {
    const toast = element('gamepad-toast');
    const shortName = rawId.replace(/\s*\(.*?\)\s*/g, '').trim() || this.i18n.t('controlsGamepad');
    toast.textContent = audioHint ? this.i18n.t('padAudioUnlock') : connected
      ? this.i18n.t('gamepadConnected', { name: shortName })
      : this.i18n.t('gamepadDisconnected');
    toast.dataset.state = connected ? 'connected' : 'disconnected';
    toast.hidden = false;
    toast.classList.remove('is-leaving');
    window.clearTimeout(this.gamepadToastTimer);
    this.gamepadToastTimer = window.setTimeout(() => {
      toast.classList.add('is-leaving');
      this.gamepadToastTimer = window.setTimeout(() => { toast.hidden = true; }, 260);
    }, audioHint ? 5400 : connected ? 2800 : 2200);
  }

  /** 对话框位于浏览器 top layer，打开时将提示条移入弹窗内避免被遮罩压暗。 */
  private syncPromptBarHost(forceApp = false): void {
    const openDialogs = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')];
    const host = !forceApp && openDialogs.length ? openDialogs[openDialogs.length - 1]! : element('app');
    const toast = element('gamepad-toast');
    if (toast.parentElement !== host) host.append(toast);
    const bar = element('gamepad-prompt-bar');
    if (!forceApp && this.gamepadScreen === 'drive' && !openDialogs.length) {
      // 使用道具栏与里程表之间实际剩余的空间，避免窄屏或英文按键遮住道具。
      element('item-rack').after(bar);
    } else if (bar.parentElement !== host) host.append(bar);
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
    const details = screen === 'result' && !element('result-details').hidden;
    const canCycleTabs = s.home || !!document.querySelector('#menu #settings');
    const cacheKey = [
      this.i18n.current,
      screen ?? '',
      details ? 1 : 0,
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
      items.push(['L3','garage']);
    } else if (screen === 'drive') {
      items.push(['RT', 'padHintGas'], ['LT', 'padHintBrake'], ['LS', 'padHintSteer'],
        ['A', 'padHintBoost'], ['R3', 'padHintBgm'], ['↓','padHintSfx']);
    } else if (screen === 'pause') {
      items.push(['LS / ✚', 'padHintMove'], ['A', 'padHintConfirm'], ['B / Menu', 'padHintResume'],
        ['X', 'padHintEnd'], ['Y', 'padHintHome'], ['View', 'padHintLang']);
    } else if (screen === 'menu:settings' || screen === 'menu:controls' || screen === 'menu:records') {
      if (canCycleTabs) items.push(['LB / RB', 'padHintTabs']);
      items.push(['LS / ✚', 'padHintMove'], ['A', 'padHintConfirm'], ['RS', 'padHintScroll'],
        ['View', 'padHintLang'], ['B', 'padHintBack']);
    } else if (screen === 'result') {
      items.push(['LS / ✚', 'padHintMove'], ['A', 'padHintConfirm'], ['RS ↔', 'padHintRotate']);
      if (details) items.push(['RS ↕', 'padHintScroll'], ['B', 'resultCollapse']);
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
    const { gameMode } = this.lastStoreSnap;
    if (this.picked === id && this.pickerLocale === this.i18n.current &&
        this.pickerMode === gameMode && this.pickerJournal === this.lastStoreSnap.journal &&
        this.pickerPaints === this.lastStoreSnap.paints) return;
    this.pickerPaints = this.lastStoreSnap.paints;
    this.pickerJournal = this.lastStoreSnap.journal;
    this.pickerMode = gameMode;
    this.picked = id;
    this.pickerLocale = this.i18n.current;
    const spec = PLAYER_VEHICLES[id];
    const info = element('vehicle-info');
    const hint = this.i18n.t('vehicleHint_' + id, {
      speed: spec.maxSpeedKmh, sway: spec.swayAboveKmh ?? 0,
    });
    this.vehicleButtons.forEach(b => {
      const model = b.dataset.vehicle as GarageModel;
      const police = model === 'sedan-v1' && (id === 'police' ||
        (id !== model && this.lastStoreSnap.paints?.[model] === 'police'));
      const car = PLAYER_VEHICLES[police ? 'police' : model];
      b.setAttribute('aria-pressed', String(model === garageModel(id)));
      const label = this.i18n.t(police ? 'vehiclePolice' : b.dataset.name!);
      const thumb = document.createElement('img');
      thumb.alt = '';
      thumb.src = vehicleAssetUrl(police ? './assets/garage/police.webp' : vehicleAssets[model].thumbnail);
      const role = document.createElement('small');
      role.className = 'vehicle-role';
      role.textContent = this.i18n.t('vehicleRole_'+car.id);
      const name = document.createElement('span');
      name.textContent = label;
      const bars = document.createElement('span');
      bars.className = 'vehicle-stats';
      const values = [car.maxSpeedKmh / 3.2, (car.steeringResponse ?? 1) * 64,
        Math.min(100, Math.sqrt(car.massKg / 5800) * 100)];
      const attributes = ['statSpeed','statHandling','statArmor'].map((key, i) => {
        const bar = document.createElement('i');
        const value = Math.min(100, Math.round(values[i]!));
        bar.style.setProperty('--amount', value+'%');
        bar.dataset.label = this.i18n.t(key);
        bar.title = bar.dataset.label+' '+value;
        bars.append(bar);
        return bar.title;
      });
      const starred = !!this.lastStoreSnap.journal.cars[model]?.favorite;
      b.classList.toggle('favorite',starred);
      b.title = [label,role.textContent,this.i18n.t('vehicleStart')+' '+car.startSpeedKmh+' km/h',
        ...attributes,...(starred ? [this.i18n.t('journalStarred')] : [])].join(' · ');
      b.setAttribute('aria-label',b.title);
      b.replaceChildren(thumb,name,role,bars);
    });
    const description = document.createElement('span');
    description.textContent = hint;
    info.replaceChildren(speedFacts(this.i18n,spec),description);
    info.title = hint;
    element('key-drive').textContent = this.i18n.t('keyThrottle');
    element('key-stop').textContent = this.i18n.t('keyReverse');
    const hideSirenKey = id !== 'police';
    element('key-siren-dt').hidden = hideSirenKey;
    element('key-siren-dd').hidden = hideSirenKey;
    element('pad-drive').textContent = this.i18n.t('keyThrottle');
    element('pad-stop').textContent = this.i18n.t('keyReverse');
    element('touch-tip').textContent = this.i18n.t('mobileTip');
    element('arcade-rules').hidden = gameMode !== 'arcade';
    element('traffic-rules').textContent = this.i18n.t('trafficRules', { limit: WRONG_WAY_LIMIT_METERS / 1000 });
  }

  private render(snap: HudSnapshot): void {
    this.loadingOverlay.classList.toggle('hidden', !snap.loading);
    this.errorOverlay.classList.toggle('hidden', !snap.errorModule);
    if (snap.loading) {
      this.loadingBarFill.style.width = Math.round(snap.loadingProgress * 100) + '%';
      const status = this.i18n.t(snap.loadingStatus);
      this.loadingStatus.textContent = status === snap.loadingStatus ? '…' : status;
      return;
    }
    if (snap.errorModule) {
      this.errorBody.textContent = this.i18n.t('errBody', { module: snap.errorModule });
      return;
    }

    if (snap.home && (this.home.hidden || this.home.inert)) {
      this.home.hidden = false;
      this.home.inert = false;
      this.home.classList.remove('leaving');
    } else if (!snap.home && !this.home.inert) {
      if (snap.garage?.departing) this.home.hidden = true;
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
    if (inline && this.settingsEl.parentElement !== this.inlineSettings && !this.menu.open) {
      this.inlineSettings.append(this.settingsEl);
      this.settingsEl.hidden = false;
    } else if (!inline && this.settingsEl.parentElement === this.inlineSettings) {
      this.controlsEl.before(this.settingsEl);
      this.settingsEl.hidden = true;
    }
    if (this.settingWarning.checked !== snap.warning) this.settingWarning.checked = snap.warning;
    if (this.settingDistance.checked !== snap.distanceHint) this.settingDistance.checked = snap.distanceHint;
    if (this.settingLane.checked !== snap.laneAssist) this.settingLane.checked = snap.laneAssist;
    if (this.settingGarageHome.checked !== snap.garageHome) this.settingGarageHome.checked = snap.garageHome;
    this.home.classList.toggle('studio',snap.garageHome);
    if (this.settingReducedMotion.checked !== snap.reducedMotion) this.settingReducedMotion.checked = snap.reducedMotion;
    document.documentElement.classList.toggle('reduced-motion', snap.reducedMotion);
    if (this.settingBgm.checked !== snap.bgm) this.settingBgm.checked = snap.bgm;
    if (this.settingItemSfx.checked !== snap.itemSfx) this.settingItemSfx.checked = snap.itemSfx;
    if (this.settingSlowmo.value !== snap.slowMode) this.settingSlowmo.value = snap.slowMode;
    if (this.settingMirrors.value !== snap.mirrorMode) this.settingMirrors.value = snap.mirrorMode;
    const bgmText = this.i18n.t(snap.bgm ? 'bgmOn' : 'bgmOff');
    if (this.bgmLabel.textContent !== bgmText) this.bgmLabel.textContent = bgmText;
    this.bgmBtn.classList.toggle('is-on', snap.bgm);
    this.bgmBtn.setAttribute('aria-pressed', String(snap.bgm));
    const itemSfxText = this.i18n.t(snap.itemSfx ? 'itemSfxOn' : 'itemSfxOff');
    if (this.itemSfxLabel.textContent !== itemSfxText) this.itemSfxLabel.textContent = itemSfxText;
    this.itemSfxBtn.classList.toggle('is-on', snap.itemSfx);
    this.itemSfxBtn.setAttribute('aria-pressed', String(snap.itemSfx));
    this.touchSlowmo.hidden = snap.slowMode !== 'manual' || snap.replay;
    const alert = this.drivingAlert;
    const wrongWay = snap.wrongWayMeters >= 1;
    const flipped = snap.flipped && !snap.replay;
    const faultDanger = snap.tireBlowout || snap.nailPunctured || snap.skidding;
    const danger = wrongWay || flipped || faultDanger || snap.brakeFailed;
    this.recoverBtn.classList.toggle('is-alert', flipped && !snap.home && !snap.paused && !snap.result);
    element('btn-pause').setAttribute('aria-label', this.i18n.t('pause'));
    element('btn-pause').title = this.i18n.t('pause');
    this.recoverBtn.setAttribute('aria-label', this.i18n.t('recover'));
    this.recoverBtn.title = this.i18n.t('recover');
    this.hornBtn.hidden = snap.replay;
    this.hornBtn.classList.toggle('is-on', snap.horn);
    this.hornBtn.setAttribute('aria-pressed', String(snap.horn));
    this.hornBtn.setAttribute('aria-label', this.i18n.t('hornBtn'));
    this.hornBtn.title = this.i18n.t('hornBtn');
    this.sirenBtn.hidden = snap.vehicle !== 'police' || snap.replay;
    this.sirenBtn.classList.toggle('is-on', snap.policeSiren);
    this.sirenBtn.setAttribute('aria-pressed', String(snap.policeSiren));
    const sirenText = this.i18n.t(snap.policeSiren ? 'sirenOn' : 'sirenOff');
    if (this.sirenLabel.textContent !== sirenText) this.sirenLabel.textContent = sirenText;
    this.sirenBtn.setAttribute('aria-label', sirenText);
    this.sirenBtn.title = sirenText;

    const activePolice = !snap.home && !snap.paused && !snap.result && !snap.replay && !snap.highlight;
    const policeStatus = activePolice ? snap.policeAlert.status : 'none';
    if (this.policeAtmo.dataset.mode !== policeStatus) this.policeAtmo.dataset.mode = policeStatus;
    this.policeAtmo.classList.toggle('reduced', snap.reducedMotion);
    this.policeWanted.hidden = policeStatus !== 'wanted';
    this.arrestOverlay.hidden = policeStatus !== 'arrested';

    this.brakeWarn.hidden = !snap.brakeFailed || snap.home || (!!snap.result && !snap.replay);
    const rearDanger = !snap.home && !snap.result && (snap.rearTruckHonking || snap.activeIncidents.some(i => i.type === 'rearTruck'));
    this.mirrorCenter.classList.toggle('is-danger', rearDanger);
    const showLeft = snap.mirrorMode === 'always' || (snap.mirrorMode === 'smart' && snap.sideMirrors.left);
    const showRight = snap.mirrorMode === 'always' || (snap.mirrorMode === 'smart' && snap.sideMirrors.right);
    this.mirrorLeft.classList.toggle('is-stowed', !showLeft);
    this.mirrorRight.classList.toggle('is-stowed', !showRight);
    this.mirrorLeft.classList.toggle('is-danger', rearDanger && showLeft);
    this.mirrorRight.classList.toggle('is-danger', rearDanger && showRight);

    // I 险情：进隧道暗适应黑洞效应与出隧道强光闪眼慢慢恢复（仅模式或透明度变化时写入样式）
    const showVeil = !snap.home && (!snap.result || snap.replay) && !snap.highlight;
    let nextVeilMode: 'none' | 'glare' | 'dark' = 'none';
    let nextVeilOpacity = '0';
    if (showVeil && snap.glareAdapt > 0.015) {
      nextVeilMode = 'glare';
      nextVeilOpacity = Math.min(0.92, snap.glareAdapt * 0.92).toFixed(3);
    } else if (showVeil && snap.darkAdapt > 0.015) {
      nextVeilMode = 'dark';
      nextVeilOpacity = Math.min(0.84, snap.darkAdapt * 0.84).toFixed(3);
    }
    if (nextVeilMode !== this.lastVeilMode) {
      this.lastVeilMode = nextVeilMode;
      if (nextVeilMode === 'glare') {
        this.visionAdapt.style.background = 'radial-gradient(circle at 50% 42%, #ffffff 0%, #fff6dd 65%, #ffecc4 100%)';
      } else if (nextVeilMode === 'dark') {
        this.visionAdapt.style.background = 'radial-gradient(circle at 50% 48%, rgba(8, 12, 16, 0.86) 0%, rgba(4, 7, 10, 0.96) 100%)';
      }
    }
    if (nextVeilOpacity !== this.lastVeilOpacity) {
      this.lastVeilOpacity = nextVeilOpacity;
      this.visionAdapt.style.opacity = nextVeilOpacity;
    }
    // S2 速度感边缘暗角（0.15~0.35，减弱动效时固定 0.15）
    const activeVignette = showVeil && !snap.garage;
    const vigVal = !activeVignette ? 0 : snap.reducedMotion ? 0.15 : 0.15 + Math.max(0, Math.min(1, (snap.speedKmh - 80) / 140)) * 0.2;
    const nextVigOpacity = vigVal.toFixed(2);
    if (nextVigOpacity !== this.lastVignetteOpacity) {
      this.lastVignetteOpacity = nextVigOpacity;
      this.speedVignette.style.opacity = nextVigOpacity;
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
    this.reverseGear.hidden = !snap.reversing;
    const pedal = this.i18n.t(snap.brakeFailed ? 'brokenBtn' : snap.reversing ? 'reverseBtn' : 'brakeBtn');
    if (this.brakeLabel.textContent !== pedal) this.brakeLabel.textContent = pedal;
    this.touchBrake.classList.toggle('broken', snap.brakeFailed);

    const activeList = snap.activeIncidents.length
      ? snap.activeIncidents.filter(i => i.outcome === 'active')
      : (snap.incident?.outcome === 'active' ? [snap.incident] : []);
    const showWarning = !wrongWay && activeList.length > 0 && snap.warning && !snap.result;
    const risk = this.hazardWarning;
    const risk2 = this.hazardWarningSecondary;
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
    const ramAge = snap.simTime - (snap.truckRamAt ?? -Infinity);
    this.truckRamCaption.hidden = snap.home || snap.paused || snap.replay || !!snap.result ||
      snap.vehicle !== 'heavy-truck' || ramAge < 0 || ramAge >= 2;
    const popup = snap.arcade.popup;
    const showToast = !danger && snap.gameMode === 'arcade' && !snap.home && !snap.paused && !snap.result &&
      !!popup && snap.simTime - popup.at >= 0 && snap.simTime - popup.at < 2.4;
    const toast = this.arcadeToast;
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
    const showStrip = snap.gameMode === 'arcade' && !snap.home && !snap.replay;
    this.arcadeStrip.hidden = !showStrip;
    if (showStrip) {
      const multText = snap.arcade.combo > 1
        ? `${snap.arcade.speedMult.toFixed(1)}× · C${snap.arcade.combo}`
        : `${snap.arcade.speedMult.toFixed(1)}×`;
      if (this.arcadeMult.textContent !== multText) this.arcadeMult.textContent = multText;
      this.score.show(this.arcadePts, snap.arcade.funScore, snap.reducedMotion, this.i18n.current);
    }
    this.practiceBadge.hidden = !snap.practiceOriginal || !!snap.result;
    this.slowmoState.hidden = snap.slowRemaining <= 0 || snap.paused || !!snap.result;
    if (!this.slowmoState.hidden) {
      const slowText = this.i18n.t('slowmoActive', { scale: snap.timeScale.toFixed(2) });
      if (this.slowmoText.textContent !== slowText) this.slowmoText.textContent = slowText;
      this.slowmoState.style.setProperty('--remaining', snap.slowRemaining / 3 * 100 + '%');
    }
    this.distanceHint.hidden = danger || snap.reversing || !snap.distanceHint || snap.gapMeters === null || !!snap.result;
    if (!this.distanceHint.hidden) {
      const distHintText = this.i18n.t(snap.gapMeters! < Math.max(10, snap.speedKmh / 3.6 * 1.5) ? 'distDanger' : 'distSafe', { meters: Math.round(snap.gapMeters!) });
      if (this.distanceHint.textContent !== distHintText) this.distanceHint.textContent = distHintText;
    }
    // Keep two live entries, with safety-critical events first. Suppressed entries
    // retain their simulation expiry and reappear only while still relevant.
    this.etcPass.hidden = !snap.passingEtc || snap.home || snap.paused || (!!snap.result && !snap.replay);
    const points = (snap.archived?.mode ?? snap.gameMode) === 'arcade' ? wreckReserve(snap.damageZones) : null;
    const wreck = points !== null, reserve = points ?? 0;
    if (!wreck || snap.home || snap.replay || snap.result) this.wreckNoticeUntil = 0;
    else if (this.lastDamageMeter<101) this.wreckNoticeUntil = snap.simTime+3.5;
    this.wreckNotice.hidden = snap.paused || snap.simTime>=this.wreckNoticeUntil;
    let noticeSlots = 2;
    for (const entry of this.notices) entry.classList.toggle('queued', !entry.hidden && --noticeSlots < 0);
    this.pause.hidden = !snap.paused;
    if (snap.paused || snap.home || snap.result) this.resetPointers();
    this.fallbackBanner.classList.toggle('visible', (!snap.glbLoaded || snap.modelMode === 'fallback') &&
      snap.vehicleLoad?.status !== 'loading' && !snap.paused && !snap.result && !snap.garage);
    const cockpit = snap.cameraMode === 'cockpit';
    this.speedBox.classList.toggle('is-hidden', cockpit);
    const speedBand = snap.speedKmh >= 240 ? 3 : snap.speedKmh >= 200 ? 2 : snap.speedKmh >= 160 ? 1 : 0;
    if (speedBand !== this.lastSpeedBand) {
      this.lastSpeedBand = speedBand;
      this.speedBox.classList.toggle('speed-fast', speedBand === 1);
      this.speedBox.classList.toggle('speed-super', speedBand === 2);
      this.speedBox.classList.toggle('speed-max', speedBand === 3);
    }
    this.speedBox.classList.toggle('brake-failed', snap.brakeFailed);
    const update = (el: HTMLElement, text: string) => {
      if (el.textContent !== text) el.textContent = text;
    };
    const viewText = this.i18n.t(cockpit ? 'view3rd' : 'view1st');
    update(this.view, viewText);
    element('btn-view').setAttribute('aria-label', viewText);
    element('btn-view').title = viewText;
    update(this.speed, String(snap.speedKmh));
    const truck = snap.vehicle === 'heavy-truck';
    const stage = snap.vehicle === 'su7' ? su7AeroStage(snap.speedKmh,snap.braking,false) : null;
    const sway = PLAYER_VEHICLES[snap.vehicle].swayAboveKmh;
    const swaying = !!sway && snap.speedKmh>sway;
    const power = swaying ? this.i18n.t('hudSway') : snap.boost ? this.i18n.t('hudBoost')
      : stage !== null ? 'P'+stage : truck ? (PLAYER_VEHICLES[snap.vehicle].massKg/1000).toFixed(1)+' t' : '';
    this.powerLabel.classList.toggle('swaying',swaying);
    update(this.powerLabel,power);
    this.powerLabel.hidden = !power;
    this.powerTicks.style.display = stage !== null ? '' : 'none';
    this.powerTicks.style.strokeDasharray = ['0 100','18 100','18 5 18 100','18 5 18 5 18 100'][stage ?? 0]!;
    this.loadArc.style.display = truck && snap.axleLoad ? '' : 'none';
    if (truck && snap.axleLoad) {
      this.frontArc.style.strokeDasharray = snap.axleLoad.front+' 101';
      this.rearArc.style.strokeDasharray = snap.axleLoad.rear+' 101';
      const detail = this.i18n.t('hudAxles',snap.axleLoad);
      this.powerLabel.title = detail;
      this.powerLabel.setAttribute('aria-label',power+' · '+detail);
    } else if (this.powerLabel.title) {
      this.powerLabel.removeAttribute('title');
      this.powerLabel.removeAttribute('aria-label');
    }
    this.powerLabel.classList.toggle('boosting',!!snap.boost);
    if (this.speedArc) {
      const maxSpd = Math.max(165, PLAYER_VEHICLES[snap.vehicle].maxSpeedKmh);
      const ratio = Math.max(0, Math.min(1, snap.speedKmh / maxSpd));
      this.speedArc.style.strokeDashoffset = (264 * (1 - ratio)).toFixed(1);
    }
    update(this.distance, snap.distanceKm.toFixed(2) + ' km');
    // U3: 1D 极简路线进度条（10 km 阶段进度 + 快修区/通缉目标刻度）
    if (this.routeFill) {
      const m = snap.distanceKm * 1000;
      const stageBase = Math.floor(m / 10000) * 10000;
      const pctStage = Math.max(0, Math.min(100, ((m - stageBase) / 10000) * 100));
      this.routeFill.style.width = pctStage.toFixed(1) + '%';
      const exit = snap.gameMode === 'arcade' ? nextExit(m) : null;
      this.routeExitDot.hidden = exit === null;
      const caption = exit === null ? this.i18n.t('routeDistance', { km:snap.distanceKm.toFixed(2) })
        : this.i18n.t('routeExit', { km:(exit/1000).toFixed(0), remaining:Math.max(0,Math.ceil(exit-m)) });
      if (this.routeProgress.title !== caption) {
        this.routeProgress.title = caption;
        this.routeProgress.setAttribute('aria-label',caption);
      }
      if (this.routePitDot) {
        const pitM = snap.combat?.pit?.center;
        const showPit = pitM !== undefined && pitM >= stageBase && pitM <= stageBase + 10000 && snap.combat?.pit?.servicedAt === undefined;
        this.routePitDot.hidden = !showPit;
        if (showPit) this.routePitDot.style.left = (((pitM - stageBase) / 10000) * 100).toFixed(1) + '%';
      }
      if (this.routeTargetDot) {
        const activePursuit = snap.combat?.pursuit?.end === null && snap.targetGap !== undefined;
        this.routeTargetDot.hidden = !activePursuit;
        if (activePursuit) {
          const tPct = Math.max(0, Math.min(100, pctStage + (snap.targetGap ?? 0) / 100));
          this.routeTargetDot.style.left = tPct.toFixed(1) + '%';
        }
      }
    }
    // U3: 俯视车体四面损伤剪影 + 0.6s 撞击脉冲
    for (const side of ['front', 'rear', 'left', 'right'] as const) {
      const val = snap.damageZones[side];
      const el = this.dmgZones[side];
      if (!el) continue;
      if (val !== this.lastZones[side]) {
        const hit = val > this.lastZones[side] + 0.02;
        this.lastZones[side] = val;
        el.classList.toggle('dmg-warn', val > 0 && val < 25);
        el.classList.toggle('dmg-crit', val >= 25);
        if (hit && !snap.reducedMotion) {
          el.classList.remove('is-hit');
          void el.getBoundingClientRect();
          el.classList.add('is-hit');
        }
      }
    }
    const meter = wreck ? 101+reserve : Math.min(100,snap.damagePct);
    update(this.damageLabel,this.i18n.t(wreck ? 'wreckReserve' : 'damage'));
    if (meter !== this.lastDamageMeter) {
      this.lastDamageMeter = meter;
      update(this.damage,wreck ? reserve+'/'+(ARCADE_DAMAGE_LIMIT-100) : snap.damagePct+'%');
      this.damageBarFill.style.width = (wreck ? 100*reserve/(ARCADE_DAMAGE_LIMIT-100) : snap.damagePct)+'%';
      this.damage.classList.toggle('negative',!wreck && snap.damagePct>0);
      this.damageBox?.classList.toggle('is-wreck',wreck);
      this.damageBox?.classList.toggle('damage-critical',wreck ? reserve<=20 : snap.damagePct>=80);
    }
    if (snap.paused) {
      update(this.tripKm, this.distance.textContent!);
      update(this.tripBiome, this.i18n.t(segments[snap.biome]));
      this.tripFunWrap.hidden = snap.gameMode !== 'arcade';
      if (!this.tripFunWrap.hidden) update(this.tripFun, snap.arcade.funScore.toLocaleString());
      update(this.tripDamage, wreck ? this.i18n.t('wreckReserve')+' '+this.damage.textContent : snap.damagePct+'%');
      update(this.tripAvoided, String(snap.avoidedCount));
      update(this.btnHomeLabel, this.i18n.t(snap.practiceOriginal ? 'backResult' : 'backHome'));
      update(this.btnEndLabel, this.i18n.t(snap.practiceOriginal ? 'endPractice' : 'endDrive'));
    }
    if (snap.result) {
      const key = this.gamepadConnected ? 'drag360Pad' : (snap.result.damagePct > 0 ? 'drag360' : 'drag360Clean');
      update(this.dragCaption, this.i18n.t(key));
    }
    if (this.gamepadConnected) this.renderGamepadPrompts();
  }


  /** 以零回流 GPU transform 实时刷新 HUD 油门/刹车/转向开度与移动端转向导轨。 */
  updateLiveControls(steer: number, throttle: number, brake: number, boost: boolean): void {
    const q = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
    const s = q(steer, -1, 1);
    const t = q(throttle, 0, 1);
    const b = q(brake, 0, 1);
    const steerChanged = Math.abs(s - this.liveSteer) >= 0.012 || ((s === 0 || Math.abs(s) === 1) && s !== this.liveSteer);
    const throttleChanged = Math.abs(t - this.liveThrottle) >= 0.012 || ((t === 0 || t === 1) && t !== this.liveThrottle);
    const brakeChanged = Math.abs(b - this.liveBrake) >= 0.012 || ((b === 0 || b === 1) && b !== this.liveBrake);
    const boostChanged = boost !== this.liveBoost;

    if (steerChanged) {
      this.liveSteer = s;
      if (this.hudSteerFill) {
        this.hudSteerFill.style.transform = `scaleX(${s.toFixed(3)})`;
      }
      if (this.steerPointerId === null) {
        this.renderTouchSteerVisual(s, false);
      }
    }
    if (throttleChanged || boostChanged) {
      this.liveThrottle = t;
      this.liveBoost = boost;
      if (this.hudGasFill) {
        this.hudGasFill.style.transform = `scaleY(${t.toFixed(3)})`;
        this.hudGasFill.classList.toggle('is-boost', boost && t > 0.05);
      }
    }
    if (brakeChanged) {
      this.liveBrake = b;
      if (this.hudBrakeFill) {
        this.hudBrakeFill.style.transform = `scaleY(${b.toFixed(3)})`;
      }
    }
  }

  private renderTouchSteerVisual(steer: number, active: boolean): void {
    this.touchSteerPad.classList.toggle('is-active', active);
    if (this.touchSteerFill) {
      this.touchSteerFill.style.transform = `scaleX(${steer.toFixed(3)})`;
    }
    if (this.touchSteerKnobWrap) {
      this.touchSteerKnobWrap.style.transform = `translateX(${(steer * 48).toFixed(2)}%)`;
    }
    const leftAmt = steer < -0.02 ? Math.min(1, -steer) : 0;
    const rightAmt = steer > 0.02 ? Math.min(1, steer) : 0;
    this.touchLeft.style.setProperty('--steer-amt', leftAmt.toFixed(3));
    this.touchRight.style.setProperty('--steer-amt', rightAmt.toFixed(3));
    this.touchLeft.classList.toggle('is-pressed', active && leftAmt > 0);
    this.touchRight.classList.toggle('is-pressed', active && rightAmt > 0);
  }

  private resetPointers(): void {
    if (this.steerPointerId !== null) {
      this.steerPointerId = null;
      this.commands.setTouchSteer(null);
      this.renderTouchSteerVisual(0, false);
    }
    for (const {button, key} of this.pointers.values()) {
      button.classList.remove('is-pressed');
      this.commands.setTouchButton(key,false);
    }
    this.pointers.clear();
  }

  private bindTouchPedals(): void {
    // 1. 左手连续精细模拟转向区：按住左右按键或横向平滑拖动，按距中心比例输出 [-1..1] 转向开度。
    const steerPad = this.touchSteerPad;
    const sampleSteer = (clientX: number): number => {
      const leftRect = this.touchLeft.getBoundingClientRect();
      const rightRect = this.touchRight.getBoundingClientRect();
      const minX = leftRect.left;
      const maxX = rightRect.right;
      const span = maxX - minX;
      if (span <= 2) return 0;
      const centerX = (minX + maxX) * 0.5;
      const norm = (clientX - centerX) / (span * 0.5);
      return computeTouchSteer(norm);
    };
    const applySteerAt = (clientX: number) => {
      const value = sampleSteer(clientX);
      this.commands.setTouchSteer(value);
      this.renderTouchSteerVisual(value, true);
    };
    const releaseSteer = (e: PointerEvent) => {
      if (this.steerPointerId !== e.pointerId) return;
      this.steerPointerId = null;
      this.commands.setTouchSteer(null);
      this.renderTouchSteerVisual(0, false);
    };
    steerPad.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
    steerPad.addEventListener('pointerdown', e => {
      e.preventDefault();
      this.steerPointerId = e.pointerId;
      try { steerPad.setPointerCapture(e.pointerId); } catch { /* synthetic event fallback */ }
      applySteerAt(e.clientX);
    });
    steerPad.addEventListener('pointermove', e => {
      if (this.steerPointerId !== e.pointerId) return;
      applySteerAt(e.clientX);
    });
    steerPad.addEventListener('pointerup', releaseSteer);
    steerPad.addEventListener('pointercancel', releaseSteer);
    steerPad.addEventListener('lostpointercapture', releaseSteer);

    // 2. 右手油门/刹车踏板与喇叭：独立多点触控指针跟踪，互不干扰。
    const map: Array<{ id: string; key: 'throttle' | 'brake' | 'horn' }> = [
      { id: '#touch-brake', key: 'brake' },
      { id: '#touch-gas', key: 'throttle' },
      { id: '#btn-horn', key: 'horn' },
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
        try { btn.setPointerCapture(e.pointerId); } catch { /* synthetic event fallback */ }
        press(e, control);
      });
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
    }
  }

  private bindAdaptiveKeyHints(): void {
    const root = document.documentElement;
    const setSource = (src: 'keyboard' | 'pointer' | 'touch') => {
      if (root.dataset.inputSource !== src) root.dataset.inputSource = src;
    };
    const codeToAction: Record<string, string> = {
      Escape: 'pause',
      KeyR: 'recover',
      KeyH: 'siren',
      KeyE: 'horn',
      KeyC: 'switchView',
      KeyQ: 'cycleItem',
      KeyF: 'useItem',
    };
    window.addEventListener('keydown', e => {
      if (e.repeat || (!e.isTrusted && root.dataset.inputSource === 'gamepad')) return;
      setSource('keyboard');
      const action = codeToAction[e.code];
      if (!action || this.lastStoreSnap.home || this.lastStoreSnap.paused || this.lastStoreSnap.result) return;
      const next = (this.kbdUsage.get(action) ?? 0) + 1;
      this.kbdUsage.set(action, next);
      if (next >= 3) {
        document.querySelectorAll<HTMLElement>(`.hud-kbd[data-kbd-action="${action}"]`).forEach(el => el.classList.add('is-faded'));
      }
    }, { passive: true });
    window.addEventListener('pointerdown', e => {
      setSource(e.pointerType === 'touch' ? 'touch' : 'pointer');
    }, { passive: true });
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
