// 毫秒。复用道具 frog.mp3，每个短句都从笑声之间的气口剪开。
export const laughs = [
  { offset: 684, duration: 356, beats: [92, 301] },
  { offset: 523, duration: 697, beats: [121, 259, 453, 620] },
  { offset: 0, duration: 2590, beats: [90, 258, 460, 645, 782, 976, 1143, 1300, 1420, 1590, 1760, 1970, 2200, 2430] },
] as const;

export interface FrogPoke {
  /** 每一句只排一次，极快连戳也听得清头两句。 */
  starts: readonly number[];
  until: number;
  hit: number;
  bentAt?: number;
  kicks: readonly { at:number; side:number; strength:number }[];
}

export const pokeInterval = 1500;
export function pokeFrog(last: FrogPoke | undefined, now: number, side = 0): FrogPoke {
  const previous = last && (now < last.until || now - last.hit <= pokeInterval) ? last : undefined;
  const starts = previous?.starts ?? [];
  const sign = Math.sign(side) || -(previous?.kicks.at(-1)?.side ?? -1);
  // 保留前几下的余振，密集连戳时也不会反复从静止姿势起步。
  const kicks = previous?.kicks.slice(-5) ?? [];
  kicks.push({at:now, side:sign, strength: Math.min(1,(starts.length+1)/3)});
  const next = laughs[starts.length];
  if (next) {
    const start = Math.max(now, previous?.until ?? now);
    const bentAt = starts.length === 2 ? now : undefined;
    return { starts: [...starts, start], until: start + next.duration, hit: now, kicks, bentAt };
  }
  // 整段播放到换气处再接下一段。每次戳都会回弹，但不会叠加声音或积压长队列。
  const {until,bentAt} = previous!;
  return { starts, until: until - now <= pokeInterval ? until + laughs[2].duration : until, hit: now, kicks, bentAt };
}

function smooth(x: number): number {
  const t = Math.max(0,Math.min(x,1));
  return t*t*(3-2*t);
}

/** 与音频共用绝对时钟。采样 Blender 的 Laugh 姿势，叠加按压回弹和每一声的口型。 */
export function laughPose(poke: FrogPoke | undefined, now: number, reduced: boolean) {
  if (!poke || now >= poke.until + 340) return;
  const { starts, until, kicks } = poke;
  let phrase = starts.length-1;
  while (phrase > 0 && now < starts[phrase]!) phrase--;
  const sample = laughs[phrase]!;
  const elapsed = now-starts[phrase]!;
  const at = phrase === 2 ? elapsed % sample.duration : elapsed;
  const level = starts.length;
  const strength = level/3;
  const rest = phrase ? starts[phrase]! - starts[phrase-1]! - laughs[phrase-1]!.duration : 0;
  const envelope = smooth((rest > 320 ? elapsed : now-starts[0]!)/85) * smooth((until+340-now)/355);
  if (reduced) return { frame: level === 3 ? 17 : 7, jaw: .74, squash: 1, sway: 0, lean: 0 };

  let beat = 0;
  for (const center of sample.beats) {
    beat = Math.max(beat, smooth(1-Math.abs(at-center)/87));
  }
  let squeeze = 0, wobble = 0;
  // 新的一下压住尚未结束的回弹，避免刚好反相时第二下显得比第一下轻。
  const residual = 1-.72*smooth((now-poke.hit)/80);
  for (const kick of kicks) {
    const age = Math.max(0,now-kick.at)/1000;
    const spring = kick.strength*Math.exp(-age*4.7)*(kick.at < poke.hit ? residual : 1);
    squeeze += Math.sin(age*27)*spring;
    wobble += kick.side*Math.sin(age*18)*spring;
  }
  const press = Math.tanh(squeeze);
  const bend = poke.bentAt === undefined ? 0 : smooth((now-poke.bentAt)/290);
  const frame = level === 1 ? 5+2*beat : level === 2 ? 9+3*beat :
    10 + (10+2*Math.sin(at*.006))*bend + 1.9*beat;
  return {
    frame: frame*envelope,
    jaw: (.46 + strength*.15 + .47*beat),
    squash: 1 - (.23*press + .049*strength*beat)*envelope,
    sway: (.28*Math.tanh(wobble) + .045*strength*Math.sin((now-starts[0]!)*.015))*envelope,
    lean: (.09*press + .028*strength*beat)*envelope,
  };
}
