import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SimReadonlyState } from '../../src/core/Simulation';
import { emptyCombatState } from '../../src/core/combat/CombatSystem';
import { AudioEngine } from '../../src/platform/audio/AudioEngine';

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
      return { connect: vi.fn((dest: unknown) => dest) };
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
    // 拍方向盘瞬间产生噪声与低频闷响，同时双音喇叭拉高音量并按 SU7 音高发声
    expect(createdSources.length).toBeGreaterThan(beforeSources);
    expect(createdOscs.length).toBeGreaterThan(beforeOscs);
    expect(hornNodes.playerHorn.gain.gain.lastTarget).toBeGreaterThan(0.15);
    expect(hornNodes.playerHorn.osc1.frequency.lastTarget).toBe(440);
    expect(hornNodes.playerHorn.osc2.frequency.lastTarget).toBe(554);

    // 切换车型 V800 时音高变为沉稳低音
    hornNodes.ctx.currentTime += 0.3;
    audio.update(makeSimState({ vehicle: 'v800' }), true, 0.4, false, true);
    expect(hornNodes.playerHorn.osc1.frequency.lastTarget).toBe(311);
    expect(hornNodes.playerHorn.osc2.frequency.lastTarget).toBe(392);

    // 松开喇叭超过保底时长后自动静音
    hornNodes.ctx.currentTime += 0.3;
    audio.update(makeSimState({ vehicle: 'v800' }), true, 0.4, false, false);
    expect(hornNodes.playerHorn.gain.gain.lastTarget).toBe(0);
  });
});
