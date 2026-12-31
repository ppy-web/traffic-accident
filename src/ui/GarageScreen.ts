import {
  drivingProfile, finishAccents, finishes, garageModel, isFinishForVehicle, savePaints,
  SU7_ORIGINAL_SWATCH, V800_ORIGINAL_SWATCH,
  type Finish, type GarageModel, type GaragePreview,
} from '../app/Garage';
import { PLAYER_VEHICLES, type AppCommands, type PlayerVehicle, type UIStore } from '../app/UIStore';
import type { I18n } from '../platform/i18n/I18n';
import { vehicleAssetUrl } from '../platform/assets/AssetPipeline';
import { vehicles } from '../platform/i18n/VehicleNames';
import { element } from './ReviewScreens';
import './styles/garage.css';

const ids = (Object.keys(vehicles) as PlayerVehicle[]).filter(id => id !== 'police');
const colors = Object.keys(finishes) as Finish[];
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

  constructor(private store: UIStore, private i18n: I18n, private commands: AppCommands) {
    for (const id of ids) {
      const button = document.createElement('button');
      button.dataset.car = id;
      const photo = document.createElement('img');
      photo.alt = '';
      photo.src = vehicleAssetUrl('./assets/garage/' + id + '.webp');
      button.append(photo, document.createElement('span'));
      button.onclick = () => this.select(id);
      this.cars.set(id, button);
      element('garage-cars').append(button);
    }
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
        const keepSpecial = current.vehicle !== 'sedan-v1' || color === 'police';
        this.update({ finish: color, special: keepSpecial && current.special });
      };
      this.paints.set(color, button);
      element('garage-paint').append(button);
    }
    for (const id of ['btn-garage','btn-result-garage']) {
      element(id).onclick = () => {
        const s = store.snapshot;
        if (s.loading || s.daily || s.practiceOriginal || s.highlight || s.replay || (!s.home && !s.result)) return;
        this.dialog.classList.toggle('still',s.reducedMotion);
        this.dialog.showModal();
        this.select(s.vehicle);
        element('garage-stage').focus({preventScroll:true});
      };
    }
    window.addEventListener('resize', () => {
      const selected = store.snapshot.garage?.vehicle;
      if (selected) this.cars.get(selected)?.scrollIntoView({block:'nearest',inline:'nearest'});
    });
    this.dialog.onclose = () => {
      if (!this.dialog.open && store.snapshot.garage) store.patch({garage: undefined});
    };
    this.dialog.addEventListener('garage-step', e => this.step((e as CustomEvent<number>).detail));
    this.dialog.onkeydown = e => {
      if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        this.step(e.key === 'PageUp' ? -1 : 1);
      }
    };
    element('garage-back').onclick = () => this.dialog.close();
    element('garage-drive').onclick = () => this.confirm(true);
    element('garage-apply').onclick = () => this.confirm(false);
    element('garage-lamps').onclick = () => {
      const current = store.snapshot.garage!;
      this.update({ lamps: lamps[(lamps.indexOf(current.lamps)+1)%lamps.length]! });
    };
    element('garage-special').onclick = () => this.update({special: !store.snapshot.garage!.special});
    i18n.onChange(() => { if (this.dialog.open) this.render(); });
  }

  private step(delta: number): void {
    const index = ids.indexOf(this.store.snapshot.garage!.vehicle);
    this.select(ids[(index + delta + ids.length) % ids.length]!);
  }

  private select(id: PlayerVehicle): void {
    const s = this.store.snapshot;
    const vehicle = garageModel(id);
    if (s.garage?.vehicle !== vehicle) {
      const saved = s.paints?.[vehicle];
      const finish = id === 'police' ? 'police'
        : (saved && isFinishForVehicle(vehicle, saved) ? saved : 'original');
      this.store.patch({garage:{vehicle, finish, lamps:'running', special:false}});
    }
    this.render();
    this.cars.get(vehicle)!.scrollIntoView({block:'nearest',inline:'nearest'});
  }

  private update(change: Partial<GaragePreview>): void {
    this.store.patch({garage:{ ...this.store.snapshot.garage!, ...change }});
    this.render();
  }

  private confirm(drive: boolean): void {
    const {garage, paints, result, daily} = this.store.snapshot;
    if (!garage || daily || !this.dialog.open) return;
    const next = {...paints, [garage.vehicle]: garage.finish};
    savePaints(next);
    this.dialog.close();
    this.store.patch({garage:undefined, paints:next});
    if (result) this.commands.backHome();
    this.commands.setVehicle(drivingProfile(garage.vehicle,garage.finish));
    if (drive) this.commands.startDrive();
  }

  private render(): void {
    const {vehicle,finish,lamps,special} = this.store.snapshot.garage!;
    const t = (key:string) => this.i18n.t(key);
    const profile = drivingProfile(vehicle,finish);
    const spec = PLAYER_VEHICLES[profile];
    element('garage-name').textContent = t(vehicles[profile]);
    element('garage-speed').textContent = t('garageTop') + '  ' + spec.maxSpeedKmh + ' km/h';
    element('garage-paint-name').textContent = t('garagePaint') + ' · ' + t(paintI18nKey(finish, vehicle));
    element('garage-info').textContent = this.i18n.t('vehicleHint_'+profile,{speed:spec.maxSpeedKmh,sway:spec.swayAboveKmh ?? 0});
    element('garage-index').textContent = String(ids.indexOf(vehicle)+1).padStart(2,'0') + ' / ' + String(ids.length).padStart(2,'0');
    element('garage-plus').setAttribute('aria-label',t('garageZoomIn'));
    element('garage-minus').setAttribute('aria-label',t('garageZoomOut'));
    element('garage-lamps').textContent = t(({off:'garageOff',running:'garageRunning',full:'garageFull'})[lamps]);
    element('garage-lamps').setAttribute('aria-pressed',String(lamps !== 'off'));
    const action = element('garage-special');
    action.hidden = profile !== 'su7' && profile !== 'police';
    action.textContent = t(vehicle === 'su7' ? 'garageWing' : 'garagePolice');
    action.setAttribute('aria-pressed',String(special));
    const palette = element('garage-paint');
    palette.dataset.model = vehicle;
    palette.setAttribute('aria-label', t('garagePaint'));
    for (const [id,button] of this.cars) {
      button.lastElementChild!.textContent = t(vehicles[id]);
      button.setAttribute('aria-pressed',String(id === vehicle));
    }
    for (const [color, button] of this.paints) {
      button.hidden = !isFinishForVehicle(vehicle, color);
      button.title = t(paintI18nKey(color, vehicle));
      if (color === 'original') {
        if (vehicle === 'v800') {
          button.style.setProperty('--paint', twoToneSwatch(V800_ORIGINAL_SWATCH.top, V800_ORIGINAL_SWATCH.bottom));
        } else if (vehicle === 'su7') {
          button.style.setProperty('--paint', SU7_ORIGINAL_SWATCH);
        } else {
          button.style.removeProperty('--paint');
        }
      }
      if (color === 'police') {
        button.lastElementChild!.textContent = button.title;
      }
      button.setAttribute('aria-label',button.title);
      button.setAttribute('aria-pressed',String(color === finish));
    }
  }
}
