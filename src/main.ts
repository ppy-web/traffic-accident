/// <reference types="vite/client" />
import { TrafficView } from './render/views/TrafficView';
import './ui/styles/tokens.css';
import './ui/styles/hud.css';
import './ui/styles/screens.css';

import * as THREE from 'three';
import { Orientation, PerformanceMonitor, Viewer } from '@xviewer.js/core';
import { UIStore, type AppCommands } from './app/UIStore';
import { randomSeed } from './core/rng/SeededRandom';
import { Simulation, type ScenarioType } from './core/Simulation';
import { AssetPipeline } from './platform/assets/AssetPipeline';
import { I18n } from './platform/i18n/I18n';
import { InputSystem } from './platform/input/InputSystem';
import { CameraRig } from './render/camera/CameraRig';
import {
  CameraRigComponent,
  InputComponent,
  MirrorComponent,
  PresenterComponent,
  SimulationComponent,
  type PipelineContext,
} from './render/components/PipelineComponents';
import { MirrorSystem } from './render/mirrors/MirrorSystem';
import { QualityManager } from './render/quality/QualityManager';
import { CarView } from './render/views/CarView';
import { HighwayView, HIGHWAY_FOG_END } from './render/views/HighwayView';
import { GameHud } from './ui/GameHud';
import { PerfOverlay } from './ui/PerfOverlay';

function parseSeedParam(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? (n >>> 0) : null;
}

function parseScenarioParam(raw: string | null): ScenarioType | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  if (key === 'a' || key === 'suddenbrake' || key === 'sudden_brake') return 'suddenBrake';
  if (key === 'b' || key === 'cutin' || key === 'cut_in') return 'cutIn';
  if (key === 'c' || key === 'fallingcargo' || key === 'falling_cargo') return 'fallingCargo';
  return null;
}

declare global {
  interface Window {
    __M0_DEBUG__?: {
      getSnapshot: () => UIStore['snapshot'];
      getSimulation: () => ReturnType<Simulation['getReadonlyState']>;
      getSeed: () => number;
      setSeed: (seed: number) => void;
      setForcedScenario: (scenario: ScenarioType | null) => void;
      getOrderLog: () => string[];
      captureSnapshot: (id: string) => void;
      restoreSnapshot: (id?: string) => boolean;
      toggleView: () => void;
      toggleLanguage: () => void;
      toggleModelMode: () => void;
      reset80: () => void;
      advanceForTest: (seconds: number, controls: { throttle: number; brake: number; steer: number }, untilIncident?: boolean) => void;
    };
  }
}

