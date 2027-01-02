import {
  CITY_LETTERS, defaultPlate, drivingProfile, finishAccents, finishes, formatPlate, garageLights,
  garageModel, isFinishForVehicle, normalizePlateCode, paintMaterials, plateCodeLength, PROVINCES, randomPlate,
  rimStyles, savePaintMaterials, savePaints, savePlates, saveStickers, saveWheelStyles, stickerStyles,
  validatePlate, vehicleAssets,
  type Finish, type GarageLightPreset, type GarageModel, type GaragePanel, type GaragePreview,
  type PaintMaterial, type PlateConfig, type PlateStyle, type StickerStyle,
} from '../app/Garage';
import { stickerUnlocked, vehicleProgress } from '../app/VehicleJournal';
import { PLAYER_VEHICLES, type AppCommands, type PlayerVehicle, type UIStore } from '../app/UIStore';
import {
  cleanCar, damagePercent, damageSides, jobFrames, saveCondition, saveScars, serviceCar, toggleSideScar,
  type DamageSide, type GarageJob,
} from '../app/VehicleCare';
import type { I18n } from '../platform/i18n/I18n';
import { vehicleAssetUrl } from '../platform/assets/AssetPipeline';
import { vehicles } from '../platform/i18n/VehicleNames';
import { element } from './ReviewScreens';
import { GarageExtras } from './GarageExtras';
import { choiceKeys, speedFacts } from './VehicleChoice';
import './styles/garage.css';

const ids = Object.keys(vehicleAssets) as GarageModel[];
const colors = (Object.keys(finishes) as Finish[]).sort((a,b)=>
  Number(a.startsWith('reward_'))-Number(b.startsWith('reward_')));
const lamps = ['off', 'running', 'full'] as const;

function twoToneSwatch(top: string, bottom: string): string {
  return `linear-gradient(180deg, ${top} 0 47%, #ffffff55 47% 51%, ${bottom} 51% 100%)`;
}

function paintI18nKey(color: Finish, vehicle: GarageModel): string {
  if (color === 'original' && (vehicle === 'su7' || vehicle === 'v800')) return 'paint_' + vehicle + '_original';
  return 'paint_' + color;
}

export class GarageScreen {
  private readonly dialog = element('garage') as HTMLDialogElement;
  private readonly cars = new Map<GarageModel, HTMLButtonElement>();
  private readonly paints = new Map<Finish, HTMLButtonElement>();
  private readonly views = this.dialog.querySelectorAll<HTMLButtonElement>('[data-view]');
  private readonly rims = this.dialog.querySelectorAll<HTMLButtonElement>('[data-rim]');
  private readonly paintMats = this.dialog.querySelectorAll<HTMLButtonElement>('[data-mat]');
  private readonly stickers = this.dialog.querySelectorAll<HTMLButtonElement>('[data-sticker]');
  private timer?: number;
  private editingPlate = false;
  private plateDraft?: PlateConfig;
  private readonly extras: GarageExtras;

