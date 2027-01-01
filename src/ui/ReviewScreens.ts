import { persona, personaValues, pickArcadePersona, wreckReserve, type AppCommands, type Biome, type HudSnapshot, type Incident, type Result } from '../app/UIStore';
import { vehicles } from '../platform/i18n/VehicleNames';
import { inResultGarage } from '../app/Garage';
import type { I18n } from '../platform/i18n/I18n';
import { iconMarkup } from './icons';
import { ReplaySave } from './ReplayClips';

export const element = (id: string) => document.getElementById(id)!;
export const segments: Record<Biome, string> = { plain: 'segPlains', mountain: 'segMountain', suburb: 'segSuburb' };
const incidents = {
  suddenBrake: 'incA',
  cutIn: 'incB',
  fallingCargo: 'incC',
  nailBlowout: 'incD',
  slowBlockade: 'incF',
  tunnelAccident: 'incI',
  rearTruck: 'incJ',
  slipperySkid: 'incK',
  etrikeSwerve: 'incM',
  ebikeWeave: 'incN',
  wrongWay: 'incO',
  reversingCar: 'incP',
  pursuit: 'incPursuit',
};
const reasons = {
  normal: 'endNormal', severe: 'endHeavy', scrap: 'endScrap',
  arrested: 'endArrested', policeCrash: 'endPoliceCrash', exit: 'judgeExit',
};
const bestLabels = { judgeScore: 'judgePoints', stageReached: 'judgeStage', captureCount: 'judgeCaptures' };
const stoppedByPolice = (r: Result) => r.reason === 'arrested' || r.reason === 'policeCrash';
const replayLabel = (r: Result) => stoppedByPolice(r) || r.reason === 'exit' ? 'replayEnd' : r.incident ? 'replayLast' : 'replayCrash';
const impacts = { traffic: 'hitTraffic', guardrail: 'hitRail', debris: 'hitDebris', unknown: 'hitOther' };
const scoreRows = [
  ['scoreCar',40,'deductCarDamage'], ['scoreOccupant',25,'deductCabinImpact'],
  ['scoreOthers',15,'deductOtherTraffic'], ['scoreReaction',10,'deductSlowReaction'],
  ['scoreManeuver',10,'deductManeuver'],
] as const;
const km = (meters: number) => (meters / 1000).toFixed(2) + ' km';
const pct = (value: number) => Math.round(value) + '%';
const seconds = (s: number) => s.toFixed(2) + ' s';
function driveHighlight(r: Result): [string, number | string, string] {
  const h = r.highlights;
  if (h) {
    const length = (key: string, meters: number): [string, number | string, string] =>
      meters >= 1000 ? [key,(meters / 1000).toFixed(2),'km'] : [key,Math.round(meters),'m'];
    if (r.reason === 'arrested' || h.longestWrongWay >= 1500) return length('longestWrongWay', h.longestWrongWay);
    if (h.brakeFailed) return length('failedBrakeDistance',h.metersWithoutBrakes);
    if (h.swaySeconds >= 1) return ['swayDuration', h.swaySeconds.toFixed(1), 's'];
    if (h.reverseMeters >= 1) return length('reverseDistance',h.reverseMeters);
    if (h.longestWrongWay >= 1) return length('longestWrongWay',h.longestWrongWay);
  }
  return ['topSpeedTitle', Math.max(r.topSpeedKmh ?? 0, h?.peakKmh ?? 0), 'km/h'];
}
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
  private readonly overlay = element('result-overlay');
  private readonly details = element('result-details');
  private readonly toggle = element('btn-result-details');
  private readonly sheet = element('result-sheet');
  private readonly seek = element('replay-seek') as HTMLInputElement;
  private readonly rate = element('replay-rate') as HTMLSelectElement;
  private shown: Result | null = null;
  private shownLocale = '';
  private shownMode = '';
  private previousReplay = false;
  private readonly clipSave:ReplaySave;
  private original: Incident | null = null;
  private savedRecords: HudSnapshot['records'] = null;
  private celebrated: Result | null = null;
  private animationFrame = 0;

  constructor(private readonly i18n: I18n, private readonly commands: AppCommands) {
    this.clipSave = new ReplaySave(i18n,commands);
    const click = (id: string, run: () => void) => element(id).addEventListener('click',run);
    click('btn-restart', commands.restart);
    click('btn-poster', () => void this.downloadPoster());
    click('btn-result-details', () => this.showDetails(this.details.hidden));
    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || this.overlay.hidden || this.details.hidden || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      this.toggle.click();
      this.toggle.focus({preventScroll:true});
    });
    click('btn-result-home', commands.backHome);
    click('btn-skip', () => {
      if (this.shown?.reason === 'exit') this.celebrated = this.shown;
      commands.skipHighlight();
    });
    click('btn-skip-celebration', () => this.stopCelebration());
    click('btn-replay', commands.startReplay);
    click('btn-replay-exit', commands.exitReplay);
    click('btn-replay-view', commands.toggleView);
    click('btn-replay-play', commands.toggleReplay);
    click('btn-practice-exit', commands.exitPractice);
    click('btn-practice-again', () => { if (this.original) commands.retryIncident(this.original.id); });
    click('btn-timeline', () => {
      this.timeline.showModal();
      const bar = document.getElementById('gamepad-prompt-bar');
      if (bar) this.timeline.append(bar);
    });
    click('btn-close-timeline', () => this.timeline.close());
    this.timeline.addEventListener('close', () => {
      const bar = document.getElementById('gamepad-prompt-bar');
      const app = document.getElementById('app');
      if (bar && app && bar.parentElement === this.timeline) app.append(bar);
    });
    this.seek.addEventListener('input', () => commands.seekReplay(this.seek.valueAsNumber));
    this.rate.addEventListener('change', () => commands.setReplayRate(Number(this.rate.value)));
  }

  private t = (key: string, params?: Record<string, number | string>) => this.i18n.t(key,params);

  private showDetails(open: boolean): void {
    this.details.hidden = !open;
    this.toggle.setAttribute('aria-expanded',String(open));
    this.toggle.querySelector<HTMLElement>('[data-i18n="resultDetails"]')!.hidden = open;
    this.toggle.querySelector<HTMLElement>('[data-i18n="resultCollapse"]')!.hidden = !open;
    this.sheet.tabIndex = open ? 0 : -1;
    this.sheet.scrollTop = 0;
  }

  render(s: HudSnapshot): void {
    const result = s.result;
    if (!result && !s.practiceOriginal) this.celebrated = null;
    const comparison = !!s.practiceOriginal && !!result;
    const changed = this.shown !== result || this.shownLocale !== this.i18n.current;
    this.original = s.practiceOriginal;
    const hidden = !inResultGarage(s);
    this.overlay.hidden = hidden;
    if (this.animationFrame && (hidden || changed || s.reducedMotion)) this.stopCelebration();
    element('practice-result').hidden = !comparison;
    element('replay-bar').hidden = !s.replay;
    element('highlight').hidden = !s.highlight;
    if (this.savedRecords !== s.records || this.shownLocale !== this.i18n.current || this.shownMode !== s.gameMode) {
      this.history(s);
    }
    if (changed && !s.archived) {
      if (comparison && result.incident) {
        const attempt = result.incidents.find(i => i.id === s.practiceOriginal!.id) ?? result.incident;
        this.compare(s.practiceOriginal!, attempt, result);
      }
      else if (result) this.summary(result, s);
      else {
        element('timeline-events').replaceChildren();
        if (this.timeline.open) this.timeline.close();
      }
    }
    if (!hidden && result?.reason === 'exit' && this.celebrated !== result) {
      this.celebrated = result;
      if (!s.reducedMotion && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.celebrate(result, s);
    }
    if (result && s.replay) this.player(s, result, changed || !this.previousReplay);
    this.previousReplay = s.replay;
    this.shown = result;
    this.shownLocale = this.i18n.current;
    this.shownMode = s.gameMode;
  }

  private outcome(inc: Incident): string {
    if (inc.type === 'pursuit') return this.t(inc.pursuitOutcome === 'capture' ? 'judgeCaught' : 'judgeEscaped');
    if (inc.outcome === 'avoided') return this.t('outcomeAvoided');
    if (inc.outcome === 'collision') return this.t(inc.severe ? 'outcomeSevere' : 'outcomeMinor');
    return this.t('outcomeInterrupted');
  }

  private stageName(stage?: number): string {
    if (!stage) return this.t('judgeUnknown');
    return stage === 4 ? this.t('judgeEndless') : this.t('judgeStageNumber', { n: stage });
  }

  private async downloadPoster(): Promise<void> {
    const button = element('btn-poster') as HTMLButtonElement;
    if (button.disabled) return;
    const result = this.shown;
    const caption = element('poster-caption');
    button.disabled = true;
    let status: string;
    try {
      await this.commands.savePoster();
      status = 'posterReady';
    } catch {
      status = 'posterRetry';
    } finally { button.disabled = false; }
    if (this.shown !== result) return;
    caption.textContent = this.t(status);
    button.classList.add('poster-status');
    window.clearTimeout(this.posterTimer);
    this.posterTimer = window.setTimeout(() => {
      button.classList.remove('poster-status');
      caption.textContent = this.t('posterSave');
    }, 2400);
  }

  private posterTimer = 0;

  private summary(r: Result, s: HudSnapshot): void {
    window.clearTimeout(this.posterTimer);
    element('btn-poster').classList.remove('poster-status');
    element('poster-caption').textContent = this.t('posterSave');
    const scored = r.score !== null;
    const isArcade = r.gameMode === 'arcade';
    const police = stoppedByPolice(r);
    const award = pickArcadePersona(r);
    const values = personaValues(r);
    const title = this.t(award.titleKey);
    const line = this.t(award.noteKey, values);
    if (this.shown !== r) this.showDetails(false);
    this.overlay.classList.toggle('still',s.reducedMotion);
    const heading = scored ? (isArcade ? 'judgeTitle' : 'resultTitle') : 'resultUnscoredTitle';
    const daily = s.daily;
    const badge = element('result-daily-stats');
    badge.hidden = element('daily-result').hidden = !daily;
    if (daily) badge.textContent = this.t('dailyStats', {
      day: daily.day.slice(4,6) + '/' + daily.day.slice(6),
      count: daily.attempts, score: daily.bestScore.toLocaleString(this.i18n.current),
    }) + (daily.saved ? '' : '  ·  ' + this.t('dailyTemporary'));
    element('btn-restart').querySelector('span')!.textContent = this.t(daily ? 'dailyAgain' : 'restartDrive');
    element('result-title').textContent = this.t(police ? 'gameOver' : heading);
    element('result-reason').hidden = !scored;
    element('result-reason').textContent = [
      ...(r.stageReached ? [this.stageName(r.stageReached)] : []),
      this.t(reasons[r.reason], { km: r.exitedAt ?? '—' }),
    ].join(' · ');
    element('result-distance-label').textContent = this.t((r.highlights?.longestWrongWay ?? 0) >= 1 ? 'forwardDistance' : 'distance');
    element('result-distance').textContent = r.distanceMeters < 100
      ? Math.round(r.distanceMeters) + ' m' : km(r.distanceMeters);
    element('result-damage').textContent = pct(r.damagePct);
    element('result-damage').classList.toggle('negative',r.damagePct > 0);
    element('result-avoided').textContent = String(r.avoidedCount);
    for (const id of ['result-scored','avoided-stat','result-incident','result-persona-note','result-driving','btn-poster']) {
      element(id).hidden = !scored;
    }
    element('garage-result-name').textContent = this.t(vehicles[r.vehicle ?? s.vehicle]);
    element('btn-result-garage').hidden = !!daily;
    element('result-extras').hidden = element('driving-stats').hidden = !isArcade || !scored;
    element('result-unscored').hidden = element('result-unscored-note').hidden = scored;
    element('btn-replay').hidden = !r.replayAvailable;
    element('btn-timeline').hidden = !r.incidents.length;
    element('replay-label').textContent = this.t(replayLabel(r));
    element('btn-replay').title = this.t(replayLabel(r));
    element('drag-caption').textContent = this.t(r.damagePct > 0 ? 'drag360' : 'drag360Clean');
    const regions = { front: 'damageFront', left: 'damageLeft', right: 'damageRight', rear: 'damageRear' };
    element('damage-zones').replaceChildren(...(Object.keys(regions) as (keyof typeof regions)[]).map(key => {
      const amount = r.damage[key];
      const label = this.t(regions[key]);
      const detail = amount>100 ? this.t('damageCrushed') : pct(amount);
      element('pin-' + key).textContent = label + ' ' + detail;
      const n = stat(label,detail);
      if (amount > 0) n.classList.add('negative');
      return n;
    }));
    const [label,value,unit] = driveHighlight(r);
    element('result-highlight-label').textContent = this.t(label);
    element('result-highlight').replaceChildren(String(value), node('small',' ' + unit));
    element('result-avg-speed').querySelector('strong')!.textContent = r.avgSpeedKmh === undefined ? '—' : r.avgSpeedKmh + ' km/h';
    const early = element('result-early-persona');
    early.hidden = scored || !(r.highlights?.brakeFailed || r.highlights?.swaySeconds ||
      (r.highlights?.reverseMeters ?? 0) >= 15 || r.highlights?.recovery === 'recovered');
    if (!early.hidden) early.replaceChildren(node('b', title), line);
    if (!scored) return;
    element('result-persona-note').replaceChildren(...(isArcade ? [] : [node('b', title)]), line);
    element('arcade-hero-panel').hidden = !isArcade;
    element('classic-score-panel').hidden = isArcade;
    element('driving-components').hidden = !isArcade;
    element('result-components').hidden = isArcade;
    element('result-score').textContent = String(r.score);
    element('result-grade').replaceChildren(node('b',r.grade!),node('span',police ? '' : this.t('grade' + r.grade)));
    if (isArcade) {
      const funScore = Math.max(0, r.funScore ?? 0);
      element('result-fun-score').textContent = (r.judgeScore ?? funScore).toLocaleString(this.i18n.current);
      element('result-factor').textContent = funScore.toLocaleString(this.i18n.current) + ' × ' + (r.mission?.completedAt !== undefined
          ? '(' + (r.stageMultiplier! - .3).toFixed(1) + ' + 0.3★)' : (r.stageMultiplier ?? 1).toFixed(1));
      element('result-rating').textContent = this.t('judgeRating', { n: r.score! });
      const newBests = daily ? [] : s.records?.recent[0]?.newBests ?? [];
      const badges = element('result-badges');
      badges.hidden = !newBests.length;
      badges.replaceChildren(node('b', this.t('judgeRecord')), newBests.map(k => this.t(bestLabels[k])).join(' · '));
      element('result-arcade-rank').replaceChildren(
        node('b', r.grade!),
        node('span', title),
      );
      const parts = r.judgeComponents;
      element('judge-criteria').hidden = !parts;
      if (parts) {
        element('judge-criteria').replaceChildren(
          stat(this.t('judgeStrikes'), parts.strikes + ' / 40'),
          stat(this.t('judgeCondition'), parts.condition + ' / 30'),
          stat(this.t('judgeAchievements'), parts.achievements + ' / 30'),
        );
      }
      element('result-arcade-grid').replaceChildren(
        stat(this.t('judgeCaptures'), String(r.captureCount ?? 0)),
        stat(this.t('justiceTitle'), String(r.rogueClearedCount ?? 0)),
        stat(this.t('judgeHits'), String(r.validHitCount ?? 0)),
        stat(this.t('maxComboTitle'), (r.maxCombo ?? 1) + '×'),
      );
      element('driving-stats').replaceChildren(
        ...(label === 'topSpeedTitle' ? [] : [stat(this.t('topSpeedTitle'), values.speed + ' km/h')]),
        stat(this.t('nearMissTitle'), String(r.nearMissCount ?? 0)),
      );
    }
    element(isArcade ? 'driving-components' : 'result-components').replaceChildren(...scoreRows.map(([label,max,penalty],i) => {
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
        ...(last.firstInput === null ? [] : [this.t(last.type === 'pursuit' ? 'judgeFirstHit' : 'retryReaction') + ' ' + reaction(last)])].join(' · ') :
      r.collisionCount > 0
        ? [this.t(impacts[r.lastImpact ?? 'unknown']), this.t('hitCount', { n: r.collisionCount })].join(' · ')
        : '';
    element('result-incident').hidden = !police && !baseLine;
    element('result-incident').textContent = police ? this.t(r.reason + 'Note', values) : baseLine;
    element('timeline-events').replaceChildren(...r.incidents.map((inc,index) => this.card(inc,index,!police && r.reason !== 'exit' && r.replayAvailable && inc.id === last?.id)));
  }

  /** 只在首次查看驶出结果时播放。结算已经封存，动画期间所有操作仍然可用。 */
  private celebrate(result: Result, s: HudSnapshot): void {
    const score = element('result-fun-score');
    const confetti = element('result-confetti');
    const count = { Q0: 12, Q1: 22, Q2: 36, Q3: 48 }[s.qualityTier];
    const colors = ['#f5d94e', '#9de8f7', '#ff8e78', '#fff'];
    for (let i = 0; i < count; i++) {
      const ribbon = node('i');
      const side = i % 2 === 0 ? 1 : -1;
      ribbon.style.left = side === 1 ? '4%' : '96%';
      ribbon.style.background = colors[i % colors.length]!;
      ribbon.style.setProperty('--dx', side * (4 + i * 37 % 72) + 'vw');
      ribbon.style.setProperty('--dy', -(35 + i * 23 % 54) + 'vh');
      ribbon.style.animationDelay = i * 41 % 230 + 'ms';
      confetti.append(ribbon);
    }
    element('btn-skip-celebration').hidden = false;
    let started: number | undefined;
    const format = new Intl.NumberFormat(this.i18n.current);
    score.textContent = '0';
    const tick = (now: number) => {
      // 从高速回库时，先让成绩随车库淡入，纸带和计分留到玩家看得见时播放。
      if (started === undefined) {
        const opacity = this.overlay.style.getPropertyValue('--bay-opacity');
        if (opacity && Number(opacity) < .65) {
          this.animationFrame = requestAnimationFrame(tick);
          return;
        }
        started = now;
        this.overlay.classList.add('celebrating');
      }
      const elapsed = Math.max(0, now - started);
      const fraction = 1 - (1 - Math.min(1, elapsed / 300)) ** 3;
      score.textContent = format.format(Math.round((result.judgeScore ?? 0) * fraction));
      if (elapsed >= 1900) this.stopCelebration();
      else this.animationFrame = requestAnimationFrame(tick);
    };
    this.animationFrame = requestAnimationFrame(tick);
  }

  private stopCelebration(): void {
    cancelAnimationFrame(this.animationFrame);
    this.animationFrame = 0;
    this.overlay.classList.remove('celebrating');
    element('btn-skip-celebration').hidden = true;
    element('result-confetti').replaceChildren();
    element('result-fun-score').textContent = (this.celebrated?.judgeScore ?? 0).toLocaleString(this.i18n.current);
  }

  private card(inc: Incident,index: number,last: boolean): HTMLElement {
    const card = node('article','','event-card');
    const header = node('header');
    const visual = node('div','', 'event-picture ' + inc.type);
    visual.dataset.side = inc.direction ?? 'front';
    visual.innerHTML = iconMarkup('carTop') + iconMarkup('carTop') + '<i></i>';
    const title = node('div');
    const heading = node('h3', String(index + 1).padStart(2, '0') + '  ' + this.t(incidents[inc.type]));
    if (inc.pairedWith) heading.append(node('span', this.t('dualHazardTag'), 'paired-tag'));
    title.append(heading,
      node('small',this.t(segments[inc.biome ?? 'plain']) + ' · ' + (inc.speedKmh?.toFixed(0) ?? '—') + ' km/h'));
    header.append(visual,title,node('strong',this.outcome(inc),inc.outcome));
    const track = node('div','','event-track');
    const action = inc.action === 'brake' ? 'keyBrake' : inc.action ?? 'noAction';
    const first = inc.firstVisible ?? inc.start;
    const pursuit = inc.type === 'pursuit';
    if (pursuit) {
      track.append(
        stat(time(inc.start), this.t('judgeWarrant')),
        stat(inc.firstInput === null ? '—' : time(inc.firstInput), this.t(inc.firstInput === null ? 'judgeMissed' : 'judgeFirstHit')),
        stat(time(inc.end ?? first), this.t(inc.pursuitOutcome === 'capture' ? 'judgeExplosion' : 'judgeEscaped')),
      );
    } else {
      track.append(stat(time(first),this.t(incidents[inc.type] + 'Desc')),
        stat(inc.firstInput === null ? '—' : '+' + reaction(inc),this.t(action)),
        stat(time(inc.contact ?? inc.end ?? first),this.outcome(inc) + ' · ' + this.t('retryDamage') + ' ' + pct(inc.damageDelta)));
    }
    const bottom = node('footer');
    const audit = node('small',pursuit ? this.t(inc.bounty === 3 ? 'judgeBoss' : inc.bounty === 2 ? 'judgeElite' : 'judgeRegular')
      + ' · ' + this.t('retryDamage') + ' ' + pct(inc.damageDelta) : this.t('eventBill',{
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

  private compare(original: Incident, attempt: Incident, result: Result): void {
    const body = node('div','','comparison');
    body.append(node('span',this.t(incidents[original.type])),node('strong',this.t('retryOriginal')),node('strong',this.t('retryCurrent')));
    for (const [label,format] of [
      ['retryDamage',(i: Incident) => pct(i.damageDelta)],
      [original.type === 'pursuit' ? 'judgeFirstHit' : 'retryReaction',reaction],
      ['retryOutcome',(i: Incident) => i === attempt && stoppedByPolice(result) ? this.t(reasons[result.reason]) : this.outcome(i)],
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
    show('replay-speed',(s.reversing ? 'R ' : '') + s.speedKmh + ' km/h');
    const reserve = (s.archived?.mode ?? s.gameMode)==='arcade' ? wreckReserve(s.damageZones) : null;
    show('replay-damage',reserve!==null
      ? '100% · '+this.t('wreckReserve')+' '+reserve : pct(s.damagePct));
    show('replay-play-label',this.t(s.replayPlaying ? 'pause' : 'play'));
    if (!refresh) return;
    this.clipSave.show(s);
    show('replay-badge',this.t(s.archived ? 'clipTitle' : replayLabel(r)));
    const i = stoppedByPolice(r) ? null : r.incident;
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
      label.dataset.progress = String(progress);
      label.addEventListener('click',() => this.commands.seekReplay(progress));
      markers.append(label);
    };
    if (stoppedByPolice(r) || r.reason === 'exit') {
      point(r.reason === 'exit' ? 'judgeOffRamp' : reasons[r.reason], s.replayStart + s.replayDuration);
      return;
    }
    if (i?.type === 'pursuit') {
      point('judgeWarrant', i.start);
      point('judgeFirstHit', i.firstInput);
      point(i.pursuitOutcome === 'capture' ? 'judgeCaught' : 'judgeEscaped', i.end);
      return;
    }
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
    const arcadeFocus = s.gameMode === 'arcade' || best.judgeScore !== undefined;
    const unknown = this.t('judgeUnknown');
    const label = (value?: number) => value?.toLocaleString(this.i18n.current) ?? unknown;
    const legacy = element('records-legacy');
    legacy.hidden = !arcadeFocus;
    if (arcadeFocus) {
      element('records-bests').replaceChildren(
        stat(this.t('judgeBestScore'), label(best.judgeScore)),
        stat(this.t('judgeBestStage'), this.stageName(best.stageReached)),
        stat(this.t('judgeBestCaptures'), label(best.captureCount)),
      );
      legacy.textContent = [
        this.t('bestDistance') + ' ' + km(best.distanceMeters),
        this.t('bestAvoided') + ' ' + best.avoided,
      ].join(' · ');
    } else {
      element('records-bests').replaceChildren(
        stat(this.t('bestScore'), String(best.score ?? '—')),
        stat(this.t('bestDistance'), km(best.distanceMeters)),
        stat(this.t('bestAvoided'), String(best.avoided)),
      );
    }
    const date = new Intl.DateTimeFormat(this.i18n.current,{ dateStyle:'short',timeStyle:'short' });
    element('records-list').replaceChildren(...records.recent.map(r => {
      const row = node('div','','history-row');
      const desc = node('div');
      const isArcadeRow = r.gameMode === 'arcade' || r.funScore !== undefined;
      const heading = node('strong',date.format(r.endedAt));
      if (r.personaId) heading.append(node('span',this.t(persona(r.personaId).titleKey),'history-title'));
      desc.append(heading,node('small',[
        ...(r.vehicle ? [this.t(vehicles[r.vehicle])] : []),
        this.t(reasons[r.reason], { km: r.exitedAt ?? '—' }),
        r.lastType ? this.t(incidents[r.lastType]) : (isArcadeRow ? this.t('modeArcade') : this.t('beforeIncident')),
        ...(r.topSpeedKmh ? [r.topSpeedKmh + ' km/h'] : []),
        this.t('hitCount',{ n:r.impacts }),
      ].join(' · ')));
      if (arcadeFocus) {
        const stats = r.judgeScore === undefined
          ? [this.t('judgeUnknownRun')]
          : [this.stageName(r.stageReached), this.t('judgeCaptures') + ' ' + label(r.captureCount)];
        desc.append(node('small', stats.join(' · '), 'history-judge'));
      }
      const lead = r.judgeScore !== undefined
        ? node('b', label(r.judgeScore) + '  ' + r.grade, 'arcade-pts-badge')
        : isArcadeRow
        ? node('b', label(r.funScore), 'arcade-pts-badge')
        : node('b', r.score + '  ' + r.grade);
      row.append(lead, desc, stat(this.t('distance'),km(r.distanceMeters)),
        stat(this.t('damage'),pct(r.damagePct)),stat(this.t('avoided'),String(r.avoided)));
      return row;
    }));
  }
}
