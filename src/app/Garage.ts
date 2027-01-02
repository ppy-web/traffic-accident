import type { PlayerVehicle } from '../core/types';
import type { HudSnapshot, QualityTier } from './UIStore';
import { isPlayerVehicle } from '../core/PlayerVehicles';
import {
  CITY_LETTERS, defaultPlate, formatPlate, normalizePlateCode, plateCodeLength, PROVINCES,
  randomPlate, validatePlate, type PlateConfig, type PlateStyle,
} from '../core/PlateFilter';
export {
  CITY_LETTERS, defaultPlate, formatPlate, normalizePlateCode, plateCodeLength, PROVINCES,
  randomPlate, validatePlate, type PlateConfig, type PlateStyle,
};

// 卡布里蓝已烘焙在 SU7 的车身和尾翼中，保留 original，避免重复上色。
// 其余为按实车官图调校的游戏 sRGB 近似值，按色相排列，来源见 doc/su7-paints.md。
export const SU7_ORIGINAL_SWATCH = '#086ad1';
const su7Paints = {
  su7_lavender_purple: '#a18dcc',
  su7_radiant_purple: '#8e7699',
  su7_dawn_pink: '#e5b8b5',
  su7_brilliant_magenta: '#bc1754',
  su7_blazing_red: '#cf1c20',
  su7_lava_orange: '#f36122',
  su7_pearl_white: '#eef0ee',
  su7_meteor_blue: '#99b6d4',
  su7_aqua_blue: '#42c1c9',
  su7_viridian_green: '#07564f',
  su7_verdant_green: '#606548',
  su7_mineral_gray: '#a29f9d',
  su7_basalt_gray: '#485565',
  su7_diamond_black: '#192334',
  su7_obsidian_black: '#101014',
};

export const finishes = {
  reward_coast: '#1cabc4', reward_sunset: '#e46641', reward_aurora: '#604fc0',
  original: '', pearl: '#e4edf2', graphite: '#252c38', cobalt: '#1466df',
  jade: '#068c7d', amber: '#ffad19', ruby: '#d91b35', police: '',
  ...su7Paints,
  lumin_mist: '#f1f3ef', lumin_wheat: '#f2d88b', lumin_sakura: '#f4b9c8',
  lumin_lake: '#63b5cf', lumin_dew: '#9cc7ca', lumin_magpie: '#9a9ba0',
  v800_dawn: '#c5a670', v800_silver_red: '#5e1524', v800_ink_white: '#353b45',
  v800_azure: '#79a8b0', v800_starry_black: '#161a21',
};
export type Finish = keyof typeof finishes;
export const finishAccents: Partial<Record<Finish, string>> = {
  v800_dawn: '#171a20',
  v800_silver_red: '#d8dfe8',
  v800_ink_white: '#e6ebf0',
  v800_azure: '#e8efec',
  v800_starry_black: '#161a21',
};
export const V800_ORIGINAL_SWATCH = { top: '#dfd4c3', bottom: '#4b3527' } as const;

const COMMON_FINISHES: readonly Finish[] = [
  'original', 'pearl', 'graphite', 'cobalt', 'jade', 'amber', 'ruby',
];
const SEDAN_FINISHES: readonly Finish[] = [...COMMON_FINISHES, 'police'];
const SU7_FINISHES: readonly Finish[] = ['original', ...Object.keys(su7Paints) as Finish[]];
const V800_FINISHES: readonly Finish[] = [
  'original', 'v800_dawn', 'v800_silver_red', 'v800_ink_white', 'v800_azure', 'v800_starry_black',
];

export type GarageModel = Exclude<PlayerVehicle, 'police'>;
export type Paints = Partial<Record<GarageModel, Finish>>;
export const rimStyles = ['factory', 'split', 'aero'] as const;
export type RimStyle = typeof rimStyles[number];
export type WheelStyles = Partial<Record<GarageModel, RimStyle>>;
export const paintMaterials = ['gloss', 'metallic', 'pearl', 'matte'] as const;
export type PaintMaterial = typeof paintMaterials[number];
export type PaintMaterials = Partial<Record<GarageModel, PaintMaterial>>;
export const stickerStyles = ['none', 'stripe', 'frog', 'judge', 'num'] as const;
export type StickerStyle = typeof stickerStyles[number];
export type VehicleStickers = Partial<Record<GarageModel, StickerStyle>>;
export const photoFilters = ['none', 'cool', 'film'] as const;
export type PhotoFilter = typeof photoFilters[number];
export const garageLights = ['studio', 'dusk', 'neon'] as const;
export type GarageLightPreset = typeof garageLights[number];
export type GaragePanel = 'door' | 'door_r' | 'door_rl' | 'door_rr' | 'slider' | 'slider_l' | 'hood' | 'trunk' | 'bed';
export type GarageInspection = 'exterior' | 'cabin' | 'cabin_rear' | 'wheels' | 'plate_front' | 'plate_rear' | GaragePanel;
export type Plates = Partial<Record<GarageModel, PlateConfig>>;

