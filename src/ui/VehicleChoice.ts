import type { I18n } from '../platform/i18n/I18n';
import type { VehicleSpec } from '../app/UIStore';

/** 选车、整备与每日挑战共用发车标定，读屏时保留两个数字的语义。 */
export function speedFacts(i18n:I18n, spec:VehicleSpec):HTMLElement {
  const facts = document.createElement('span');
  facts.className = 'speed-facts tnum';
  for (const [key,value] of [['vehicleStart',spec.startSpeedKmh],['garageTop',spec.maxSpeedKmh]] as const) {
    const group = document.createElement('span');
    const number = document.createElement('b');
    number.textContent = String(value);
    group.append(i18n.t(key)+' ',number);
    facts.append(group);
  }
  facts.append('km/h');
  return facts;
}

/** 键盘在当前控件组内循环。车型立即预览，车漆、轮毂和开合动作按确认才应用。 */
export function choiceKeys(group:HTMLElement, preview = false):void {
  group.addEventListener('keydown',event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    const list = [...group.querySelectorAll<HTMLButtonElement>('button:not(:disabled):not([hidden])')];
    const i = list.indexOf(event.target as HTMLButtonElement);
    if (i<0) return;
    event.preventDefault();
    event.stopPropagation();
    const next = event.key==='Home' ? 0 : event.key==='End' ? list.length-1 :
      (i+list.length+(event.key==='ArrowLeft' ? -1 : 1))%list.length;
    const button = list[next]!;
    button.focus({preventScroll:true});
    button.scrollIntoView({block:'nearest',inline:'nearest'});
    if (preview) button.click();
  });
}
