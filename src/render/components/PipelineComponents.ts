import type { TrafficView } from '../views/TrafficView';
import * as THREE from 'three';
import { Component } from '@xviewer.js/core';
import type { UIStore } from '../../app/UIStore';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
import type { Simulation, SimReadonlyState } from '../../core/Simulation';
import type { InputSystem, UnifiedInputFrame } from '../../platform/input/InputSystem';
import type { CameraRig } from '../camera/CameraRig';
import type { MirrorSystem } from '../mirrors/MirrorSystem';
import type { QualityManager } from '../quality/QualityManager';
import type { CarView } from '../views/CarView';
import type { HighwayView } from '../views/HighwayView';

export interface PipelineContext {
  input: InputSystem;
  sim: Simulation;
  carView: CarView;
  roadView: HighwayView;
  trafficView: TrafficView;
  cameraRig: CameraRig;
  mirrors: MirrorSystem;
  quality: QualityManager;
  uiStore: UIStore;
  sunLight: THREE.DirectionalLight;
  latestInput: UnifiedInputFrame;
  latestSimState: SimReadonlyState;
  executionOrderLog: string[];
  onToggleView: () => void;
  onTogglePause: () => void;
  onSlowmo: () => void;
  updateReplay: (dt: number) => void;
}

/**
 * 1. 输入采样组件（order = 0）
 */
export class InputComponent extends Component {
  order = 0;
  private readonly ctx: PipelineContext;

  constructor(ctx: PipelineContext) {
    super();
    this.ctx = ctx;
  }

  update(): void {
    if (this.ctx.executionOrderLog.length < 10) {
      this.ctx.executionOrderLog.push('Input(0)');
    }
    const frame = this.ctx.input.sample();
    this.ctx.latestInput = frame;

    if (frame.actions.switchView) {
      this.ctx.onToggleView();
    }
    if (frame.actions.slowmo) this.ctx.onSlowmo();
    if (frame.actions.pause) {
      this.ctx.onTogglePause();
    }
  }
}

/**
 * 2. 模拟步进组件（order = 10）
 */
export class SimulationComponent extends Component {
  order = 10;
  private readonly ctx: PipelineContext;

  constructor(ctx: PipelineContext) {
    super();
    this.ctx = ctx;
  }

  update(dt: number): void {
    if (this.ctx.executionOrderLog.length < 10) {
      this.ctx.executionOrderLog.push('Simulation(10)');
    }
    this.ctx.updateReplay(dt);
    if (!this.ctx.uiStore.snapshot.paused && !this.ctx.uiStore.snapshot.result) this.ctx.sim.setInput(this.ctx.latestInput.controls);
    this.ctx.latestSimState = this.ctx.sim.update(dt);
  }
}

/**
 * 3. 视图同步组件（order = 30）：只读状态源 -> 插值写入 Three 对象
 */
export class PresenterComponent extends Component {
  order = 30;
  private readonly ctx: PipelineContext;
  private hudTimer = 0;
  private readonly guides = new THREE.Group();
  private guidesAdded = false;

  constructor(ctx: PipelineContext) {
    super();
    this.ctx = ctx;
  }

