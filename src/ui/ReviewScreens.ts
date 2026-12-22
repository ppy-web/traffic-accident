import { pickArcadePersona, type AppCommands, type Biome, type HudSnapshot, type Incident, type Result } from '../app/UIStore';
import type { I18n } from '../platform/i18n/I18n';
import { iconMarkup } from './icons';

export const element = (id: string) => document.getElementById(id)!;
export const segments: Record<Biome, string> = { plain: 'segPlains', mountain: 'segMountain', suburb: 'segSuburb' };
const incidents = {
  suddenBrake: 'incA',
  cutIn: 'incB',
  fallingCargo: 'incC',
  etrikeSwerve: 'incM',
  ebikeWeave: 'incN',
  wrongWay: 'incO',
  reversingCar: 'incP',
};
const reasons = { normal: 'endNormal', severe: 'endHeavy', scrap: 'endScrap' };
const impacts = { traffic: 'hitTraffic', guardrail: 'hitRail', debris: 'hitDebris', unknown: 'hitOther' };
const scoreRows = [
  ['scoreCar',40,'deductCarDamage'], ['scoreOccupant',25,'deductCabinImpact'],
  ['scoreOthers',15,'deductOtherTraffic'], ['scoreReaction',10,'deductSlowReaction'],
  ['scoreManeuver',10,'deductManeuver'],
] as const;
const km = (meters: number) => (meters / 1000).toFixed(2) + ' km';
const pct = (value: number) => Math.round(value) + '%';
const seconds = (s: number) => s.toFixed(2) + ' s';
const time = (s: number) => {
  const tenths = Math.round(s * 10);
  const minutes = String(Math.floor(tenths / 600)).padStart(2,'0');
  return minutes + ':' + ((tenths % 600) / 10).toFixed(1).padStart(4,'0');
};
const reaction = (i: Incident) => i.firstInput === null ? '—' : seconds(i.firstInput - (i.firstVisible ?? i.start));

function node(tag: string, text = '', className = ''): HTMLElement {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (className) n.className = className;
  return n;
}
function stat(title: string, value: string) {
  const n = node('div');
  n.append(node('span',title),node('strong',value));
  return n;
}

export class ReviewScreens {
  private readonly timeline = element('timeline') as HTMLDialogElement;
  private readonly seek = element('replay-seek') as HTMLInputElement;
  private readonly rate = element('replay-rate') as HTMLSelectElement;
  private shown: Result | null = null;
  private shownLocale = '';
  private shownMode = '';
  private previousReplay = false;
  private original: Incident | null = null;
  private savedRecords: HudSnapshot['records'] = null;

  constructor(private readonly i18n: I18n, private readonly commands: AppCommands) {
    const click = (id: string, run: () => void) => element(id).addEventListener('click',run);
    click('btn-restart', commands.restart);
    click('btn-result-home', commands.backHome);
    click('btn-skip', commands.skipHighlight);
    click('btn-replay', commands.startReplay);
    click('btn-replay-exit', commands.exitReplay);
    click('btn-replay-view', commands.toggleView);
    click('btn-replay-play', commands.toggleReplay);
    click('btn-practice-exit', commands.exitPractice);
    click('btn-practice-again', () => { if (this.original) commands.retryIncident(this.original.id); });
    click('btn-timeline', () => this.timeline.showModal());
    click('btn-close-timeline', () => this.timeline.close());
    this.seek.addEventListener('input', () => commands.seekReplay(this.seek.valueAsNumber));
    this.rate.addEventListener('change', () => commands.setReplayRate(Number(this.rate.value)));
  }

  private t = (key: string, params?: Record<string, number | string>) => this.i18n.t(key,params);