async function bootstrap(): Promise<void> {
  const bootStart = performance.now();
  const params = new URLSearchParams(window.location.search);
  const fixedSeed = parseSeedParam(params.get('seed'));
  const forcedScenario = parseScenarioParam(params.get('scenario'));
  const perfEnabled = params.get('perf') === '1';
  const nextSeed = () => fixedSeed ?? randomSeed();
  const initialSeed = nextSeed();

  const uiStore = new UIStore();
  const i18n = new I18n();
  const assets = new AssetPipeline();
  const input = new InputSystem();
  const quality = new QualityManager();
  const cameraRig = new CameraRig();
  const carView = new CarView();
  const roadView = new HighwayView();
  const trafficView = new TrafficView();
  const perfOverlay = perfEnabled ? new PerfOverlay(uiStore, initialSeed) : null;

  let sim: Simulation | null = null;
  let viewer: Viewer | null = null;
  let mirrors: MirrorSystem | null = null;
  let replayTime = 0;
  let replayPlaying = false;
  try {
    const saved = JSON.parse(localStorage.getItem('cd_assists_v1') ?? '{}');
    uiStore.patch({ warning: saved.warning !== false, distanceHint: saved.distanceHint === true,
      laneAssist: saved.laneAssist === true,
      slowMode: ['auto', 'manual', 'off'].includes(saved.slowMode) ? saved.slowMode : 'auto' });
  } catch { /* storage is optional */ }
  const saveAssists = () => {
    try {
      const { warning, distanceHint, laneAssist, slowMode } = uiStore.snapshot;
      localStorage.setItem('cd_assists_v1', JSON.stringify({ warning, distanceHint, laneAssist, slowMode }));
    } catch { /* storage is optional */ }
  };
  const seekReplay = (progress: number) => {
    const range = sim?.getReplayRange();
    if (!sim || !range) return;
    replayTime = range.start + Math.max(0, Math.min(1, progress)) * (range.end - range.start);
    sim.seekReplay(replayTime);
    uiStore.patch({ replayProgress: (replayTime - range.start) / (range.end - range.start || 1), replaySeconds: replayTime - range.start });
  };
  const commands: AppCommands = {
    retryBoot: () => window.location.reload(),
    startDrive: () => {
      if (!sim || !uiStore.snapshot.home || uiStore.snapshot.loading) return;
      input.clear();
      sim.takeOver();
      uiStore.patch({ home: false, paused: false, result: null, incident: null, replay: false, speedKmh: 80, distanceKm: 0, damagePct: 0 });
    },
    backHome: () => {
      if (!sim) return;
      input.clear();
      replayPlaying = false;
      sim.startDemo(nextSeed());
      cameraRig.setMode('chase');
      if (viewer?.camera instanceof THREE.PerspectiveCamera) {
        const state = sim.getReadonlyState();
        carView.syncPose(state.prevPose, state.pose, 1);
        cameraRig.snap(carView.root, viewer.camera, sim.spec);
      }
      carView.setCameraPerspective(false);
      uiStore.patch({ home: true, paused: false, result: null, incident: null, replay: false, cameraMode: 'chase', distanceKm: 0, speedKmh: 80, damagePct: 0 });
    },
    endDrive: () => {
      if (!sim || uiStore.snapshot.home || uiStore.snapshot.result) return;
      input.clear();
      const result = sim.endDrive();
      uiStore.patch({ paused: false, result });
    },
    restart: () => {
      if (!sim) return;
      input.clear(); replayPlaying = false;
      sim.resetDrive(80, nextSeed());
      cameraRig.setMode('chase');
      uiStore.patch({ home: false, paused: false, result: null, incident: null, replay: false,
        cameraMode: 'chase', speedKmh: 80, distanceKm: 0, damagePct: 0 });
    },
    startReplay: () => {
      if (!sim?.getReplayRange()) return;
      replayPlaying = true;
      seekReplay(0);
      uiStore.patch({ replay: true, replayPlaying: true });
    },
    exitReplay: () => { replayPlaying = false; sim?.exitReplay(); uiStore.patch({ replay: false, replayPlaying: false }); },
    toggleReplay: () => { replayPlaying = !replayPlaying; uiStore.patch({ replayPlaying }); },
    seekReplay,
    setAssist: (key, value) => { uiStore.patch({ [key]: value }); saveAssists(); },
    setSlowMode: value => { sim?.setSlowMode(value); uiStore.patch({ slowMode: value }); saveAssists(); },
    slowmo: () => { if (sim && !uiStore.snapshot.paused && !uiStore.snapshot.result && uiStore.snapshot.slowMode === 'manual') sim.activateSlowmo(); },
    toggleView: () => {
      if (uiStore.snapshot.home || uiStore.snapshot.paused || (uiStore.snapshot.result && !uiStore.snapshot.replay)) return;
      const next = cameraRig.toggleMode();
      uiStore.patch({ cameraMode: next });
    },
    togglePause: () => {
      if (!sim || uiStore.snapshot.home || uiStore.snapshot.result) return;
      input.clear();
      const paused = !uiStore.snapshot.paused;
      if (paused) sim.clock.timeScale = 0; else sim.resume();
      uiStore.patch({ paused, distanceKm: sim.getReadonlyState().distanceMeters / 1000 });
    },
    toggleLanguage: () => i18n.toggle(),
    setTouchButton: (button, pressed) => {
      input.setTouchButton(button, pressed);
    },
  };

  const hud = new GameHud(uiStore, i18n, commands);

  try {
    // 1. 加载站内双语词条与资源清单（关键模块，缺失则阻断并显示重试页）
    uiStore.patch({ loadingProgress: 0.15, loadingStatus: 'loadingTitle' });
    await i18n.loadAll('./locales');
    i18n.applyToDom();
    uiStore.patch({ loadingStatus: 'manifest' });
    await assets.loadManifest('./assets/manifest.json');

    // 2. 动态加载并初始化 Rapier 物理世界，避免首帧加载进度条被 4 MB WASM 阻塞
    uiStore.patch({ loadingProgress: 0.4, loadingStatus: 'loadStep3' });
    const { RapierAdapter } = await import('./core/physics/RapierAdapter');
    const activeSim = new Simulation(new RapierAdapter(), undefined, {
      seed: initialSeed,
      forcedScenario,
    });
    activeSim.slowMode = uiStore.snapshot.slowMode;
    sim = activeSim;
    await activeSim.init(80);
    activeSim.startDemo(initialSeed);

    // 3. 初始化 xviewer.js（显式锁定站内 Draco / Basis 解码器路径，Orientation.AUTO 不强制旋转）
    uiStore.patch({ loadingProgress: 0.62, loadingStatus: 'loadStep2' });
    const canvas = document.getElementById('canvas') as HTMLCanvasElement;
    viewer = new Viewer({
      canvas,
      orientation: Orientation.AUTO,
      maxDPR: quality.preset.maxDpr,
      shadows: quality.preset.shadowsEnabled,
      antialias: true,
      powerPreference: 'high-performance',
      colorSpace: THREE.SRGBColorSpace,
      toneMapping: THREE.ACESFilmicToneMapping,
      toneMappingExposure: 1.05,
      dracoPath: './vendor/draco/',
      basisPath: './vendor/basis/',
      resolveURL: (url) => new URL(url, document.baseURI).href,
      camera: {
        fov: 58,
        near: 0.15,
        far: quality.preset.farClip,
      },
    });

    // 4. 构建清爽阴天/晴朗中国高速昼间光照与天空雾效
    const sky = document.createElement('canvas');
    sky.width = 1;
    sky.height = 256;
    const skyCtx = sky.getContext('2d')!;
    const gradient = skyCtx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, '#6094bc');
    gradient.addColorStop(0.39, '#bcd1dc');
    gradient.addColorStop(1, '#9cb6c2');
    skyCtx.fillStyle = gradient;
    skyCtx.fillRect(0, 0, 1, 256);
    const skyTexture = new THREE.CanvasTexture(sky);
    skyTexture.colorSpace = THREE.SRGBColorSpace;
    viewer.scene.background = skyTexture;
    viewer.scene.fog = new THREE.Fog(0xbcd1dc, 65, HIGHWAY_FOG_END);

    const hemiLight = new THREE.HemisphereLight(0xdcebff, 0x4b5848, 1.35);
    viewer.scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff7ea, 2.1);
    sunLight.position.set(28, 48, 24);
    sunLight.castShadow = quality.preset.shadowsEnabled;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 160;
    const d = 28;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    viewer.scene.add(sunLight);
    viewer.scene.add(sunLight.target);

    // 搭建环境高光反射（本地程序生成简版 PMREM，不访问外部 HDR）
    const pmrem = new THREE.PMREMGenerator(viewer.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x9cb7cc);
    envScene.add(new THREE.HemisphereLight(0xffffff, 0x38434a, 2.2));
    viewer.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();

    viewer.scene.add(roadView.root, trafficView.root);
    viewer.scene.add(carView.root);

    // 5. 加载站内 Draco 压缩写实车模（失败自动降级本地简模，不阻塞开玩）
    uiStore.patch({ loadingProgress: 0.82, loadingStatus: 'loadStep1' });
    const sedanEntry = assets.getEntry(quality.isMobile ? 'player-sedan-mobile' : 'player-sedan');
    const glbLoaded = await carView.loadGlbModel(
      viewer,
      sedanEntry?.path ?? './assets/models/player-sedan-draco.glb',
    );
    uiStore.patch({
      glbLoaded,
      modelMode: carView.currentMode,
    });

    // 6. 装配三面实时后视镜与画质联动
    mirrors = new MirrorSystem(viewer, quality.preset);
    mirrors.bindSlots(hud.getMirrorElements());
    quality.onChange((preset) => {
      mirrors?.applyQuality(preset);
      if (viewer?.camera instanceof THREE.PerspectiveCamera) {
        viewer.camera.far = preset.farClip;
        viewer.camera.updateProjectionMatrix();
      }
    });

    // 7. 对齐首帧姿态并按 architecture.md §3.2 的固定顺序挂载 xviewer 组件
    const initialState = activeSim.getReadonlyState();
    carView.syncPose(initialState.prevPose, initialState.pose, 1);
    roadView.update(carView.root.position.z, 0);
    if (viewer.camera instanceof THREE.PerspectiveCamera) {
      cameraRig.snap(carView.root, viewer.camera, activeSim.spec);
    }

    input.attach(window);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !uiStore.snapshot.home && !uiStore.snapshot.paused) commands.togglePause();
    });

    const ctx: PipelineContext = {
      input,
      sim: activeSim,
      carView,
      roadView,
      trafficView,
      cameraRig,
      mirrors,
      quality,
      uiStore,
      sunLight,
      latestInput: {
        controls: { throttle: 0, brake: 0, steer: 0 },
        actions: { switchView: false, pause: false, slowmo: false },
      },
      latestSimState: initialState,
      executionOrderLog: [],
      onToggleView: commands.toggleView,
      onTogglePause: commands.togglePause,
      onSlowmo: commands.slowmo,
      updateReplay: dt => {
        if (!uiStore.snapshot.replay || !replayPlaying) return;
        const range = activeSim.getReplayRange();
        if (!range) return;
        replayTime = Math.min(range.end, replayTime + dt);
        activeSim.seekReplay(replayTime);
        if (replayTime >= range.end) replayPlaying = false;
        uiStore.patch({ replayPlaying, replayProgress: (replayTime - range.start) / (range.end - range.start || 1), replaySeconds: replayTime - range.start });
      },
    };

    viewer.add(new InputComponent(ctx));
    viewer.add(new SimulationComponent(ctx));
    viewer.add(new PresenterComponent(ctx));
    viewer.add(new CameraRigComponent(ctx));
    viewer.add(new MirrorComponent(ctx));
    viewer.add(
      new PerformanceMonitor({
        bounds: quality.targetBounds,
        onChange: (monitor) => {
          if (viewer) quality.applyMonitorFactor(monitor.factor, viewer);
        },
      }),
    );

    viewer.start();
    perfOverlay?.setBootMs(performance.now() - bootStart);
    uiStore.patch({ loading: false, loadingProgress: 1, loadingStatus: 'loadReady' });

    // 暴露轻量调试句柄供自动化验收检查组件执行顺序、快照与画质指标
    if (import.meta.env.DEV) window.__M0_DEBUG__ = {
      getSimulation: () => activeSim.getReadonlyState(),
      getSeed: () => activeSim.seed,
      setSeed: (seed: number) => activeSim.setSeed(seed),
      setForcedScenario: (scenario: ScenarioType | null) => activeSim.setForcedScenario(scenario),
      getSnapshot: () => uiStore.snapshot,
      getOrderLog: () => [...ctx.executionOrderLog],
      captureSnapshot: (id: string) => activeSim.captureIncidentSnapshot(id),
      restoreSnapshot: (id?: string) => {
        if (uiStore.snapshot.home || !activeSim.restoreIncidentSnapshot(id)) return false;
        input.clear();
        activeSim.clock.timeScale = uiStore.snapshot.paused ? 0 : 1;
        return true;
      },
      toggleView: commands.toggleView,
      toggleLanguage: commands.toggleLanguage,
      toggleModelMode: () => {
        carView.setMode(carView.currentMode === 'glb' ? 'fallback' : 'glb');
        carView.setCameraPerspective(cameraRig.currentMode === 'cockpit');
        uiStore.patch({ modelMode: carView.currentMode });
      },
      advanceForTest: (seconds, controls, untilIncident = false) => {
        activeSim.setInput(controls);
        for (let i = 0; i < seconds * 60; i++) {
          activeSim.update(1 / 60);
          if (activeSim.getReadonlyState().result || (untilIncident && activeSim.getReadonlyState().incident)) break;
        }
      },
      reset80: () => {
        commands.backHome();
        commands.startDrive();
      },
    };
  } catch (err) {
    console.error('[Boot Error]', err);
    uiStore.patch({
      loading: false,
      errorModule: i18n.t(uiStore.snapshot.loadingStatus),
    });
  }
}

void bootstrap();
