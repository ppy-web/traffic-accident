import { clipVersion, deleteClip, loadClip, readClipInfo, type ClipInfo } from '../app/ReplayLibrary';
import type { GarageModel } from '../app/Garage';
import type { AppCommands, HudSnapshot, UIStore } from '../app/UIStore';
import type { I18n } from '../platform/i18n/I18n';

const button = (id:string) => document.getElementById(id) as HTMLButtonElement;

export class ReplaySave {
  private readonly save = button('clip-save');
  private generation = 0;
  private replace?:string;
  private reset?:number;

  constructor(private i18n:I18n,private commands:AppCommands) {
    this.save.onclick = () => void this.write();
  }

  show(s:HudSnapshot):void {
    this.generation++;
    window.clearTimeout(this.reset);
    this.replace = undefined;
    this.save.hidden = !!s.archived || s.replayDuration<=0;
    this.save.disabled = false;
    this.save.removeAttribute('aria-busy');
    this.save.textContent = this.i18n.t('clipSave');
  }

  private async write():Promise<void> {
    if (this.save.hasAttribute('aria-busy')) return;
    const gen = this.generation;
    this.save.setAttribute('aria-busy','true');
    window.clearTimeout(this.reset);
    this.save.textContent = this.i18n.t('clipWriting');
    const result = await this.commands.saveReplay(this.replace).catch(()=>({status:'failed' as const}));
    if (gen!==this.generation) return;
    this.save.removeAttribute('aria-busy');
    this.replace = result.status==='replace' ? result.trip : undefined;
    this.save.disabled = result.status==='saved' || result.status==='tooLarge';
    this.save.textContent = this.i18n.t(({
      saved:'clipSaved',tooLarge:'clipLarge',failed:'clipFailed',stale:'clipFailed',replace:'clipReplace',deleted:'clipFailed',
    })[result.status]);
    if (this.replace) this.reset = window.setTimeout(()=>{
      this.replace = undefined;
      this.save.textContent = this.i18n.t('clipSave');
    },5000);
  }
}

export class ClipShelf {
  private readonly text = document.getElementById('clip-info')!;
  private readonly play = button('clip-play');
  private readonly remove = button('clip-delete');
  private serial = 0;
  private info?:ClipInfo;
  private id?:GarageModel;
  private confirm?:number;
  private pending = false;
  private status = 'clipEmpty';

  constructor(private store:UIStore, private i18n:I18n, private commands:AppCommands) {
    this.play.onclick = () => void this.open();
    this.remove.onclick = () => void this.drop();
  }

  hide():void {
    this.serial++;
    this.id = undefined;
    this.info = undefined;
    this.pending = false;
    this.disarm();
  }

  private disarm():void {
    window.clearTimeout(this.confirm);
    this.confirm = undefined;
  }

  render():void {
    const preview = this.store.snapshot.garage;
    if (!preview) return;
    if (preview.vehicle !== this.id) {
      this.hide();
      this.id = preview.vehicle;
      this.status = 'clipLoading';
      void this.fetch(this.id,this.serial);
    }
    const info = this.info;
    const valid = info?.version===clipVersion && this.status==='ready';
    this.play.hidden = !valid;
    this.remove.hidden = !info;
    this.play.disabled = this.pending || !!preview.job;
    this.remove.disabled = this.pending;
    this.remove.textContent = this.i18n.t(this.confirm===undefined ? 'clipDelete' : 'clipConfirm');
    this.text.textContent = valid
      ? new Date(info.date).toLocaleString(this.i18n.current,{dateStyle:'medium',timeStyle:'short'})
        +' · '+info.duration.toFixed(1)+' s · '+(info.bytes/1048576).toFixed(2)+' MiB'
      : this.i18n.t(this.status);
  }

  private async fetch(id:GarageModel,serial:number):Promise<void> {
    try {
      const info = await readClipInfo(id);
      if (serial!==this.serial) return;
      this.info = info;
      this.status = !info ? 'clipEmpty' : info.version===clipVersion && Number.isFinite(info.duration)
        && Number.isFinite(info.date) && Number.isFinite(info.bytes) ? 'ready' : 'clipIncompatible';
    } catch {
      if (serial!==this.serial) return;
      this.status = 'clipUnavailable';
    }
    this.render();
  }

  private async open():Promise<void> {
    if (!this.info || !this.id || this.pending) return;
    const serial = this.serial;
    this.disarm();
    this.pending = true;
    this.render();
    try {
      const clip = await loadClip(this.id,this.info.trip);
      if (serial!==this.serial) return;
      this.pending = false;
      if (!this.commands.playClip(clip)) this.render();
    } catch {
      if (serial!==this.serial) return;
      this.pending = false;
      this.status = 'clipIncompatible';
      this.render();
    }
  }

  private async drop():Promise<void> {
    if (!this.info || !this.id || this.pending) return;
    if (this.confirm===undefined) {
      this.confirm = window.setTimeout(()=>{ this.disarm(); this.render(); },5000);
      this.render();
      return;
    }
    this.disarm();
    const serial = this.serial;
    this.pending = true;
    this.render();
    try {
      const result = await deleteClip(this.id,this.info.trip);
      if (serial!==this.serial) return;
      if (result.status!=='deleted') throw Error('Clip changed');
      this.info = undefined;
      this.status = 'clipEmpty';
      button('journal-close').focus({preventScroll:true});
    } catch {
      if (serial!==this.serial) return;
      this.status = 'clipError';
    }
    this.pending = false;
    this.render();
  }
}