  render(s: HudSnapshot): void {
    const result = s.result;
    const comparison = !!s.practiceOriginal && !!result;
    const changed = this.shown !== result || this.shownLocale !== this.i18n.current;
    this.original = s.practiceOriginal;
    element('result-overlay').hidden = !result || s.replay || s.highlight || comparison;
    element('practice-result').hidden = !comparison;
    element('replay-bar').hidden = !s.replay;
    element('highlight').hidden = !s.highlight;
    if (this.savedRecords !== s.records || this.shownLocale !== this.i18n.current || this.shownMode !== s.gameMode) {
      this.history(s);
    }
    if (changed) {
      if (comparison && result.incident) this.compare(s.practiceOriginal!,result.incident);
      else if (result) this.summary(result);
      else {
        element('timeline-events').replaceChildren();
        if (this.timeline.open) this.timeline.close();
      }
    }
    if (result && s.replay) this.player(s, result, changed || !this.previousReplay);
    this.previousReplay = s.replay;
    this.shown = result;
    this.shownLocale = this.i18n.current;
    this.shownMode = s.gameMode;
  }

  private outcome(inc: Incident): string {
    if (inc.outcome === 'avoided') return this.t('outcomeAvoided');
    if (inc.outcome === 'collision') return this.t(inc.severe ? 'outcomeSevere' : 'outcomeMinor');
    return this.t('outcomeInterrupted');
  }

  private summary(r: Result): void {
    const scored = r.score !== null;
    const isArcade = r.gameMode === 'arcade';
    element('result-overlay').classList.toggle('unscored', !scored);
    element('result-overlay').classList.toggle('arcade-mode', scored && isArcade);
    element('result-title').textContent = this.t(scored ? 'resultTitle' : 'resultUnscoredTitle');
    element('result-reason').textContent = this.t(reasons[r.reason]);
    element('result-distance').textContent = km(r.distanceMeters);
    element('result-damage').textContent = pct(r.damagePct);
    element('result-damage').classList.toggle('negative',r.damagePct > 0);
    element('result-avoided').textContent = String(r.avoidedCount);
    for (const id of ['result-scored','avoided-stat','showroom','damage-zones','result-incident']) element(id).hidden = !scored;
    element('result-unscored').hidden = scored;
    element('btn-replay').hidden = !r.replayAvailable;
    element('btn-timeline').hidden = !r.incidents.length;
    if (!scored) return;
    element('replay-label').textContent = this.t(r.incident ? 'replayLast' : 'replayCrash');
    element('arcade-hero-panel').hidden = !isArcade;
    element('classic-score-panel').hidden = isArcade;
    element('result-score').textContent = String(r.score);
    element('result-grade').replaceChildren(node('b',r.grade!),node('span',this.t('grade' + r.grade)));
    if (isArcade) {
      const funScore = r.funScore ?? 0;
      const persona = pickArcadePersona(r);
      element('result-fun-score').textContent = funScore.toLocaleString();
      element('result-arcade-distance').textContent = km(r.distanceMeters);
      element('result-avg-speed').textContent = this.t('avgSpeedLabel', { kmh: r.avgSpeedKmh ?? 0 });
      element('result-arcade-rank').replaceChildren(
        node('b', persona.tier),
        node('span', '【' + this.t(persona.titleKey) + '】'),
      );
      element('result-arcade-grid').replaceChildren(
        stat(this.t('topSpeedTitle'), (r.topSpeedKmh ?? 0) + ' km/h'),
        stat(this.t('justiceTitle'), String(r.rogueClearedCount ?? 0)),
        stat(this.t('nearMissTitle'), String(r.nearMissCount ?? 0)),
        stat(this.t('maxComboTitle'), (r.maxCombo ?? 1) + '×'),
      );
      element('result-persona-note').textContent = this.t(persona.noteKey);
    }
    element('drag-caption').textContent = this.t(r.damagePct > 0 ? 'drag360' : 'drag360Clean');
    const regions = { front: 'damageFront', left: 'damageLeft', right: 'damageRight', rear: 'damageRear' };
    element('damage-zones').replaceChildren(...(Object.keys(regions) as (keyof typeof regions)[]).map(key => {
      const amount = r.damage[key];
      const label = this.t(regions[key]);
      element('pin-' + key).textContent = label + ' ' + pct(amount);
      const n = stat(label, pct(amount));
      if (amount > 0) n.classList.add('negative');
      return n;
    }));
    element('result-components').replaceChildren(...scoreRows.map(([label,max,penalty],i) => {
      const points = r.components[i]!;
      const delta = (max - points).toFixed(1);
      const row = node('div','','score-row');
      const title = node('div',this.t(label));
      const value = node('strong',String(points));
      value.append(node('small',' / ' + max));
      title.append(value);
      const track = node('div','','score-track');
      const bar = node('i');
      bar.style.width = points / max * 100 + '%';
      track.append(bar);
      row.append(title,track,node('small',points === max ? this.t('fullPoints') : this.t(penalty,{ value: delta })));
      return row;
    }));
    const last = r.incident;
    const baseLine = last ?
      [this.t('incidentCount',{ n:r.incidents.length }),this.t(incidents[last.type]),this.outcome(last),
        ...(last.firstInput === null ? [] : [this.t('retryReaction') + ' ' + reaction(last)])].join(' · ') :
      r.collisionCount > 0
        ? [this.t(impacts[r.lastImpact ?? 'unknown']), this.t('hitCount', { n: r.collisionCount })].join(' · ')
        : this.t('arcadeFreeRun');
    element('result-incident').textContent = baseLine;
    element('timeline-events').replaceChildren(...r.incidents.map((inc,index) => this.card(inc,index,inc.id === last?.id)));
  }

