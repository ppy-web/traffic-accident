import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SimReadonlyState } from '../../src/core/Simulation';
import { emptyCombatState } from '../../src/core/combat/CombatSystem';
import { AudioEngine } from '../../src/platform/audio/AudioEngine';
import { HORN_IMPACT_SEC } from '../../src/app/DriverControls';
import { pokeFrog } from '../../src/app/FrogPoke';

interface MockParam {
  value: number;
  lastTarget?: number;
  setTargetAtTime: ReturnType<typeof vi.fn>;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
}

function makeParam(initial = 0): MockParam {
  const param: MockParam = {
    value: initial,
    setTargetAtTime: vi.fn((v: number) => {
      param.lastTarget = v;
      param.value = v;
    }),
    setValueAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
  return param;
}

function createFakeAudioContext() {
  const createdGains: Array<{ gain: MockParam; connect: ReturnType<typeof vi.fn> }> = [];
  const createdSources: Array<{
    buffer: unknown;
    loop: boolean;
    playbackRate: MockParam;
    started: boolean;
    stopped: boolean;
    onended: (() => void) | null;
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];
  const createdOscs: Array<{
    type: string;
    frequency: MockParam;
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];

  class FakeAudioContext {
    state: AudioContextState = 'running';
    currentTime = 1;
    sampleRate = 44100;
    destination = {};
    resume = vi.fn(() => Promise.resolve());
    suspend = vi.fn(() => Promise.resolve());
    decodeAudioData = vi.fn(() => Promise.resolve({ duration: 1 } as AudioBuffer));

    createGain() {
      const node = {
        gain: makeParam(1),
        connect: vi.fn((dest: unknown) => dest),
      };
      createdGains.push(node);
      return node;
    }

    createDynamicsCompressor() {
      return {
        threshold: makeParam(), knee: makeParam(), ratio: makeParam(),
        attack: makeParam(), release: makeParam(),
        connect: vi.fn((dest: unknown) => dest),
      };
    }

    createBuffer(_ch: number, len: number) {
      const data = new Float32Array(len);
      return { getChannelData: () => data } as unknown as AudioBuffer;
    }

    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: makeParam(440),
        connect: vi.fn((dest: unknown) => dest),
        start: vi.fn(),
        stop: vi.fn(),
      };
      createdOscs.push(osc);
      return osc;
    }

    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: makeParam(1000),
        Q: makeParam(1),
        connect: vi.fn((dest: unknown) => dest),
      };
    }

    createStereoPanner() {
      return {
        pan: makeParam(0),
        connect: vi.fn((dest: unknown) => dest),
      };
    }

    createBufferSource() {
      const src = {
        buffer: null as unknown,
        loop: false,
        playbackRate: makeParam(1),
        started: false,
        stopped: false,
        onended: null as (() => void) | null,
        connect: vi.fn((dest: unknown) => dest),
        start: vi.fn(() => { src.started = true; }),
        stop: vi.fn(() => { src.stopped = true; }),
      };
      createdSources.push(src);
      return src;
    }
  }

  return { FakeAudioContext, createdGains, createdSources, createdOscs };
}

