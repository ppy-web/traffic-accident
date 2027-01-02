import { favorite, vehicleProgress } from '../app/VehicleJournal';
import {
  finishes, garageLights, photoFilters, vehicleAssets,
  type Finish, type GarageLightPreset, type PhotoFilter,
} from '../app/Garage';
import type { AppCommands, UIStore } from '../app/UIStore';
import { vehicles } from '../platform/i18n/VehicleNames';
import type { I18n } from '../platform/i18n/I18n';
import { element } from './ReviewScreens';
import { ClipShelf } from './ReplayClips';

/** 两种查看方式沿用当前预览，不改选车、车况或出库状态。 */
export class GarageExtras {
  private readonly garage = element('garage');
  private readonly panel = element('garage-dossier');
  private readonly tools = element('photo-tools');
  private readonly stage = element('garage-stage');
  private readonly save = element('photo-save') as HTMLButtonElement;
  private readonly clips:ClipShelf;
  private pointer?: {x:number; y:number};
  private photoShot = 0;

  constructor(private readonly store: UIStore, private readonly i18n: I18n,
    private readonly commands: AppCommands, private readonly tryPaint: (paint: Finish)=>void) {
    this.clips = new ClipShelf(store,i18n,commands);
    element('garage-journal').onclick = () => this.mode(this.panel.hidden ? 'journal' : null);
    element('garage-photo').onclick = () => this.mode('photo');
    element('journal-close').onclick = element('photo-close').onclick = () => this.mode(null);
    element('photo-light').onclick = () => {
      const g = store.snapshot.garage;
      if (!g) return;
      const cur: GarageLightPreset = g.lighting ?? 'studio';
      const next = garageLights[(garageLights.indexOf(cur) + 1) % garageLights.length]!;
      store.patch({ garage: { ...g, lighting: next } });
      this.syncPhotoBar();
    };
    element('photo-pose').onclick = () => {
      const g = store.snapshot.garage;
      if (!g) return;
      const cur = typeof g.frogPose === 'number' ? g.frogPose : 0;
      store.patch({ garage: { ...g, frogPose: (cur + 1) % 6 } });
      this.syncPhotoBar();
    };
    element('photo-filter').onclick = () => {
      const g = store.snapshot.garage;
      if (!g) return;
      const cur: PhotoFilter = g.photoFilter ?? 'none';
      const next = photoFilters[(photoFilters.indexOf(cur) + 1) % photoFilters.length]!;
      store.patch({ garage: { ...g, photoFilter: next } });
      this.syncPhotoBar();
    };
    element('photo-shot').onclick = () => {
      const g = store.snapshot.garage;
      if (!g) return;
      this.photoShot = (this.photoShot + 1) % 4;
      if (this.photoShot === 0) {
        store.patch({ garage: { ...g, inspect: undefined, openPanels: [] } });
      } else if (this.photoShot === 1) {
        store.patch({ garage: { ...g, inspect: 'plate_front', openPanels: [] } });
      } else if (this.photoShot === 2) {
        store.patch({ garage: { ...g, inspect: undefined, openPanels: [...vehicleAssets[g.vehicle].panels] } });
      } else {
        store.patch({ garage: { ...g, inspect: 'cabin', openPanels: [] } });
      }
      this.syncPhotoBar();
    };
    element('photo-dof').onclick = () => {
      const g = store.snapshot.garage;
      if (!g) return;
      store.patch({ garage: { ...g, dof: !g.dof } });
      this.syncPhotoBar();
    };
    element('journal-favorite').onclick = () => {
      const {journal,garage} = store.snapshot;
      if (!garage) return;
      store.patch({journal:favorite(journal,garage.vehicle)});
      this.render();
    };
    this.save.onclick = () => void this.exportPhoto();
    this.stage.addEventListener('pointerdown',e=>{
      if (!this.tools.hidden) this.pointer = {x:e.clientX,y:e.clientY};
    });
    this.stage.addEventListener('pointerup',e=>{
      const start = this.pointer;
      this.pointer = undefined;
      if (!this.tools.hidden && start && Math.hypot(e.clientX-start.x,e.clientY-start.y)<6) {
        this.tools.classList.toggle('concealed');
      }
    });
    this.tools.addEventListener('focusin',()=>this.tools.classList.remove('concealed'));
  }

  get active(): boolean { return !this.tools.hidden || !this.panel.hidden; }

  back(): boolean {
    if (!this.active) return false;
    this.mode(null);
    return true;
  }

