import { nextExit, type AppCommands, type HudSnapshot, type ItemKind } from '../app/UIStore';
import type { I18n } from '../platform/i18n/I18n';
import { element } from './ReviewScreens';
import { RollingNumber } from './RollingNumber';
import './styles/judge.css';

const icons: Record<ItemKind, string> = {
  'grapple-net': '<path d="M4 4h16l2 9-10 9L2 13zM4 4l13 13M20 4 7 17M2 13l9-9m11 9-9-9M8 4l-2 9h12L16 4"/>',
  juggernaut: '<path d="M12 2 3 6v6q1 7 9 10 8-3 9-10V6zM7 12l4 4 6-8"/>',
  'oil-banana': '<path d="M12 2v6Q11 18 2 17l4-4 3-8m3 3q6 11 10 8l-5-4-3-8m-2 6 1 10-4 2 1-9"/>',
  missile: `<g transform="rotate(45 12 12)" stroke="none">
    <path fill="#ff8b21" d="M9.6 19Q9.4 22 12 25.8Q14.6 22 14.4 19Z"/>
    <path fill="#fff3a5" d="M10.6 19 12 23.5 13.4 19Z"/>
    <path fill="#8494a9" d="M9.5 16H14.5V19.6H9.5Z"/>
    <path fill="#ff4733" d="M5 17 10 11H14L19 17V21L14 18H10L5 21Z"/>
    <path fill="#ffcb36" d="M5 17 6.3 15.5V20.2L5 21ZM19 17 17.7 15.5V20.2L19 21Z"/>
    <path fill="#f8fafb" d="M9 5H15V17H9Z"/>
    <path fill="#afc7d8" d="M13.6 5H15V17H13.6Z"/>
    <path fill="#ff4733" d="M9 5Q9 1 12-1.7Q15 1 15 5ZM9 15H15V18H9ZM9 11 12 9 15 11V13L12 11 9 13Z"/>
    <path fill="#ffcb36" d="M9 6H15V7.5H9Z"/>
    <path fill="#fff" d="M10 4Q10 2 11.7.5L11 4Z"/>
  </g>`,
  emp: '<path d="M14 2 7 13h4l-1 9 7-12h-4zM6 6a8 8 0 0 0 0 12m12 0a8 8 0 0 0 0-12"/>',
  frog: '<path fill="#f5c542" d="M4 17C2 12 7 12 6 7 6 1 18 1 18 7c-1 5 4 5 2 10-1 5-15 5-16 0Z"/><path stroke="#432" d="M11 10h2"/><g fill="#14232e" stroke="#6ca65b"><circle cx="9" cy="7" r="1.6"/><circle cx="15" cy="7" r="1.6"/></g><ellipse fill="#efe0b9" cx="12" cy="16" rx="5" ry="3"/>',
};

function notice(box: HTMLElement, message: string, fraction: number): void {
  box.hidden = !message;
  if (!message) return;
  const label = box.firstElementChild!;
  if (label.textContent !== message) label.textContent = message;
  box.style.setProperty('--portion', String(Math.max(0, Math.min(1, fraction))));
}

/** 仅显示固定步结果，不在界面推演弹道或更改积分。 */
export class JudgeHud {
  private readonly slots = [element('item-slot-0'), element('item-slot-1'), element('item-slot-2')];
  private readonly use = element('touch-item') as HTMLButtonElement;
  private readonly banner = element('capture-banner');
  private readonly mission = element('mission-badge');
  private readonly pursuit = element('pursuit-notice');
  private readonly ramp = element('ramp-notice');
  private readonly edgeLeft = document.getElementById('target-offscreen-left');
  private readonly edgeRight = document.getElementById('target-offscreen-right');
  private skipped = '';
  private readonly picked = element('item-picked');
  private readonly counts = [0,0,0];
  private readonly bounty = new RollingNumber();
  private readonly amount = document.createElement('b');
  private lastTime = -1;
  private missionUntil = 0;
  private pickedUntil = 0;