function makeSimState(overrides: Partial<SimReadonlyState> = {}): SimReadonlyState {
  const pose = {
    position: { x: 5.6, y: 0.75, z: -20 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    linearVelocity: { x: 0, y: 0, z: -30 },
    angularVelocity: { x: 0, y: 0, z: 0 },
    forwardSpeedMs: 30,
    speedKmh: 108,
    steerAngle: 0,
    braking: false,
    wheels: [],
  };
  return {
    vehicle: 'sedan-v1',
    wrongWayMeters: 0,
    flipped: false,
    mode: 'arcade',
    demo: false,
    practice: false,
    biome: 'plain',
    cargo: null,
    roadHazards: [],
    slowRemaining: 0,
    avoidedCount: 0,
    traffic: [],
    simTime: 10,
    realTime: 10,
    timeScale: 1,
    distanceMeters: 400,
    originOffsetZ: 0,
    prevPose: pose,
    pose,
    alpha: 1,
    snapshotCount: 0,
    snapshotBytes: 0,
    ringBytes: 0,
    damage: { front: 0, left: 0, right: 0, rear: 0 },
    damagePct: 0,
    incident: null,
    activeIncidents: [],
    incidents: [],
    impacts: [],
    result: null,
    replay: false,
    arcade: {
      funScore: 0,
      combo: 1,
      maxCombo: 1,
      comboTimer: 0,
      speedBand: 0,
      speedMult: 1,
      topSpeedKmh: 108,
      highSpeedSec: 0,
      nearMissCount: 0,
      rogueClearedCount: 0,
      popup: null,
    },
    combat: emptyCombatState(),
    policeAlert: { status: 'none', remaining: 0, duration: 0, seq: 0 },
    lastSmash: null,
    lastExplosion: null,
    ...overrides,
  };
}

describe('游戏音乐与道具音效开关', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function setupAudio(bgm = true) {
    const fake = createFakeAudioContext();
    const fetchAudio = vi.fn((_url: string) => Promise.resolve({
      ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    }));
    vi.stubGlobal('AudioContext', fake.FakeAudioContext);
    vi.stubGlobal('document', { documentElement: { lang: 'zh-CN' } });
    vi.stubGlobal('fetch', fetchAudio);
    const audio = new AudioEngine();
    audio.setBgmEnabled(bgm);
    audio.unlock();
    const nodes = audio as unknown as {
      ctx: { state: AudioContextState; currentTime: number; onstatechange: () => void };
      bgm: { master: { gain: MockParam }; dialogue: { gain: MockParam }; source?: AudioBufferSourceNode };
      cues: Map<string, AudioBuffer>;
      voiceNode?: AudioBufferSourceNode;
      engine?: { gain: { gain: MockParam } };
    };
    return { audio, fetchAudio, nodes, ...fake };
  }

  it('撞飞才喊叫，重卡首撞用长音，连撞、二次爆炸和回放不重复播放', async () => {
    const { audio, nodes, createdSources } = setupAudio(false);
    await vi.waitFor(() => expect(nodes.cues.has('yell-3')).toBe(true));
    const yells = () => createdSources.filter(src =>
      ['yell-1', 'yell-2', 'yell-3'].some(name => src.buffer === nodes.cues.get(name)));
    const hit = { id: 1, at: 10, x: 5, s: 22, y: 1, scale: 1, explosive: false };
    const state = makeSimState({ vehicle: 'heavy-truck', lastSmash: hit });
    audio.update(state, false, 0);
    expect(yells()).toHaveLength(0);
    state.lastRam = hit;
    audio.update(state, false, 0);
    expect(yells().map(s => s.buffer)).toEqual([nodes.cues.get('yell-3')]);
    state.lastRam = { ...hit, id: 2 };
    audio.update(state, false, 0);
    nodes.ctx.currentTime += 2;
    state.lastExplosion = state.lastSmash = { ...hit, id: 3, explosive: true };
    audio.update(state, false, 0);
    audio.update({ ...state, replay: true, lastRam: { ...hit, id: 4 } }, false, 0);
    expect(yells()).toHaveLength(1);
    audio.update({ ...state, lastRam: { ...hit, id: 5 } }, false, 0);
    expect(yells()[1]?.buffer).toBe(nodes.cues.get('yell-1'));
    audio.reset();
    audio.update(makeSimState({ lastRam: hit }), false, 0);
    expect(yells()[2]?.buffer).toBe(nodes.cues.get('yell-1'));
  });

  it('手柄先操作时等待浏览器解锁，过期的动作和菜单提示不排队重播', async () => {
    const { audio, nodes, createdSources, createdOscs } = setupAudio(false);
    await vi.waitFor(() => expect(nodes.cues.has('garage-wash')).toBe(true));
    const clock = vi.spyOn(performance,'now').mockReturnValue(1000);
    const before = createdOscs.length;
    const sounds = () => createdSources.filter(node => node.buffer === nodes.cues.get('garage-wash'));
    nodes.ctx.state = 'suspended';
    audio.feedback('click');
    audio.garage('wash');
    expect(createdOscs).toHaveLength(before);
    expect(sounds()).toHaveLength(0);
    clock.mockReturnValue(2100);
    nodes.ctx.state = 'running';
    nodes.ctx.onstatechange();
    expect(sounds()).toHaveLength(0);
    nodes.ctx.state = 'suspended';
    audio.garage('wash');
    clock.mockReturnValue(2350);
    nodes.ctx.state = 'running';
    nodes.ctx.onstatechange();
    nodes.ctx.onstatechange();
    expect(sounds()).toHaveLength(1);
    expect(sounds()[0]!.start).toHaveBeenCalledWith(0,.25);
  });

  it('逐帧预览回拨时钟后解锁音频，进库声从头播放一次并可中止', async () => {
    const { audio, nodes, createdSources } = setupAudio(false);
    await vi.waitFor(() => expect(nodes.cues.has('garage-arrive')).toBe(true));
    const clock = vi.spyOn(performance,'now').mockReturnValue(2100);
    nodes.ctx.state = 'suspended';
    audio.garage('arrive');
    clock.mockReturnValue(535);
    nodes.ctx.state = 'running';
    nodes.ctx.onstatechange();
    nodes.ctx.onstatechange();
    const arrivals = createdSources.filter(s => s.buffer === nodes.cues.get('garage-arrive'));
    expect(arrivals).toHaveLength(1);
    expect(arrivals[0]!.start).toHaveBeenCalledWith(0,0);
    audio.suspend();
    expect(arrivals[0]!.stopped).toBe(true);
  });

  it('车库仅补播最新一次动作，切换工具或静音时停声，不影响引擎', async () => {
    const { audio, nodes, createdSources, createdOscs } = setupAudio(false);
    audio.garage('step');
    audio.garage('paint');
    await vi.waitFor(() => expect(nodes.cues.has('garage-wash')).toBe(true));
    const voices = (key: string) => createdSources.filter(node => node.buffer === nodes.cues.get('garage-'+key));
    expect(voices('step')).toHaveLength(0);
    expect(voices('paint')).toHaveLength(1);
    audio.garage('repair');
    expect(voices('paint')[0]!.stopped).toBe(true);
    expect(voices('repair')[0]!.started).toBe(true);
    audio.garage();
    expect(voices('repair')[0]!.stopped).toBe(true);
    audio.garage('wash');
    audio.setItemSfxEnabled(false);
    expect(voices('wash')[0]!.stopped).toBe(true);
    const count = createdOscs.length;
    audio.garage('wash');
    audio.feedback('empty');
    expect(voices('wash')).toHaveLength(1);
    expect(createdOscs).toHaveLength(count);
    audio.update(makeSimState(),true,.35);
    expect(nodes.engine?.gain.gain.lastTarget).toBeGreaterThan(0);
  });

  it('快速连戳依次播放两声、四声和完整原音，继续戳只延长正在播的笑声', async () => {
    const { audio, nodes, createdSources } = setupAudio(false);
    await vi.waitFor(() => expect(nodes.cues.has('frog')).toBe(true));
    const clock = vi.spyOn(performance,'now').mockReturnValue(0);
    nodes.cues.set('frog',{duration:2.59} as AudioBuffer);
    const sounds = () => createdSources.filter(s=>s.buffer === nodes.cues.get('frog'));
    let poke = pokeFrog(undefined,0);
    audio.garage(poke);
    const again = (at:number) => {
      clock.mockReturnValue(at);
      nodes.ctx.currentTime = 1+at/1000;
      poke = pokeFrog(poke,at);
      audio.garage(poke);
    };
    again(55);
    again(140);
    const [two,four,full] = sounds();
    expect(sounds()).toHaveLength(3);
    expect(two!.start).toHaveBeenCalledWith(1,.684);
    expect(two!.stop.mock.calls[0]![0]).toBeCloseTo(1.356);
    expect(four!.start.mock.calls[0]![0]).toBeCloseTo(1.356);
    expect(four!.start.mock.calls[0]![1]).toBe(.523);
    expect(four!.stop.mock.calls[0]![0]).toBeCloseTo(2.053);
    expect(full!.start.mock.calls[0]![0]).toBeCloseTo(2.053);
    expect(full!.start.mock.calls[0]![1]).toBe(0);
    expect(full!.loop).toBe(true);
    expect(full!.stop.mock.calls[0]![0]).toBeCloseTo(4.643);
    again(2400);
    expect(sounds()).toHaveLength(3);
    expect(full!.start).toHaveBeenCalledTimes(1);
    expect(full!.stop.mock.calls.at(-1)![0]).toBeCloseTo(7.233);
    audio.setItemSfxEnabled(false);
    expect(full!.stop).toHaveBeenLastCalledWith();
    again(2600);
    expect(sounds()).toHaveLength(3);
  });

  it('等待音频解锁时不重播过期的第一句，出库时打断笑声，跳过即停', async () => {
    const { audio, nodes, createdSources } = setupAudio(false);
    await vi.waitFor(() => expect(nodes.cues.has('garage-depart')).toBe(true));
    const clock = vi.spyOn(performance,'now').mockReturnValue(0);
    nodes.ctx.state = 'suspended';
    const first = pokeFrog(undefined,0);
    audio.garage(first);
    clock.mockReturnValue(200);
    audio.garage(pokeFrog(first,200));
    clock.mockReturnValue(456);
    nodes.ctx.state = 'running';
    nodes.ctx.onstatechange();
    const laughs = createdSources.filter(s=>s.buffer === nodes.cues.get('frog'));
    expect(laughs).toHaveLength(1);
    expect(laughs[0]!.start).toHaveBeenCalledWith(1,.623);
    audio.garage('depart');
    expect(laughs[0]!.stop).toHaveBeenLastCalledWith();
    const depart = createdSources.at(-1)!;
    expect(depart.buffer).toBe(nodes.cues.get('garage-depart'));
    audio.garage();
    expect(depart.stopped).toBe(true);
  });

  it('首次解码前取消，返回首页后不会突然响起洗车声', async () => {
    const { audio, nodes, createdSources } = setupAudio(false);
    audio.garage('wash');
    audio.garage();
    await vi.waitFor(() => expect(nodes.cues.has('garage-wash')).toBe(true));
    expect(createdSources.some(node => node.buffer === nodes.cues.get('garage-wash'))).toBe(false);
  });

  it('进出倒挡、慢动作、选槽和快修只在状态改变时响一次，回放静音', async () => {
    const { audio, nodes, createdSources, createdOscs } = setupAudio(false);
    await vi.waitFor(() => expect(nodes.cues.has('garage-repair')).toBe(true));
    const state = makeSimState();
    audio.update(state,true,0);
    const before = createdOscs.length;
    const combat = emptyCombatState();
    combat.pit = {center:5000,elapsed:1,servicedAt:state.simTime};
    combat.selected = 1;
    const next = {...state,combat,slowRemaining:1,pose:{...state.pose,reversing:true}};
    audio.update({...next,replay:true},true,0);
    expect(createdOscs).toHaveLength(before);
    for (let i=0;i<5;i++) audio.update(next,true,0);
    const pit = createdSources.filter(node => node.buffer === nodes.cues.get('garage-repair'));
    expect(pit).toHaveLength(1);
    expect(createdOscs).toHaveLength(before + 3);
    audio.update({...state,combat},true,0);
    expect(createdOscs).toHaveLength(before + 5);
    audio.setItemSfxEnabled(false);
    audio.update(next,true,0);
    expect(createdOscs).toHaveLength(before + 5);
    expect(pit[0]!.stopped).toBe(true);
  });

  it('音乐关闭时不下载曲目，连续解锁和快速切换只启动一个循环', async () => {
    const { audio, fetchAudio, nodes } = setupAudio(false);
    const requests = () => fetchAudio.mock.calls.filter(([url]) => url.includes('redline.mp3'));
    expect(requests()).toHaveLength(0);
    audio.setBgmEnabled(true);
    audio.unlock();
    audio.setBgmEnabled(false);
    audio.setBgmEnabled(true);
    await vi.waitFor(() => expect(nodes.bgm.source?.loop).toBe(true));
    const source = nodes.bgm.source;
    audio.pause();
    expect(nodes.bgm.master.gain.lastTarget).toBe(0.2);
    audio.update(makeSimState(), true, 0.3);
    expect(nodes.bgm.master.gain.lastTarget).toBe(0.5);
    expect(requests()).toHaveLength(1);
    expect(nodes.bgm.source).toBe(source);
  });

  it('紧急播报压低音乐且不会被道具打断，过期回调不会恢复音乐', async () => {
    const { audio, nodes } = setupAudio();
    await vi.waitFor(() => expect(nodes.cues.has('voice-blowout-zh')).toBe(true));
    const state = makeSimState();
    const combat = emptyCombatState();
    combat.slots[0] = { kind: 'missile', count: 10 };
    audio.update({ ...state, combat }, true, 0.5);
    const pickup = nodes.voiceNode!;
    expect(pickup.buffer).toBe(nodes.cues.get('voice-pickup-zh'));
    const pose = { ...state.pose, tireBlowout: true };
    audio.update({ ...state, combat, pose }, true, 0.5);
    const urgent = nodes.voiceNode!;
    expect(urgent.buffer).toBe(nodes.cues.get('voice-blowout-zh'));
    pickup.onended?.(new Event('ended'));
    combat.slots[1] = { kind: 'frog', count: 10 };
    audio.update({ ...state, combat, pose, simTime: 20 }, true, 0.5);
    expect(nodes.voiceNode).toBe(urgent);
    expect(nodes.bgm.dialogue.gain.lastTarget).toBeLessThan(1);
    audio.setBgmEnabled(false);
    urgent.onended?.(new Event('ended'));
    expect(nodes.bgm.dialogue.gain.lastTarget).toBe(1);
    expect(nodes.bgm.master.gain.lastTarget).toBe(0);
  });

  it('急刹只在按下时响一次，严重碰撞结算保留车体和玻璃尾音，重开即清空', async () => {
    const { audio, nodes, createdSources } = setupAudio();
    await vi.waitFor(() => expect(nodes.cues.has('glass')).toBe(true));
    const state = makeSimState();
    const pose = { ...state.pose, braking: true };
    const sources = (name: string) => createdSources.filter(s => s.buffer === nodes.cues.get(name));
    audio.update({ ...state, pose }, true, 0);
    audio.update({ ...state, pose }, true, 0);
    expect(sources('squeal')).toHaveLength(1);
    expect(nodes.engine?.gain.gain.lastTarget).toBeGreaterThan(0);
    audio.update({ ...state, pose, vehicle: 'su7', impacts: [{
      id: 'hit-1', targetId: 1, kind: 'traffic', region: 'left', peakImpulse: 14500,
      firstAt: 10, lastAt: 10, cabinFactor: 1, appliedDamage: 40,
    }] }, true, 0);
    expect(nodes.engine?.gain.gain.lastTarget).toBe(0);
    audio.reset(true);
    expect(sources('squeal')[0]?.stopped).toBe(true);
    expect(sources('crash')[0]?.stopped).toBe(false);
    expect(sources('glass')[0]?.stopped).toBe(false);
    audio.reset();
    expect(sources('glass')[0]?.stopped).toBe(true);
    expect(sources('crash')[0]?.stopped).toBe(true);
  });

  it('可独立关闭/开启背景音乐与道具音效，关闭道具音效时立即静音并拦截所有道具声音但不影响普通驾驶音效', async () => {
    const { FakeAudioContext, createdGains, createdSources, createdOscs } = createFakeAudioContext();
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal('document', { documentElement: { lang: 'zh-CN' } });
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    })));

    const audio = new AudioEngine();
    expect(audio.isBgmEnabled).toBe(true);
    expect(audio.isItemSfxEnabled).toBe(true);

    audio.unlock();
    // 等待异步音频解码加载完毕
    await vi.waitFor(() => {
      expect((audio as unknown as { cues: Map<string, AudioBuffer> }).cues.has('frog')).toBe(true);
      expect((audio as unknown as { cues: Map<string, AudioBuffer> }).cues.has('voice-pickup-zh')).toBe(true);
    });

    // 关闭背景音乐 -> BgmEngine 主增益归零；重新开启 -> 恢复非零目标音量
    const bgmMaster = (audio as unknown as { bgm: { master: { gain: MockParam } } }).bgm.master.gain;
    audio.setBgmEnabled(false);
    expect(audio.isBgmEnabled).toBe(false);
    expect(bgmMaster.lastTarget).toBe(0);
    audio.setBgmEnabled(true);
    expect(audio.isBgmEnabled).toBe(true);
    expect(bgmMaster.lastTarget).toBeGreaterThan(0);

    // 道具音效开启时：发射奶蛙会播放 frog 音效，立刻关闭道具音效会当场停播并把 itemBus 拉至 0
    const beforeFrogSources = createdSources.length;
    audio.update(makeSimState({
      combat: {
        ...emptyCombatState(),
        projectiles: [{ id: 1, s: 100, x: 5.6, age: 0, kind: 'frog', hostile: false }],
      },
    }), true, 0.5);
    expect(createdSources.length).toBe(beforeFrogSources + 1);
    const frogSource = createdSources[createdSources.length - 1]!;
    expect(frogSource.started).toBe(true);
    expect(frogSource.stopped).toBe(false);

    audio.setItemSfxEnabled(false);
    expect(audio.isItemSfxEnabled).toBe(false);
    expect(frogSource.stopped).toBe(true);
    const itemBus = createdGains[1]!;
    expect(itemBus.gain.lastTarget).toBe(0);

    // 关闭道具音效期间：拾取道具、发射冲击弹/电磁脉冲/奶蛙、道具爆炸和道具命中奖励音均不再发声
    const srcCountMuted = createdSources.length;
    const oscCountMuted = createdOscs.length;
    audio.update(makeSimState({
      simTime: 20,
      combat: {
        ...emptyCombatState(),
        slots: [{ kind: 'missile', count: 10 }, null, null],
        projectiles: [
          { id: 2, s: 120, x: 5.6, age: 0, kind: 'missile', hostile: false },
          { id: 3, s: 120, x: 5.6, age: 0, kind: 'emp', hostile: false },
          { id: 4, s: 120, x: 5.6, age: 0, kind: 'frog', hostile: false },
        ],
      },
      lastExplosion: { id: 1, at: 20, x: 5.6, y: 1.1, s: 130, explosive: true, scale: 2.2, fromItem: true },
      arcade: {
        ...makeSimState().arcade,
        popup: { id: 1, key: 'bonusMilkFrog', points: 300, combo: 2, mult: 1.5, at: 20, tone: 'smash', fromItem: true },
      },
    }), true, 0.5);
    expect(createdSources.length).toBe(srcCountMuted);
    expect(createdOscs.length).toBe(oscCountMuted);

    // 同一静音状态下，普通非道具音效（碰撞、非道具爆炸、擦肩超车）仍照常播放
    audio.update(makeSimState({
      simTime: 21,
      // 碰撞帧也保留背包，避免下一帧 0 → 10 被视为一次新拾取。
      combat: { ...emptyCombatState(), slots: [{ kind: 'missile', count: 10 }, null, null] },
      impacts: [{
        id: 'hit-1', targetId: 10, kind: 'traffic', region: 'front',
        peakImpulse: 8000, firstAt: 21, lastAt: 21, cabinFactor: 0.5, appliedDamage: 10,
      }],
      lastExplosion: { id: 2, at: 21, x: 5.6, y: 1.1, s: 130, explosive: true, scale: 1.8 },
      arcade: {
        ...makeSimState().arcade,
        popup: { id: 2, key: 'bonusNearMiss', points: 90, combo: 2, mult: 1.2, at: 21, tone: 'nearMiss' },
      },
    }), true, 0.5);
    expect(createdSources.length).toBeGreaterThan(srcCountMuted);
    expect(createdOscs.length).toBeGreaterThan(oscCountMuted);

    // 重新开启道具音效后，不会补播静音期间已经触发过的旧道具，只会播放后续新发射的道具
    audio.setItemSfxEnabled(true);
    expect(itemBus.gain.lastTarget).toBe(1);
    const srcCountReenabled = createdSources.length;
    const oscCountReenabled = createdOscs.length;
    audio.update(makeSimState({
      simTime: 22,
      combat: {
        ...emptyCombatState(),
        slots: [{ kind: 'missile', count: 10 }, null, null],
        projectiles: [{ id: 4, s: 120, x: 5.6, age: 0.2, kind: 'frog', hostile: false }],
      },
    }), true, 0.5);
    expect(createdSources.length).toBe(srcCountReenabled);
    expect(createdOscs.length).toBe(oscCountReenabled);

    // 新发射一发冲击弹（id: 5）立即恢复发声
    audio.update(makeSimState({
      simTime: 23,
      combat: {
        ...emptyCombatState(),
        slots: [{ kind: 'missile', count: 9 }, null, null],
        projectiles: [{ id: 5, s: 120, x: 5.6, age: 0, kind: 'missile', hostile: false }],
      },
    }), true, 0.5);
    expect(createdSources.length).toBeGreaterThan(srcCountReenabled);
    expect(createdOscs.length).toBeGreaterThan(oscCountReenabled);
  });

  it('按喇叭会播放拍方向盘闷响与分车型双音喇叭声，关闭道具音效时仍正常鸣笛并在松开后静音', () => {
    const { FakeAudioContext, createdSources, createdOscs } = createFakeAudioContext();
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal('document', { documentElement: { lang: 'zh-CN' } });
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    })));

    const audio = new AudioEngine();
    audio.setItemSfxEnabled(false);
    audio.unlock();

    const hornNodes = (audio as unknown as {
      playerHorn: { osc1: { frequency: MockParam }; osc2: { frequency: MockParam }; gain: { gain: MockParam } };
      ctx: { currentTime: number };
    });

    const beforeSources = createdSources.length;
    const beforeOscs = createdOscs.length;
    audio.update(makeSimState({ vehicle: 'su7' }), true, 0.4, false, true);
    // 双音喇叭立即响应，掌根击中时再响起闷响。
    expect(createdSources.length).toBeGreaterThan(beforeSources);
    expect(createdOscs.length).toBeGreaterThan(beforeOscs);
    expect(createdOscs[beforeOscs]!.start).toHaveBeenCalledWith(hornNodes.ctx.currentTime+HORN_IMPACT_SEC);
    expect(hornNodes.playerHorn.gain.gain.lastTarget).toBeGreaterThan(0.15);
    expect(hornNodes.playerHorn.osc1.frequency.lastTarget).toBe(440);
    expect(hornNodes.playerHorn.osc2.frequency.lastTarget).toBe(554);

    // 切换车型 V800 时音高变为沉稳低音
    hornNodes.ctx.currentTime += 0.3;
    audio.update(makeSimState({ vehicle: 'v800' }), true, 0.4, false, true);
    expect(hornNodes.playerHorn.osc1.frequency.lastTarget).toBe(311);
    expect(hornNodes.playerHorn.osc2.frequency.lastTarget).toBe(392);
    audio.update(makeSimState({ vehicle: 'heavy-truck' }), true, 0.4, false, true);
    expect(hornNodes.playerHorn.osc1.frequency.lastTarget).toBe(196);
    expect(hornNodes.playerHorn.osc2.frequency.lastTarget).toBe(247);

    // 松开喇叭超过保底时长后自动静音
    hornNodes.ctx.currentTime += 0.3;
    audio.update(makeSimState({ vehicle: 'v800' }), true, 0.4, false, false);
    expect(hornNodes.playerHorn.gain.gain.lastTarget).toBe(0);
  });
});