  constructor(private store: UIStore, private i18n: I18n, private commands: AppCommands) {
    this.extras = new GarageExtras(store,i18n,commands,color=>this.paints.get(color)?.click());
    for (const id of ids) {
      const button = document.createElement('button');
      button.dataset.car = id;
      const photo = document.createElement('img');
      photo.alt = '';
      photo.src = vehicleAssetUrl(vehicleAssets[id].thumbnail);
      const role = document.createElement('small');
      role.className = 'vehicle-role';
      button.append(photo, document.createElement('span'),role);
      button.onclick = () => this.select(id);
      this.cars.set(id, button);
      element('garage-cars').append(button);
    }
    choiceKeys(element('garage-cars'),true);
    for (const id of ['garage-paint','garage-views','garage-rims','garage-finish-mat','garage-stickers']) choiceKeys(element(id));
    for (const color of colors) {
      const button = document.createElement('button');
      button.dataset.paint = color;
      const accent = finishAccents[color];
      const swatch = accent && accent !== finishes[color]
        ? twoToneSwatch(accent, finishes[color])
        : finishes[color];
      button.style.setProperty('--paint', swatch);
      if (color === 'police') {
        const icon = document.createElement('img');
        icon.src = vehicleAssetUrl('./assets/garage/police.webp');
        icon.alt = '';
        button.append(icon,document.createElement('span'));
      }
      button.onclick = () => {
        const current = this.store.snapshot.garage!;
        if (current.finish === color) return;
        const keepSpecial = current.vehicle !== 'sedan-v1' || color === 'police';
        this.begin('paint', { finish: color, special: keepSpecial && current.special });
      };
      this.paints.set(color, button);
      element('garage-paint').append(button);
    }
    for (const id of ['btn-garage','btn-result-garage']) {
      element(id).onclick = () => {
        const s = store.snapshot;
        if (s.loading || s.daily || s.practiceOriginal || s.highlight || s.replay || (!s.home && !s.result)) return;
        this.dialog.classList.toggle('still',s.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches);
        this.dialog.showModal();
        this.select(s.vehicle);
        element('garage-stage').focus({preventScroll:true});
      };
    }
    window.addEventListener('resize', () => {
      const selected = store.snapshot.garage?.vehicle;
      if (selected) this.cars.get(selected)?.scrollIntoView({block:'nearest',inline:'nearest'});
    });
    this.dialog.oncancel = e => {
      e.preventDefault();
      if (this.closeDetail()) return;
      if (store.snapshot.garage?.departing) this.handoff();
      else this.cancel();
    };
    this.dialog.onclose = () => { if (!this.dialog.open && store.snapshot.garage) this.cancel(); };
    this.dialog.addEventListener('garage-step', e => this.step((e as CustomEvent<number>).detail));
    this.dialog.addEventListener('garage-departed', () => this.handoff());
    element('garage-skip').onclick = () => this.handoff();
    this.dialog.onkeydown = e => {
      if (store.snapshot.garage?.departing || this.extras.active) return;
      if (e.target instanceof HTMLElement && e.target.closest('input,select,textarea')) return;
      if (e.code === 'KeyP' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat) {
        element('garage-poke').click();
        e.preventDefault();
      }
      if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        this.step(e.key === 'PageUp' ? -1 : 1);
      }
    };
    element('garage-back').onclick = () => { if (!this.closeDetail()) this.cancel(); };
    element('garage-inspect').onclick = () => {
      const preview = store.snapshot.garage;
      if (!preview || preview.departing || (preview.job && preview.job.kind !== 'paint')) return;
      if (preview.job) { this.stop(); this.finish(); }
      this.editingPlate = false;
      this.extras.back();
      this.update({inspect:preview.inspect ? undefined : 'exterior'});
      if (!preview.inspect) this.views[0]?.focus({preventScroll:true});
    };
    this.setupPlateEditor();
    for (const button of this.views) {
      const view = button.dataset.view as GaragePanel | 'cabin' | 'cabin_rear';
      button.onclick = () => {
        const preview = store.snapshot.garage;
        if (!preview || button.hidden || preview.departing) return;
        this.toggleViewOrPanel(view);
      };
    }
    element('garage-open-all').onclick = () => {
      const preview = store.snapshot.garage;
      if (!preview || preview.departing) return;
      const all = vehicleAssets[preview.vehicle].panels;
      const open = new Set(preview.openPanels ?? []);
      const allOpen = all.every(p => open.has(p));
      this.commands.garageSound('latch');
      this.update({
        openPanels: allOpen ? [] : [...all],
        inspect: allOpen ? 'exterior' : (preview.inspect === 'cabin' || preview.inspect === 'cabin_rear' ? 'exterior' : preview.inspect),
      });
    };
    this.dialog.addEventListener('garage-hotspot', e => {
      const target = (e as CustomEvent<GaragePanel | 'cabin'>).detail;
      const preview = store.snapshot.garage;
      if (!preview || preview.departing || (preview.job && preview.job.kind !== 'paint')) return;
      if (preview.job) { this.stop(); this.finish(); }
      this.toggleViewOrPanel(target);
    });
    element('cabin-exit').onclick = () => {
      const preview = store.snapshot.garage;
      if (!preview || preview.departing) return;
      this.commands.garageSound('latch');
      this.update({ inspect: 'exterior' });
    };
    element('cabin-seat').onclick = () => {
      const preview = store.snapshot.garage;
      if (!preview || preview.vehicle !== 'v800' || preview.departing) return;
      this.commands.garageSound('latch');
      this.update({ inspect: preview.inspect === 'cabin_rear' ? 'cabin' : 'cabin_rear' });
    };
    element('cabin-horn').onclick = () => this.commands.garageSound('horn');
    element('cabin-lamps').onclick = () => element('garage-lamps').click();
    element('cabin-door').onclick = () => this.togglePanelOnly('door');
    element('cabin-hood').onclick = () => this.togglePanelOnly('hood');
    element('cabin-trunk').onclick = () => this.togglePanelOnly('trunk');
    for (const button of this.rims) {
      button.onclick = () => {
        const preview = store.snapshot.garage;
        const rims = rimStyles.find(style => style === button.dataset.rim);
        if (!preview?.inspect || !rims || preview.departing) return;
        const whole = preview.inspect === 'wheels' && preview.rims === rims;
        this.update({rims,inspect:whole ? 'exterior' : 'wheels'});
      };
    }
    for (const button of this.paintMats) {
      button.onclick = () => {
        const preview = store.snapshot.garage;
        const mat = paintMaterials.find(m => m === button.dataset.mat);
        if (!preview || !mat || preview.departing) return;
        this.update({ paintMaterial: mat });
      };
    }
    for (const button of this.stickers) {
      button.onclick = () => {
        const preview = store.snapshot.garage;
        const st = stickerStyles.find(s => s === button.dataset.sticker);
        if (!preview || !st || preview.departing || button.disabled) return;
        this.update({ sticker: st });
      };
    }
    element('garage-drive').onclick = () => this.confirm(true);
    element('garage-apply').onclick = () => this.confirm(false);
    element('garage-repair').onclick = () => this.begin('repair');
    element('garage-wash').onclick = () => this.begin('wash');
    element('garage-scars-btn').onclick = () => {
      const bar = element('garage-scars-bar');
      bar.hidden = !bar.hidden;
      element('garage-scars-btn').setAttribute('aria-expanded', String(!bar.hidden));
    };
    for (const btn of this.dialog.querySelectorAll<HTMLButtonElement>('#garage-scars-bar [data-scar]')) {
      btn.onclick = () => {
        const side = btn.dataset.scar as DamageSide;
        const s = store.snapshot;
        const g = s.garage;
        if (!g) return;
        const cond = s.fleet[g.vehicle] ?? cleanCar();
        const updated = toggleSideScar(cond, s.scars[g.vehicle], side);
        const nextScars = { ...s.scars };
        if (Object.keys(updated).length > 0) nextScars[g.vehicle] = updated;
        else delete nextScars[g.vehicle];
        saveScars(nextScars);
        store.patch({ scars: nextScars });
        this.render();
      };
    }
    this.dialog.addEventListener('garage-memory-wall', () => {
      if (!this.extras.active) element('garage-journal').click();
    });
    this.dialog.addEventListener('garage-hotspots-ready', () => this.syncHotspotLabels());
    element('garage-lighting').onclick = () => {
      const current = store.snapshot.garage!;
      const cur: GarageLightPreset = current.lighting ?? 'studio';
      const next = garageLights[(garageLights.indexOf(cur) + 1) % garageLights.length]!;
      this.update({ lighting: next });
    };
    element('garage-tray-toggle').onclick = () => {
      const collapsed = this.dialog.classList.toggle('tray-collapsed');
      element('garage-tray-toggle').setAttribute('aria-expanded', String(!collapsed));
      this.render();
    };
    element('garage-lamps').onclick = () => {
      const current = store.snapshot.garage!;
      this.update({ lamps: lamps[(lamps.indexOf(current.lamps)+1)%lamps.length]! });
    };
    element('garage-special').onclick = () => this.update({special: !store.snapshot.garage!.special});
    element('garage-retry').onclick = () => this.commands.retryVehicleLoad();
    let lastLoad = store.snapshot.vehicleLoad;
    let watchingClip = false;
    store.subscribe(s => {
      if (!!s.archived !== watchingClip) {
        watchingClip = !!s.archived;
        if (watchingClip) this.dialog.close();
        else if (s.garage) {
          this.dialog.showModal();
          this.render();
          element('clip-play').focus({preventScroll:true});
        }
      }
      if (s.vehicleLoad === lastLoad) return;
      lastLoad = s.vehicleLoad;
      if (this.dialog.open && s.garage) this.renderLoadState();
    });
    i18n.onChange(() => { if (this.dialog.open) this.render(); });
  }

  private setupPlateEditor(): void {
    const provSel = element('plate-province') as HTMLSelectElement;
    const citySel = element('plate-city') as HTMLSelectElement;
    const codeInput = element('plate-code') as HTMLInputElement;
    for (const p of PROVINCES) {
      const opt = document.createElement('option');
      opt.value = opt.textContent = p;
      provSel.append(opt);
    }
    for (const c of CITY_LETTERS) {
      const opt = document.createElement('option');
      opt.value = opt.textContent = c;
      citySel.append(opt);
    }
    const applyDraft = (next: PlateConfig, updateInput = false) => {
      this.plateDraft = next;
      if (updateInput) {
        provSel.value = next.province;
        citySel.value = next.city;
        codeInput.value = next.code;
        codeInput.maxLength = plateCodeLength(next.style);
      }
      const res = validatePlate(next);
      const err = element('plate-error');
      if (res.ok) {
        err.hidden = true;
        err.textContent = '';
        this.update({ plate: next });
      } else {
        err.hidden = false;
        err.textContent = this.i18n.t('plateErr_' + res.reason);
        this.renderPlatePreview(next);
      }
    };
    const readDraft = (styleOverride?: PlateStyle): PlateConfig => {
      const cur = this.plateDraft ?? this.store.snapshot.garage?.plate ?? defaultPlate(this.store.snapshot.garage!.vehicle);
      const style = styleOverride ?? cur.style;
      const code = normalizePlateCode(codeInput.value, style);
      return { province: provSel.value || cur.province, city: citySel.value || cur.city, code, style };
    };
    provSel.onchange = () => applyDraft(readDraft());
    citySel.onchange = () => applyDraft(readDraft());
    codeInput.oninput = () => {
      const cur = this.plateDraft ?? defaultPlate(this.store.snapshot.garage!.vehicle);
      const cleaned = normalizePlateCode(codeInput.value, cur.style);
      if (codeInput.value !== cleaned) codeInput.value = cleaned;
      applyDraft(readDraft());
    };
    for (const btn of this.dialog.querySelectorAll<HTMLButtonElement>('[data-plate-style]')) {
      btn.onclick = () => {
        const style = btn.dataset.plateStyle as PlateStyle;
        const cur = readDraft(style);
        const targetLen = plateCodeLength(style);
        let code = cur.code;
        if (code.length < targetLen) code = (style === 'green' ? 'D' + code : code).padEnd(targetLen, '8').slice(0, targetLen);
        else if (code.length > targetLen) code = code.slice(0, targetLen);
        applyDraft({ ...cur, style, code }, true);
      };
    }
    element('plate-random').onclick = () => {
      const cur = this.plateDraft ?? this.store.snapshot.garage?.plate ?? defaultPlate(this.store.snapshot.garage!.vehicle);
      applyDraft(randomPlate(cur.style), true);
    };
    element('plate-flip').onclick = () => {
      const g = this.store.snapshot.garage;
      if (!g) return;
      this.update({ inspect: g.inspect === 'plate_rear' ? 'plate_front' : 'plate_rear' });
    };
    element('plate-done').onclick = () => {
      this.editingPlate = false;
      this.plateDraft = undefined;
      this.update({ inspect: undefined });
    };
    element('garage-plate-btn').onclick = () => {
      const g = this.store.snapshot.garage;
      if (!g || g.departing || (g.job && g.job.kind !== 'paint')) return;
      if (drivingProfile(g.vehicle, g.finish) === 'police') return;
      this.editingPlate = !this.editingPlate;
      if (this.editingPlate) {
        const cur = g.plate ?? defaultPlate(g.vehicle);
        this.plateDraft = { ...cur };
        provSel.value = cur.province;
        citySel.value = cur.city;
        codeInput.value = cur.code;
        codeInput.maxLength = plateCodeLength(cur.style);
        element('plate-error').hidden = true;
        this.update({ inspect: 'plate_front' });
      } else {
        this.plateDraft = undefined;
        this.update({ inspect: undefined });
      }
    };
  }

  private renderPlatePreview(plate: PlateConfig): void {
    const chip = element('plate-preview');
    chip.textContent = formatPlate(plate);
    chip.classList.toggle('nev', plate.style === 'green');
    element('plate-style-blue').setAttribute('aria-pressed', String(plate.style === 'blue'));
    element('plate-style-green').setAttribute('aria-pressed', String(plate.style === 'green'));
  }

  private togglePanelOnly(panel: GaragePanel): void {
    const preview = this.store.snapshot.garage;
    if (!preview || preview.departing || !vehicleAssets[preview.vehicle].panels.includes(panel)) return;
    const set = new Set<GaragePanel>(preview.openPanels ?? []);
    if (set.has(panel)) set.delete(panel);
    else set.add(panel);
    this.commands.garageSound('latch');
    this.update({ openPanels: [...set] });
  }

  private toggleViewOrPanel(view: GaragePanel | 'cabin' | 'cabin_rear'): void {
    const preview = this.store.snapshot.garage;
    if (!preview || preview.departing) return;
    if (view === 'cabin' || view === 'cabin_rear') {
      const leaving = preview.inspect === view;
      this.commands.garageSound('latch');
      this.update({ inspect: leaving ? (preview.inspect ? 'exterior' : undefined) : view });
      return;
    }
    const set = new Set<GaragePanel>(preview.openPanels ?? []);
    const opening = !set.has(view);
    if (opening) set.add(view);
    else set.delete(view);
    this.commands.garageSound('latch');
    this.update({
      openPanels: [...set],
      inspect: opening ? view : (preview.inspect === view ? 'exterior' : preview.inspect),
    });
  }

  private step(delta: number): void {
    const index = ids.indexOf(this.store.snapshot.garage!.vehicle);
    this.select(ids[(index + delta + ids.length) % ids.length]!);
  }

  private select(id: PlayerVehicle): void {
    const s = this.store.snapshot;
    const vehicle = garageModel(id);
    if (s.garage?.vehicle !== vehicle) {
      this.stop();
      const saved = s.paints?.[vehicle];
      const finish = id === 'police' ? 'police'
        : (saved && isFinishForVehicle(vehicle, saved) ? saved : 'original');
      this.editingPlate = false;
      this.plateDraft = undefined;
      this.store.patch({garage:{vehicle, finish, lamps:'running', special:false,
        lighting: s.garage?.lighting ?? 'studio', dof: s.garage?.dof ?? false, openPanels: [],
        plate: s.plates?.[vehicle] ?? defaultPlate(vehicle),
        paintMaterial: s.paintMaterials?.[vehicle] ?? 'gloss',
        sticker: s.stickers?.[vehicle] ?? 'none',
        rims:s.wheelStyles?.[vehicle] ?? 'factory', inspect:s.garage?.inspect ? 'exterior' : undefined}});
    }
    this.render();
    this.cars.get(vehicle)!.scrollIntoView({block:'nearest',inline:'nearest'});
  }

  private update(change: Partial<GaragePreview>): void {
    this.store.patch({garage:{ ...this.store.snapshot.garage!, ...change }});
    this.render();
  }

  private stop(): void {
    window.clearTimeout(this.timer);
    this.commands.garageSound();
  }

  private closeDetail(): boolean {
    if (this.extras.back()) return true;
    const g = this.store.snapshot.garage;
    if (!g) return false;
    if (this.editingPlate) {
      this.editingPlate = false;
      this.plateDraft = undefined;
      this.update({ inspect: undefined });
      element('garage-plate-btn').focus({ preventScroll: true });
      return true;
    }
    if (g.inspect === 'cabin' || g.inspect === 'cabin_rear') {
      this.commands.garageSound('latch');
      this.update({ inspect: 'exterior' });
      return true;
    }
    if (!g.inspect && !g.openPanels?.length) return false;
    this.update({ inspect: undefined, openPanels: [] });
    element('garage-inspect').focus({preventScroll:true});
    return true;
  }

  private cancel(): void {
    this.editingPlate = false;
    this.plateDraft = undefined;
    this.extras.back();
    // 原生 close 事件在下一帧才送达。先同步撤销，避免快速重新进库时沿用旧工单。
    this.stop();
    if (this.store.snapshot.garage?.departing) this.departing(false);
    this.store.patch({garage:undefined});
    this.dialog.close();
  }

  private handoff(): void {
    if (!this.store.snapshot.garage?.departing) return;
    this.stop();
    this.commands.startDrive();
    this.store.patch({garage:undefined});
    this.dialog.close();
    this.departing(false);
  }

  private departing(active: boolean): void {
    this.dialog.classList.toggle('departing',active);
    for (const el of this.dialog.querySelectorAll<HTMLElement>('.bay-header,#garage-stage,.bay-console')) {
      el.inert = active;
    }
    const skip = element('garage-skip');
    skip.hidden = !active;
    if (active) skip.focus({preventScroll:true});
  }

  private begin(kind: GarageJob['kind'], change: Partial<GaragePreview> = {}): void {
    const preview = this.store.snapshot.garage;
    if (!preview || !this.dialog.open || (preview.job && preview.job.kind !== 'paint')) return;
    this.stop();
    const duration = jobFrames[kind] * 1000 / 24;
    const job = { kind, duration, started: performance.now(), from: preview.finish };
    this.commands.garageSound(kind);
    this.update({ ...change, job, inspect:undefined, openPanels:[] });
    const label = element('garage-job');
    label.style.setProperty('--duration', duration + 'ms');
    if (!this.dialog.classList.contains('still')) {
      label.getAnimations({subtree:true}).forEach(animation => { animation.currentTime = 0; });
    }
    this.timer = window.setTimeout(() => {
      if (this.dialog.open && this.store.snapshot.garage?.job === job) this.finish();
    },duration);
  }

  private finish(): void {
    const {garage, fleet} = this.store.snapshot;
    if (!garage?.job) return;
    const {vehicle, job} = garage;
    if (job.kind !== 'paint') {
      const value = serviceCar(fleet[vehicle] ?? cleanCar(), job.kind);
      this.store.patch({fleet:saveCondition(fleet, vehicle, value)});
    }
    this.update({job:undefined});
  }

  private confirm(drive: boolean): void {
    if (this.extras.active) return;
    const {garage, paints, result, daily} = this.store.snapshot;
    if (!garage || daily || garage.departing || !this.dialog.open) return;
    this.stop();
    this.finish();
    const next = {...paints, [garage.vehicle]: garage.finish};
    const wheelStyles = {...this.store.snapshot.wheelStyles, [garage.vehicle]: garage.rims ?? 'factory'};
    const plates = { ...this.store.snapshot.plates, [garage.vehicle]: garage.plate ?? defaultPlate(garage.vehicle) };
    const nextMats = { ...this.store.snapshot.paintMaterials, [garage.vehicle]: garage.paintMaterial ?? 'gloss' as PaintMaterial };
    const nextStickers = { ...this.store.snapshot.stickers, [garage.vehicle]: garage.sticker ?? 'none' as StickerStyle };
    savePaints(next);
    saveWheelStyles(wheelStyles);
    savePlates(plates);
    savePaintMaterials(nextMats);
    saveStickers(nextStickers);
    this.editingPlate = false;
    this.plateDraft = undefined;
    const animate = drive && !this.dialog.classList.contains('still');
    if (animate) this.departing(true);
    if (!drive) this.dialog.close();
    this.store.patch({garage:drive ? {...garage,job:undefined,inspect:undefined,openPanels:[],departing:true} : undefined,
      paints:next,wheelStyles,plates,paintMaterials:nextMats,stickers:nextStickers});
    if (result) this.commands.backHome();
    this.commands.setVehicle(drivingProfile(garage.vehicle,garage.finish));
    // 倒计时、碰撞与计分从镜头交接开始。过场只使用首页演示的公路。
    if (drive && !animate) this.handoff();
  }

  private render(): void {
    const {
      vehicle, finish, lamps, special, job, inspect, rims,
      lighting = 'studio', openPanels = [], plate, paintMaterial = 'gloss', sticker = 'none',
    } = this.store.snapshot.garage!;
    const t = (key:string) => this.i18n.t(key);
    const profile = drivingProfile(vehicle,finish);
    const spec = PLAYER_VEHICLES[profile];
    const condition = this.store.snapshot.fleet[vehicle] ?? cleanCar();
    const busy = !!job && job.kind !== 'paint';
    const wear = damagePercent(condition);
    element('garage-wear').textContent = t('garageDamage') + ' ' + wear + '%';
    element('garage-repair').classList.toggle('needs-repair',wear>=80);
    element('garage-dirt').textContent = t('garageDirt') + ' ' + Math.ceil(condition.dirt) + '%';
    const carScars = this.store.snapshot.scars[vehicle];
    const keptCount = carScars ? Object.keys(carScars).length : 0;
    const scarsBtn = element('garage-scars-btn');
    scarsBtn.hidden = wear === 0 && keptCount === 0;
    if (scarsBtn.hidden) element('garage-scars-bar').hidden = true;
    element('garage-scars-count').textContent = keptCount > 0 ? this.i18n.t('garageScarsKept', { count: keptCount }) : t('garageScarsHint');
    for (const side of damageSides) {
      const btn = this.dialog.querySelector<HTMLButtonElement>(`#garage-scars-bar [data-scar="${side}"]`);
      if (!btn) continue;
      const kept = (carScars?.[side] ?? 0) > 0;
      btn.setAttribute('aria-pressed', String(kept));
      btn.disabled = !kept && condition.damage[side] <= 0;
    }
    for (const kind of ['wash','repair']) {
      const button = element('garage-'+kind) as HTMLButtonElement;
      button.setAttribute('aria-busy',String(job?.kind === kind));
      button.setAttribute('aria-disabled',String(busy));
    }
    const status = element('garage-job');
    status.hidden = !job;
    status.textContent = job ? t(({paint:'garagePainting',wash:'garageWashing',repair:'garageRepairing'})[job.kind]) : '';
    this.renderLoadState();
    element('garage-name').textContent = t(vehicles[profile]);
    element('garage-speed').replaceChildren(speedFacts(this.i18n,spec));
    element('garage-paint-name').textContent = t('garagePaint') + ' · ' + t(paintI18nKey(finish, vehicle))
      + (paintMaterial !== 'gloss' ? ' · ' + t('paintMat_' + paintMaterial) : '');
    element('garage-info').textContent = inspect ? t(inspect === 'wheels' ? 'garageRimHelp' : 'garageInspectHelp')
      : this.i18n.t('vehicleHint_'+profile,{speed:spec.maxSpeedKmh,sway:spec.swayAboveKmh ?? 0});
    element('garage-index').textContent = String(ids.indexOf(vehicle)+1).padStart(2,'0') + ' / ' + String(ids.length).padStart(2,'0');
    element('garage-plus').setAttribute('aria-label',t('garageZoomIn'));
    element('garage-minus').setAttribute('aria-label',t('garageZoomOut'));
    const isPolice = profile === 'police';
    if (isPolice && this.editingPlate) {
      this.editingPlate = false;
      this.plateDraft = undefined;
    }
    const plateBtn = element('garage-plate-btn') as HTMLButtonElement;
    plateBtn.disabled = busy || isPolice;
    plateBtn.title = isPolice ? t('plateLockedPolice') : '';
    plateBtn.setAttribute('aria-expanded', String(this.editingPlate));
    this.dialog.classList.toggle('editing-plate', this.editingPlate);
    const platePanel = element('garage-plate-panel');
    platePanel.hidden = !this.editingPlate;
    if (this.editingPlate) {
      this.renderPlatePreview(this.plateDraft ?? plate ?? defaultPlate(vehicle));
    }
    element('garage-lighting').textContent = t('garageLight_' + lighting);
    element('garage-lighting').setAttribute('aria-pressed', String(lighting !== 'studio'));
    const collapsed = this.dialog.classList.contains('tray-collapsed');
    element('garage-tray-toggle').textContent = t(collapsed ? 'garageTrayShow' : 'garageTrayHide');
    element('garage-tray-toggle').setAttribute('aria-expanded', String(!collapsed));
    element('garage-lamps').textContent = t(({off:'garageOff',running:'garageRunning',full:'garageFull'})[lamps]);
    element('garage-lamps').setAttribute('aria-pressed',String(lamps !== 'off'));
    const action = element('garage-special');
    const assets = vehicleAssets[vehicle];
    const inCabin = inspect === 'cabin' || inspect === 'cabin_rear';
    const plateInspect = inspect === 'plate_front' || inspect === 'plate_rear';
    const openSet = new Set<GaragePanel>(openPanels);
    this.dialog.classList.toggle('inspecting',!!inspect && !plateInspect);
    this.dialog.classList.toggle('in-cabin',inCabin);
    element('garage-inspect').setAttribute('aria-expanded',String(!!inspect && !plateInspect));
    element('garage-details').hidden = !inspect || plateInspect;
    for (const button of this.views) {
      const view = button.dataset.view as GaragePanel | 'cabin' | 'cabin_rear';
      const supported = view === 'cabin' || (view === 'cabin_rear' ? vehicle === 'v800' : assets.panels.includes(view));
      button.hidden = !supported;
      if (view === 'hood') button.textContent = t(vehicle === 'su7' ? 'garageFrunk' : 'garageHood');
      else if (view === 'trunk') button.textContent = t(vehicle === 'v800' ? 'garageTailgate' : 'garageTrunk');
      const pressed = view === 'cabin' || view === 'cabin_rear' ? inspect === view : openSet.has(view);
      button.setAttribute('aria-pressed', String(pressed));
    }
    const allOpen = assets.panels.every(p => openSet.has(p));
    const openAllBtn = element('garage-open-all');
    openAllBtn.textContent = t(allOpen ? 'garageCloseAll' : 'garageOpenAll');
    openAllBtn.setAttribute('aria-pressed', String(allOpen));

    // 更新 3D 车身热区标签文案。
    this.syncHotspotLabels();

    // 进舱内专属交互栏：按喇叭、开关灯、开关门与前后备箱、V800 二排切换。
    const cabinBar = element('garage-cabin-bar');
    cabinBar.hidden = !inCabin;
    if (inCabin) {
      const seatBtn = element('cabin-seat');
      seatBtn.hidden = vehicle !== 'v800';
      seatBtn.textContent = t(inspect === 'cabin_rear' ? 'garageCabinFront' : 'garageCabinRear');
      element('cabin-lamps').textContent = t(({off:'garageOff',running:'garageRunning',full:'garageFull'})[lamps]);
      element('cabin-lamps').setAttribute('aria-pressed', String(lamps !== 'off'));
      const doorBtn = element('cabin-door');
      doorBtn.textContent = t(openSet.has('door') ? 'garageCloseDoor' : 'garageOpenDoor');
      doorBtn.setAttribute('aria-pressed', String(openSet.has('door')));
      const hoodBtn = element('cabin-hood');
      hoodBtn.hidden = !assets.panels.includes('hood');
      hoodBtn.textContent = t(vehicle === 'su7' ? 'garageFrunk' : 'garageHood');
      hoodBtn.setAttribute('aria-pressed', String(openSet.has('hood')));
      const trunkBtn = element('cabin-trunk');
      trunkBtn.hidden = !assets.panels.includes('trunk');
      trunkBtn.textContent = t(vehicle === 'v800' ? 'garageTailgate' : 'garageTrunk');
      trunkBtn.setAttribute('aria-pressed', String(openSet.has('trunk')));
    }
    for (const button of this.rims) button.setAttribute('aria-pressed',String(button.dataset.rim === rims));
    for (const button of this.paintMats) {
      button.setAttribute('aria-pressed', String(button.dataset.mat === paintMaterial));
    }
    const journalState = this.store.snapshot.journal;
    for (const button of this.stickers) {
      const st = button.dataset.sticker as StickerStyle;
      const unlocked = stickerUnlocked(journalState, vehicle, st);
      button.disabled = busy || isPolice || (!unlocked && st !== sticker);
      button.title = unlocked ? '' : t('stickerLock_' + st);
      button.setAttribute('aria-pressed', String(!isPolice && st === sticker));
    }
    action.hidden = !assets.action || (assets.action === 'police' && profile !== 'police');
    action.textContent = t(assets.action === 'wing' ? 'garageWing' : 'garagePolice');
    action.setAttribute('aria-pressed',String(special));
    const palette = element('garage-paint');
    const journal = this.store.snapshot.journal;
    const {rewards} = vehicleProgress(journal,vehicle);
    this.extras.render();
    palette.dataset.model = vehicle;
    palette.setAttribute('aria-label', t('garagePaint'));
    element('garage-cars').setAttribute('aria-label',t('chooseVehicle'));
    for (const [id,button] of this.cars) {
      const choice = id === vehicle ? profile : drivingProfile(id,this.store.snapshot.paints?.[id]);
      const photo = button.firstElementChild as HTMLImageElement;
      const src = vehicleAssetUrl(choice === 'police' ? './assets/garage/police.webp' : vehicleAssets[id].thumbnail);
      if (photo.getAttribute('src') !== src) photo.src = src;
      button.children[1]!.textContent = t(vehicles[choice]);
      const role = t('vehicleRole_'+choice);
      button.lastElementChild!.textContent = role;
      button.title = [t(vehicles[choice]),role,t('vehicleStart')+' '+PLAYER_VEHICLES[choice].startSpeedKmh+' km/h'].join(' · ');
      button.classList.toggle('favorite',!!journal.cars[id]?.favorite);
      button.setAttribute('aria-pressed',String(id === vehicle));
    }
    for (const [color, button] of this.paints) {
      button.disabled = busy;
      const reward = rewards.find(r=>r.finish===color);
      button.hidden = !isFinishForVehicle(vehicle, color) ||
        (!!reward && reward.value < reward.goal && color !== finish);
      if (button.hidden) button.disabled = true;
      button.title = t(paintI18nKey(color, vehicle));
      if (color === 'original') {
        const {body,accent} = assets.original;
        button.style.setProperty('--paint', accent ? twoToneSwatch(accent,body) : body);
      }
      if (color === 'police') {
        button.lastElementChild!.textContent = button.title;
      }
      button.setAttribute('aria-label',button.title);
      button.setAttribute('aria-pressed',String(color === finish));
    }
  }

  private syncHotspotLabels(): void {
    const g = this.store.snapshot.garage;
    if (!g) return;
    const t = (key: string) => this.i18n.t(key);
    const keyMap: Record<GaragePanel | 'cabin', string> = {
      cabin: 'garageEnterCabin',
      door: 'garageDoor',
      door_r: 'garageDoorRight',
      door_rl: 'garageDoorRearLeft',
      door_rr: 'garageDoorRearRight',
      slider: 'garageSlider',
      slider_l: 'garageSliderLeft',
      hood: g.vehicle === 'su7' ? 'garageFrunk' : 'garageHood',
      trunk: g.vehicle === 'v800' ? 'garageTailgate' : 'garageTrunk',
      bed: 'garageBed',
    };
    for (const pin of this.dialog.querySelectorAll<HTMLButtonElement>('#garage-hotspots [data-hotspot]')) {
      const id = pin.dataset.hotspot as GaragePanel | 'cabin';
      const text = t(keyMap[id]);
      pin.dataset.label = text;
      pin.setAttribute('aria-label', text);
      const span = pin.querySelector('.bay-hotspot-label');
      if (span) span.textContent = text;
    }
  }

  private renderLoadState(): void {
    const { garage, vehicleLoad } = this.store.snapshot;
    const box = element('garage-load');
    const active = !!garage && !garage.job && !garage.departing && vehicleLoad?.vehicle === garage.vehicle;
    const waiting = !!active && !vehicleLoad?.bodyReady;
    (element('garage-inspect') as HTMLButtonElement).disabled =
      (!!garage?.job && garage.job.kind !== 'paint') || (waiting && !garage?.inspect);
    for (const button of this.views) {
      button.disabled = waiting || (!!active && button.dataset.view==='cabin' && !vehicleLoad?.cockpitReady);
    }
    for (const button of this.rims) button.disabled = waiting;
    box.hidden = !active;
    if (!active || !vehicleLoad) return;
    element('garage-load-text').textContent = this.i18n.t(
      vehicleLoad.status === 'error' ? 'garageLoadFailed' : 'garageLoading',
    );
    const retry = element('garage-retry');
    retry.hidden = vehicleLoad.status !== 'error';
    retry.textContent = this.i18n.t('garageRetry');
  }
}