  private card(inc: Incident,index: number,last: boolean): HTMLElement {
    const card = node('article','','event-card');
    const header = node('header');
    const visual = node('div','', 'event-picture ' + inc.type);
    visual.dataset.side = inc.direction ?? 'front';
    visual.innerHTML = iconMarkup('carTop') + iconMarkup('carTop') + '<i></i>';
    const title = node('div');
    title.append(node('h3',String(index + 1).padStart(2,'0') + '  ' + this.t(incidents[inc.type])),
      node('small',this.t(segments[inc.biome ?? 'plain']) + ' · ' + inc.speedKmh + ' km/h'));
    header.append(visual,title,node('strong',this.outcome(inc),inc.outcome));
    const track = node('div','','event-track');
    const action = inc.action === 'brake' ? 'keyBrake' : inc.action ?? 'noAction';
    const first = inc.firstVisible ?? inc.start;
    track.append(stat(time(first),this.t(incidents[inc.type] + 'Desc')),
      stat(inc.firstInput === null ? '—' : '+' + reaction(inc),this.t(action)),
      stat(time(inc.contact ?? inc.end ?? first),this.outcome(inc) + ' · ' + this.t('retryDamage') + ' ' + pct(inc.damageDelta)));
    const bottom = node('footer');
    const audit = node('small',this.t('eventBill',{
      reaction: inc.reactionPoints ?? 0,
      maneuver: inc.maneuverPoints ?? 0,
    }));
    bottom.append(audit);
    const addButton = (key: string, fn: () => void) => {
      const btn = node('button',this.t(key),'chamfer-box');
      btn.addEventListener('click', () => { this.timeline.close(); fn(); });
      bottom.append(btn);
    };
    if (last) addButton('replayLast',this.commands.startReplay);
    addButton('retryThis',() => this.commands.retryIncident(inc.id));
    card.append(header,track,bottom);
    return card;
  }

  private compare(original: Incident, attempt: Incident): void {
    const body = node('div','','comparison');
    body.append(node('span',this.t(incidents[original.type])),node('strong',this.t('retryOriginal')),node('strong',this.t('retryCurrent')));
    for (const [label,format] of [
      ['retryDamage',(i: Incident) => pct(i.damageDelta)],
      ['retryReaction',reaction],
      ['retryOutcome',(i: Incident) => this.outcome(i)],
    ] as const) body.append(node('span',this.t(label)),node('b',format(original)),node('b',format(attempt)));
    element('practice-comparison').replaceChildren(body);
  }