export type VehicleDetail = 'standard' | 'light';
interface VehicleAssets {
  thumbnail: string;
  models: Record<VehicleDetail, string>;
  cockpit?: string;
  lampMap?: string;
  original: { body: string; accent?: string };
  finishes: readonly Finish[];
  paintParts: readonly string[];
  lamps: Record<string, 'front' | 'tail' | 'koi'>;
  panels: readonly GaragePanel[];
  action?: 'wing' | 'police';
}

// 车身与座舱引用离线清单 ID。缩略图在清单加载前就要用于选车，直接登记站内路径。
const commonLamps = { Led:'front', Tail:'tail' } as const;
export const vehicleAssets: Record<GarageModel, VehicleAssets> = {
  lumin: {
    thumbnail:'./assets/garage/lumin.webp',
    models:{standard:'player-lumin', light:'player-lumin-mobile'}, cockpit:'player-lumin-cockpit',
    original:{body:'#a7d7b8'},
    finishes:['original','lumin_mist','lumin_wheat','lumin_sakura','lumin_lake','lumin_dew','lumin_magpie'],
    paintParts:['Coachwork'], lamps:commonLamps, panels:['door','door_r','hood','trunk'],
  },
  'sedan-v1': {
    thumbnail:'./assets/garage/sedan-v1.webp',
    models:{standard:'player-sedan', light:'player-sedan-mobile'},
    original:{body:'#f0f0eb'}, finishes:SEDAN_FINISHES, paintParts:['Coachwork'],
    lamps:{...commonLamps, LED:'front', Projector:'front', LED_Red:'tail', Stop_lamp:'tail', Lens_Smoke:'tail'},
    action:'police', panels:['door','door_r','door_rl','door_rr','hood','trunk'],
  },
  su7: {
    thumbnail:'./assets/garage/su7.webp',
    models:{standard:'player-su7', light:'player-su7-mobile'}, cockpit:'player-su7-cockpit',
    original:{body:SU7_ORIGINAL_SWATCH}, finishes:SU7_FINISHES, paintParts:['Coachwork','Spoiler'],
    lamps:commonLamps, action:'wing', panels:['door','door_r','door_rl','door_rr','hood','trunk'],
  },
  v800: {
    thumbnail:'./assets/garage/v800.webp',
    models:{standard:'player-v800', light:'player-v800-mobile'}, cockpit:'player-v800-cockpit',
    original:{body:V800_ORIGINAL_SWATCH.bottom, accent:V800_ORIGINAL_SWATCH.top},
    finishes:V800_FINISHES, paintParts:['Coachwork','Accent'],
    lamps:{...commonLamps, TailKoi:'koi'}, lampMap:'v800-koi', panels:['door','door_r','slider','slider_l','hood','trunk'],
  },
  'heavy-truck': {
    thumbnail:'./assets/garage/heavy-truck.webp',
    models:{standard:'player-howo', light:'player-howo-mobile'}, cockpit:'player-howo-cockpit',
    original:{body:'#f46721'}, finishes:COMMON_FINISHES, paintParts:['Coachwork'], lamps:commonLamps,
    panels:['door','door_r','bed'],
  },
};

export function vehicleDetail(mobile: boolean, tier: QualityTier): VehicleDetail {
  return mobile || tier === 'Q0' || tier === 'Q1' ? 'light' : 'standard';
}

export function vehicleFinishes(model: GarageModel): readonly Finish[] {
  return vehicleAssets[model].finishes;
}

export function isFinishForVehicle(model: GarageModel, finish: Finish): boolean {
  return vehicleFinishes(model).includes(finish) ||
    finish === 'reward_coast' || finish === 'reward_sunset' || finish === 'reward_aurora';
}

export function finishColors(finish: Finish): { body: string; accent: string } {
  return { body: finishes[finish], accent: finishAccents[finish] ?? '' };
}

// 选车和保存按车身归类。警用涂装沿用原驾驶配置，保持回放和历史纪录兼容。
export function garageModel(id: PlayerVehicle): GarageModel {
  return id === 'police' ? 'sedan-v1' : id;
}

export function drivingProfile(model: GarageModel, finish?: Finish): PlayerVehicle {
  return model === 'sedan-v1' && finish === 'police' ? 'police' : model;
}

export interface GaragePreview {
  job?: import('./VehicleCare').GarageJob;
  departing?: boolean;
  inspect?: GarageInspection;
  openPanels?: readonly GaragePanel[];
  rims?: RimStyle;
  plate?: PlateConfig;
  paintMaterial?: PaintMaterial;
  sticker?: StickerStyle;
  lighting?: GarageLightPreset;
  dof?: boolean;
  photoFilter?: PhotoFilter;
  frogPose?: number;
  vehicle: GarageModel;
  finish: Finish;
  lamps: 'off' | 'running' | 'full';
  special: boolean;
}

/** 所有正式行程（含提前结束）都回到车库，练习只显示前后对比。 */
export function inResultGarage(s: Pick<HudSnapshot,'result'|'highlight'|'replay'|'practiceOriginal'>): boolean {
  return !!s.result && !s.highlight && !s.replay && !s.practiceOriginal;
}