  update(dt: number): void {
    if (this.ctx.executionOrderLog.length < 10) {
      this.ctx.executionOrderLog.push('Presenter(30)');
    }
    const state = this.ctx.latestSimState;
    if (!this.guidesAdded) {
      for (const side of [-1, 1]) {
        const line = new THREE.Mesh(new THREE.PlaneGeometry(0.10, 45), new THREE.MeshBasicMaterial({ color: 0x70d7ff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
        line.rotation.x = -Math.PI / 2;
        line.position.set(side * HIGHWAY_SPEC.laneWidth / 2, 0.035, -23);
        this.guides.add(line);
      }
      this.viewer.scene.add(this.guides);
      this.guidesAdded = true;
    }
    const lane = Math.max(0, Math.min(2, Math.floor((state.pose.position.x - HIGHWAY_SPEC.medianWidth / 2) / HIGHWAY_SPEC.laneWidth)));
    this.guides.position.set(HIGHWAY_SPEC.medianWidth / 2 + (lane + 0.5) * HIGHWAY_SPEC.laneWidth, 0, state.pose.position.z);
    this.guides.visible = this.ctx.uiStore.snapshot.laneAssist && !this.ctx.uiStore.snapshot.home && !this.ctx.uiStore.snapshot.result;
    this.ctx.carView.syncPose(state.prevPose, state.pose, state.alpha);
    this.ctx.carView.syncDamage(state.damage);
    this.ctx.roadView.update(this.ctx.carView.root.position.z, state.originOffsetZ);
    this.ctx.trafficView.update(state.traffic, state.originOffsetZ, state.alpha);

    // 太阳光阴影跟随自车，保持近处车影锐利
    const carPos = this.ctx.carView.root.position;
    this.ctx.sunLight.position.set(carPos.x + 28, 48, carPos.z + 24);
    this.ctx.sunLight.target.position.set(carPos.x, 0, carPos.z - 12);
    this.ctx.sunLight.target.updateMatrixWorld();

    // 采集真实帧耗时与 P95，并以 10 Hz 节流推送非车速 HUD 数据
    const perf = this.ctx.quality.recordFrame(dt);
    this.hudTimer += dt;
    const speedRounded = Math.round(state.pose.speedKmh);
    const shouldPushHud =
      speedRounded !== this.ctx.uiStore.snapshot.speedKmh || this.hudTimer >= 0.1;

    if (shouldPushHud) {
      if (this.hudTimer >= 0.1) this.hudTimer = 0;
      this.ctx.uiStore.patch({
        speedKmh: speedRounded,
        damagePct: Math.round(state.damagePct), incident: state.incident, result: state.result,
        gapMeters: (() => {
          const s = state.originOffsetZ - state.pose.position.z;
          const gaps = state.traffic.filter(c => c.direction === 1 && Math.abs(c.x - state.pose.position.x) < 1.8 && c.s > s)
            .map(c => c.s - s - 4.4);
          return gaps.length ? Math.max(0, Math.min(...gaps)) : null;
        })(),
        distanceKm: state.distanceMeters / 1000,
        braking: state.pose.braking,
        fps: Math.round(perf.fps),
        p95Ms: Number(perf.p95Ms.toFixed(1)),
        qualityTier: this.ctx.quality.preset.tier,
        snapshotCount: state.snapshotCount,
        snapshotKb: Number((state.snapshotBytes / 1024).toFixed(1)),
        ringMb: Number((state.ringBytes / (1024 * 1024)).toFixed(2)),
      });
    }
  }
}

/**
 * 4. 镜头驱动组件（order = 40）
 */
export class CameraRigComponent extends Component {
  order = 40;
  private readonly ctx: PipelineContext;

  constructor(ctx: PipelineContext) {
    super();
    this.ctx = ctx;
  }

  update(dt: number): void {
    if (this.ctx.executionOrderLog.length < 10) {
      this.ctx.executionOrderLog.push('CameraRig(40)');
    }
    const cam = this.viewer.camera;
    if (cam instanceof THREE.PerspectiveCamera) {
      this.ctx.cameraRig.update(
        this.ctx.carView.root,
        cam,
        this.ctx.sim.spec,
        this.ctx.latestSimState.pose.speedKmh,
        dt,
      );
      this.ctx.carView.setCameraPerspective(this.ctx.cameraRig.inside);
    }
  }
}

/**
 * 5. 三面后视镜合成组件（order = 90，在 xviewer 内置 Renderer order=-1 之后执行）
 */
export class MirrorComponent extends Component {
  order = 90;
  private readonly ctx: PipelineContext;

  constructor(ctx: PipelineContext) {
    super();
    this.ctx = ctx;
  }

  render(): void {
    if (this.ctx.executionOrderLog.length < 10) {
      this.ctx.executionOrderLog.push('MirrorRender(90)');
    }
    if (this.ctx.uiStore.snapshot.home) return;
    this.ctx.mirrors.renderMirrors(this.ctx.carView.root);
  }
}