  private player(s: HudSnapshot, r: Result, refresh: boolean): void {
    this.seek.value = String(s.replayProgress);
    this.rate.value = String(s.replayRate);
    const show = (id: string, text: string) => {
      const n = element(id);
      if (n.textContent !== text) n.textContent = text;
    };
    show('replay-time',s.replaySeconds.toFixed(1) + ' / ' + s.replayDuration.toFixed(1) + ' s');
    show('replay-speed',s.speedKmh + ' km/h');
    show('replay-damage',pct(s.damagePct));
    show('btn-replay-play',this.t(s.replayPlaying ? 'pause' : 'play'));
    if (!refresh) return;
    show('replay-badge',this.t(r.incident ? 'replayLast' : 'replayCrash'));
    const i = r.incident;
    const markers = element('replay-markers');
    const ticks = element('replay-ticks');
    ticks.replaceChildren();
    markers.replaceChildren();
    const point = (key: string, t?: number | null) => {
      if (t === null || t === undefined || s.replayDuration <= 0) return;
      const progress = Math.max(0, Math.min(1,(t - s.replayStart) / s.replayDuration));
      const tick = node('i');
      tick.style.left = progress * 100 + '%';
      ticks.append(tick);
      const label = node('button',this.t(key) + ' ' + (progress * s.replayDuration).toFixed(1) + ' s');
      label.addEventListener('click',() => this.commands.seekReplay(progress));
      markers.append(label);
    };
    point('markerStart',i?.firstVisible ?? r.risk?.firstVisible);
    point('markerInput',i?.firstInput ?? r.risk?.firstInput);
    point(i?.contact != null || r.risk ? 'contact' : i?.outcome === 'avoided' ? 'resolved' : 'outcomeInterrupted',
      i?.contact ?? i?.end ?? r.risk?.contact);
  }

  private history(s: HudSnapshot): void {
    const records = this.savedRecords = s.records;
    if (!records) return;
    element('records-warn').hidden = s.storageAvailable;
    element('records-empty').hidden = !!records.recent.length;
    element('records-content').hidden = !records.recent.length;
    const best = records.best;
    const arcadeFocus = s.gameMode === 'arcade' || best.funScore !== undefined;
    element('records-bests').replaceChildren(
      arcadeFocus
        ? stat(this.t('bestDistance'), km(best.distanceMeters))
        : stat(this.t('bestScore'), String(best.score ?? '—')),
      arcadeFocus
        ? stat(this.t('bestFunScore'), best.funScore !== undefined ? best.funScore.toLocaleString() : '—')
        : stat(this.t('bestDistance'), km(best.distanceMeters)),
      stat(this.t('bestAvoided'), String(best.avoided)),
    );
    const date = new Intl.DateTimeFormat(this.i18n.current,{ dateStyle:'short',timeStyle:'short' });
    element('records-list').replaceChildren(...records.recent.map(r => {
      const row = node('div','','history-row');
      const desc = node('div');
      const isArcadeRow = r.gameMode === 'arcade' || r.funScore !== undefined;
      desc.append(node('strong',date.format(r.endedAt)),node('small',[
        this.t(reasons[r.reason]),
        r.lastType ? this.t(incidents[r.lastType]) : (isArcadeRow ? this.t('modeArcade') : this.t('beforeIncident')),
        ...(r.topSpeedKmh ? [r.topSpeedKmh + ' km/h'] : []),
        this.t('hitCount',{ n:r.impacts }),
      ].join(' · ')));
      const lead = isArcadeRow
        ? node('b', (r.funScore ?? 0).toLocaleString(), 'arcade-pts-badge')
        : node('b', r.score + '  ' + r.grade);
      row.append(lead, desc, stat(this.t('distance'),km(r.distanceMeters)),
        stat(this.t('damage'),pct(r.damagePct)),stat(this.t('avoided'),String(r.avoided)));
      return row;
    }));
  }
}