// 旧版 SU7 使用通用色。只在读档时转换，预览或取消选车都不写回。
const legacySu7Paints: Partial<Record<Finish, keyof typeof su7Paints | 'original'>> = {
  pearl: 'su7_pearl_white', graphite: 'su7_basalt_gray', cobalt: 'original',
  jade: 'su7_viridian_green', amber: 'su7_lava_orange', ruby: 'su7_blazing_red',
};
const legacyMacaronPaints: Record<string, Finish> = {
  macaron_pink: 'lumin_sakura', macaron_yellow: 'lumin_wheat',
  macaron_blue: 'lumin_lake', macaron_taro: 'lumin_magpie',
};

const key = 'hj_paints_v1';
export function loadPaints(): Paints {
  const paints: Paints = {};
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
    if (raw.macaron && !raw.lumin) raw.lumin = raw.macaron;
    for (const [id, paint] of Object.entries(raw)) {
      if (isPlayerVehicle(id) && id !== 'police' && typeof paint === 'string') {
        const mapped = id === 'lumin' ? legacyMacaronPaints[paint] ?? paint : paint;
        if (!Object.hasOwn(finishes, mapped)) continue;
        const stored = mapped as Finish;
        const finish = id === 'su7' ? legacySu7Paints[stored] ?? stored : stored;
        if (isFinishForVehicle(id, finish)) paints[id] = finish;
      }
    }
  } catch { /* 无存储或旧数据损坏时使用原厂色。 */ }
  return paints;
}

export function savePaints(paints: Paints): void {
  try { localStorage.setItem(key, JSON.stringify(paints)); } catch { /* 保留本次会话的颜色。 */ }
}

const rimKey = 'hj_rims_v1';
export function loadWheelStyles(): WheelStyles {
  const styles: WheelStyles = {};
  try {
    const saved = JSON.parse(localStorage.getItem(rimKey) ?? '{}');
    if (saved.macaron && !saved.lumin) saved.lumin = saved.macaron;
    for (const id of Object.keys(vehicleAssets) as GarageModel[]) {
      if (rimStyles.includes(saved[id])) styles[id] = saved[id];
    }
  } catch { /* 无有效存档时保留原厂轮毂。 */ }
  return styles;
}

export function saveWheelStyles(styles: WheelStyles): void {
  try { localStorage.setItem(rimKey, JSON.stringify(styles)); } catch { /* 当前会话仍可换装。 */ }
}

const plateKey = 'hj_plates_v1';
export function loadPlates(): Plates {
  const plates: Plates = {};
  try {
    const saved = JSON.parse(localStorage.getItem(plateKey) ?? '{}');
    if (saved.macaron && !saved.lumin) saved.lumin = saved.macaron;
    for (const id of Object.keys(vehicleAssets) as GarageModel[]) {
      const item = saved?.[id];
      if (!item || typeof item !== 'object') continue;
      const candidate: PlateConfig = {
        province: String(item.province ?? ''),
        city: String(item.city ?? '').toUpperCase(),
        code: String(item.code ?? '').toUpperCase(),
        style: item.style === 'green' ? 'green' : 'blue',
      };
      if (validatePlate(candidate).ok) plates[id] = candidate;
    }
  } catch { /* 无有效车牌存档时使用默认牌号。 */ }
  return plates;
}

export function savePlates(plates: Plates): void {
  try { localStorage.setItem(plateKey, JSON.stringify(plates)); } catch { /* 保留本次会话车牌。 */ }
}

const paintMatKey = 'hj_paint_finish_v1';
export function loadPaintMaterials(): PaintMaterials {
  const out: PaintMaterials = {};
  try {
    const saved = JSON.parse(localStorage.getItem(paintMatKey) ?? '{}');
    if (saved.macaron && !saved.lumin) saved.lumin = saved.macaron;
    for (const id of Object.keys(vehicleAssets) as GarageModel[]) {
      if (paintMaterials.includes(saved[id])) out[id] = saved[id];
    }
  } catch { /* 无存档时使用亮面漆。 */ }
  return out;
}

export function savePaintMaterials(mats: PaintMaterials): void {
  try { localStorage.setItem(paintMatKey, JSON.stringify(mats)); } catch { /* 保留当前会话。 */ }
}

const stickerKey = 'hj_stickers_v1';
export function loadStickers(): VehicleStickers {
  const out: VehicleStickers = {};
  try {
    const saved = JSON.parse(localStorage.getItem(stickerKey) ?? '{}');
    if (saved.macaron && !saved.lumin) saved.lumin = saved.macaron;
    for (const id of Object.keys(vehicleAssets) as GarageModel[]) {
      if (stickerStyles.includes(saved[id])) out[id] = saved[id];
    }
  } catch { /* 无存档时默认无贴纸。 */ }
  return out;
}

export function saveStickers(stickers: VehicleStickers): void {
  try { localStorage.setItem(stickerKey, JSON.stringify(stickers)); } catch { /* 保留当前会话。 */ }
}