  private mode(value: 'journal'|'photo'|null): void {
    const wasPhoto = !this.tools.hidden;
    const photo = value==='photo', journal = value==='journal';
    if (!journal) this.clips.hide();
    this.panel.hidden = !journal;
    this.tools.hidden = !photo;
    this.tools.classList.remove('concealed');
    this.garage.classList.toggle('photo-mode',photo);
    this.garage.classList.toggle('journal-mode',journal);
    this.stage.inert = journal;
    this.garage.querySelector<HTMLElement>('.bay-console')!.inert = !!value;
    element('garage-journal').setAttribute('aria-expanded',String(journal));
    if (journal) {
      this.render();
      this.panel.scrollTop = 0;
      element('journal-favorite').focus({preventScroll:true});
    } else if (photo) {
      this.syncPhotoBar();
      element('photo-status').textContent = this.i18n.t('photoTip');
      this.stage.focus({preventScroll:true});
    } else {
      const g = this.store.snapshot.garage;
      if (wasPhoto && g) {
        this.photoShot = 0;
        this.store.patch({ garage: { ...g, frogPose: undefined, photoFilter: undefined } });
      }
      element(wasPhoto ? 'garage-photo' : 'garage-journal').focus({preventScroll:true});
    }
  }

  private syncPhotoBar(): void {
    const g = this.store.snapshot.garage;
    if (!g) return;
    const lighting: GarageLightPreset = g.lighting ?? 'studio';
    const pose = typeof g.frogPose === 'number' ? g.frogPose : 0;
    const filter: PhotoFilter = g.photoFilter ?? 'none';
    element('photo-light').textContent = this.i18n.t('garageLight_' + lighting);
    element('photo-pose').textContent = this.i18n.t('photoPose_' + pose);
    element('photo-filter').textContent = this.i18n.t('photoFilter_' + filter);
    element('photo-shot').textContent = this.i18n.t('photoShot_' + this.photoShot);
    element('photo-dof').setAttribute('aria-pressed', String(!!g.dof));
  }

  render(): void {
    const {garage,journal} = this.store.snapshot;
    if (garage && !this.tools.hidden) this.syncPhotoBar();
    if (!garage || this.panel.hidden) return;
    this.clips.render();
    const {stats,rewards} = vehicleProgress(journal,garage.vehicle);
    const t = (key:string) => this.i18n.t(key);
    const format = (n:number) => n.toLocaleString(this.i18n.current,{maximumFractionDigits:2});
    element('journal-car').textContent = t(vehicles[garage.vehicle]);
    const star = element('journal-favorite');
    star.textContent = (stats.favorite ? '★ ' : '☆ ')+t(stats.favorite ? 'journalStarred' : 'journalStar');
    star.setAttribute('aria-pressed',String(stats.favorite));
    this.garage.querySelector('[data-car="'+garage.vehicle+'"]')?.classList.toggle('favorite',stats.favorite);
    const cells = [
      ['journalTrips',format(stats.trips)],['journalMeters',format(stats.meters/1000)+' km'],
      ['journalPeak',format(stats.peakKmh)+' km/h'],['journalPasses',format(stats.overtakes)],
      ['journalClean',format(stats.cleanMeters/1000)+' km'],['journalHits',format(stats.collisions)],
      ['journalJudge',format(stats.bestJudge)],['journalClassic',format(stats.bestClassic)],
    ] as const;
    element('journal-stats').replaceChildren(...cells.map(([key,value])=>{
      const cell = document.createElement('div'), label = document.createElement('dt'), number = document.createElement('dd');
      label.textContent = t(key);
      number.textContent = value;
      cell.append(label,number);
      return cell;
    }));
    element('journal-rewards').replaceChildren(...rewards.map(r=>{
      const button = document.createElement('button');
      button.type = 'button';
      button.style.setProperty('--swatch',finishes[r.finish]);
      const title = document.createElement('strong'), detail = document.createElement('small');
      title.textContent = t('paint_'+r.finish);
      const unlocked = r.value >= r.goal;
      detail.textContent = unlocked ? t('journalTry') :
        t(r.label)+' · '+format(Math.floor(r.value*100)/100)+' / '+r.goal;
      button.disabled = !unlocked || !!(garage.job && garage.job.kind!=='paint');
      button.setAttribute('aria-pressed',String(garage.finish===r.finish));
      button.onclick = () => { this.mode(null); this.tryPaint(r.finish); };
      button.append(title,detail);
      return button;
    }));
    element('journal-note').textContent = t(journal.temporary ? 'journalTemporary' : 'journalNote');
  }

  private async exportPhoto(): Promise<void> {
    const current = this.store.snapshot.garage;
    if (!current || this.save.disabled || this.tools.hidden) return;
    const status = element('photo-status');
    this.save.disabled = true;
    try {
      const canvas = this.commands.captureGaragePhoto();
      const blob = await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
      if (!blob) throw Error('No image data');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'highway-judge-'+current.vehicle+'-'+Date.now()+'.png';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      status.textContent = this.i18n.t('photoDone');
    } catch {
      status.textContent = this.i18n.t('photoFail');
    } finally {
      this.save.disabled = false;
    }
  }
}