  constructor(private readonly i18n: I18n, commands: AppCommands) {
    this.slots.forEach((slot, i) => slot.onclick = () => commands.selectItem(i));
    this.use.onclick = commands.useItem;
    this.banner.onclick = () => {
      this.skipped = this.banner.dataset.event ?? '';
      this.banner.hidden = true;
    };
  }

  render(s: HudSnapshot): void {
    const c = s.combat;
    const rack = element('item-rack');
    const exit = s.result?.reason === 'exit';
    if (s.highlight) {
      const badge = document.querySelector<HTMLElement>('.crash-badge')!;
      badge.classList.toggle('exit', exit);
      badge.lastElementChild!.textContent = this.i18n.t(exit ? 'exitCoasting' : 'crashTag');
    }
    rack.hidden = !c || s.gameMode !== 'arcade' || s.home || (!!s.result && !s.replay);
    if (!c || rack.hidden) {
      this.skipped = '';
      this.picked.hidden = true;
      this.lastTime = -1;
      this.bounty.reset();
      this.mission.hidden = this.banner.hidden = this.pursuit.hidden = this.ramp.hidden = true;
      if (this.edgeLeft) this.edgeLeft.hidden = true;
      if (this.edgeRight) this.edgeRight.hidden = true;
      return;
    }
    const reset = this.lastTime < 0 || s.simTime < this.lastTime || s.simTime-this.lastTime > 1;
    this.lastTime = s.simTime;
    if (reset) {
      this.pickedUntil = 0;
      this.missionUntil = s.simTime+3;
    }
    const m = c.mission;
    const done = m?.completedAt !== undefined;
    this.mission.hidden = !m || (done && s.simTime - m.completedAt! > 3);
    if (m) {
      const text = done ? '★ ' + this.i18n.t('missionDone')
        : '◇ ' + this.i18n.t('mission-' + m.kind) + '  ' + m.progress + '/' + m.goal;
      if (this.mission.textContent !== text) {
        this.mission.textContent = text;
        this.missionUntil = s.simTime+3;
      }
      if (!done) this.mission.hidden = s.simTime > this.missionUntil;
      this.mission.classList.toggle('earned', done);
    }
    this.slots.forEach((slot, i) => {
      const item = c.slots[i];
      const label = item ? `${this.i18n.t('judgeItem-' + item.kind)} ×${item.count}` : this.i18n.t('judgeSlotEmpty');
      const selected = i === c.selected;
      const delta = (item?.count ?? 0)-this.counts[i]!;
      this.counts[i] = item?.count ?? 0;
      if (!reset && item && delta > 0 && !s.replay) {
        this.picked.textContent = '◆ '+this.i18n.t('judgeItem-'+item.kind)+' +'+delta;
        this.pickedUntil = s.simTime+2;
      }
      const shield = item?.kind === 'juggernaut' ? (c.shieldSec ?? 0)/5 : 0;
      const supply = c.pit && c.pit.servicedAt === undefined ? c.pit.elapsed : 0;
      const cooldown = shield || (supply > 0 && supply < 1 ? 1-supply : 0);
      slot.classList.toggle('cooling',cooldown>0);
      if (cooldown) slot.style.setProperty('--cooling',cooldown.toFixed(2)+'turn');
      if (slot.title !== label) {
        slot.title = label;
        slot.setAttribute('aria-label', label);
        slot.innerHTML = item
          ? '<svg viewBox="0 0 24 24" aria-hidden="true">' + icons[item.kind] + '</svg><span class="item-count">' + item.count + '</span>'
          : String(i + 1);
      }
      if (slot.getAttribute('aria-pressed') !== String(selected)) slot.setAttribute('aria-pressed', String(selected));
    });
    this.picked.hidden = s.replay || s.simTime >= this.pickedUntil;
    const item = c.slots[c.selected];
    const shield = c.shieldSec ?? 0;
    rack.classList.toggle('shielded', shield > 0);
    if (shield > 0) rack.dataset.shield = '◆ ' + shield.toFixed(1) + ' s';
    this.use.disabled = !item || s.replay || (item.kind === 'juggernaut' && shield > 0) || (item.kind === 'grapple-net' && !c.lock);
    const name = this.i18n.t(item ? 'judgeItem-' + item.kind : 'useItem');
    if (this.use.firstElementChild!.textContent !== name) this.use.firstElementChild!.textContent = name;
    const p = c.pursuit;
    this.banner.hidden = !p || p.status !== 'capture' || this.skipped === p.id || s.paused || s.replay || s.simTime - (p.end ?? 0) >= 1.85;
    if (!this.banner.hidden && p) {
      this.banner.dataset.event = p.id;
      this.banner.classList.toggle('quiet', s.reducedMotion);
    }
    this.pursuit.classList.toggle('boss',!!p?.boss);
    this.pursuit.classList.toggle('truck',p?.kind==='truck');
    if (!p || p.end !== null) {
      this.bounty.reset();
      notice(this.pursuit, p?.status === 'escaped' ? this.i18n.t('targetEscaped') : '', 0);
      if (this.edgeLeft) this.edgeLeft.hidden = true;
      if (this.edgeRight) this.edgeRight.hidden = true;
    } else {
      const gap = s.targetGap ?? 0;
      const headline = this.i18n.t('targetWanted', { kind: this.i18n.t('target-' + (p.boss ?? p.kind)), bounty: '#' });
      const detail = p.counter ? this.i18n.t('counter-' + p.counter) : (gap < 0 ? '▼ ' : '▲ ') + Math.abs(gap) + ' m';
      const [prefix,suffix] = headline.split('#');
      const message = (suffix ?? '')+' · '+detail+' · '+Math.ceil(p.hp)+' HP';
      const label = this.pursuit.firstElementChild!;
      if (label.childNodes.length!==3 || label.firstChild?.textContent!==prefix) {
        label.replaceChildren(prefix ?? '',this.amount,message);
      } else if (label.lastChild?.textContent!==message) label.lastChild!.textContent = message;
      this.bounty.show(this.amount,p.bounty,s.reducedMotion || s.replay,this.i18n.current);
      this.pursuit.hidden = false;
      this.pursuit.style.setProperty('--portion',String(Math.max(0,p.hp/p.maxHp)));
      if (this.edgeLeft) this.edgeLeft.hidden = s.targetOffscreen !== 'left';
      if (this.edgeRight) this.edgeRight.hidden = s.targetOffscreen !== 'right';
    }

    const meters = s.distanceKm * 1000;
    const upcoming = nextExit(meters);
    const remaining = upcoming === null ? Infinity : upcoming - meters;
    const pit = c.pit;
    const gap = pit ? pit.center - meters : Infinity;
    if (pit?.servicedAt !== undefined && s.simTime - pit.servicedAt < 2.5) {
      notice(this.ramp, this.i18n.t('pitDone'), 1);
    } else if (pit && pit.servicedAt === undefined && gap <= 1000 && gap >= -40) {
      const label = pit.elapsed > 0 ? this.i18n.t('pitRepair') :
        this.i18n.t('pitApproach', { meters: Math.max(0, Math.ceil(gap - 40)) });
      notice(this.ramp, label, pit.elapsed);
    } else if (s.rampMeters) {
      notice(this.ramp, this.i18n.t('rampOn', { meters: Math.ceil(80 - s.rampMeters) }), s.rampMeters / 80);
    } else if (meters >= 20000 && meters < 20400) {
      notice(this.ramp, this.i18n.t('rainWarning'), (meters - 20000) / 400);
    } else if (remaining <= 2000) {
      notice(this.ramp, '↗ ' + this.i18n.t('rampCountdown', { meters: Math.ceil(remaining) }), 1 - remaining / 2000);
    } else {
      notice(this.ramp, meters >= 30000 && meters < 30200 ? this.i18n.t('endlessAlert') : '', 1);
    }
  }
}
