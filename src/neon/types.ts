export type GameScreen = 'menu' | 'playing' | 'paused' | 'garage' | 'settings' | 'gameover';

export type PaintId = 'blue' | 'red' | 'black' | 'silver' | 'purple';

export interface PaintFinish {
  id: PaintId;
  label: string;
  body: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  swatch: string;
  accentGlow: string;
}

export type CameraView = 'chase' | 'hood';

export type TimeOfDay = 'day' | 'sunset' | 'night' | 'rain';

export type SurfaceType = 'asphalt' | 'bridge' | 'runway' | 'dirt' | 'sand' | 'grass';

export type BiomeId =
  | 'ocean'
  | 'beach'
  | 'los_santos'
  | 'san_fierro'
  | 'las_venturas'
  | 'countryside'
  | 'forest'
  | 'mountain'
  | 'desert'
  | 'lakebed'
  | 'airport'
  | 'industrial';

export const PAINT_FINISHES: PaintFinish[] = [
  {
    id: 'blue',
    label: 'Bayside Blue',
    body: '#0c45cc',
    metalness: 0.74,
    roughness: 0.18,
    clearcoat: 1.0,
    swatch: '#1354ea',
    accentGlow: '#8ab4f8',
  },
  {
    id: 'red',
    label: 'Burgundy Metallic',
    body: '#6e1e26',
    metalness: 0.68,
    roughness: 0.24,
    clearcoat: 1.0,
    swatch: '#7d262f',
    accentGlow: '#c98a8f',
  },
  {
    id: 'black',
    label: 'Obsidian Black',
    body: '#14171c',
    metalness: 0.78,
    roughness: 0.2,
    clearcoat: 1.0,
    swatch: '#1f232a',
    accentGlow: '#7e8794',
  },
  {
    id: 'silver',
    label: 'Titanium Silver',
    body: '#9fa6ae',
    metalness: 0.88,
    roughness: 0.22,
    clearcoat: 1.0,
    swatch: '#a6adb5',
    accentGlow: '#cbd2d9',
  },
  {
    id: 'purple',
    label: 'Midnight Plum',
    body: '#332445',
    metalness: 0.72,
    roughness: 0.24,
    clearcoat: 1.0,
    swatch: '#423057',
    accentGlow: '#a696ba',
  },
];

export type GraphicsQuality = 'auto' | 'high' | 'medium' | 'low';

export type RealismMode = 'accessible' | 'simulation' | 'advanced';

export type VehicleClassId = 'supercar' | 'sedan' | 'suv' | 'truck';

export interface GameSettings {
  quality: GraphicsQuality;
  wetReflections: boolean;
  motionBlur: boolean;
  depthOfField: boolean;
  timeOfDay: TimeOfDay;
  realismMode: RealismMode;
  vehicleClass: VehicleClassId;
  absEnabled: boolean;
  tcsEnabled: boolean;
  escEnabled: boolean;
  muted: boolean;
  masterVolume: number; // 0..1
  engineVolume: number; // 0..1
  ambienceVolume: number; // 0..1
}

export const DEFAULT_SETTINGS: GameSettings = {
  quality: 'auto',
  wetReflections: true,
  motionBlur: true,
  depthOfField: true,
  timeOfDay: 'sunset',
  realismMode: 'simulation',
  vehicleClass: 'supercar',
  absEnabled: true,
  tcsEnabled: true,
  escEnabled: true,
  muted: false,
  masterVolume: 0.8,
  engineVolume: 0.7,
  ambienceVolume: 0.65,
};

export interface InputControls {
  accelerate: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  nitro: boolean;
  dragSteer: number; // -1..1 analog override when touch-dragging
}

export const EMPTY_CONTROLS: InputControls = {
  accelerate: false,
  brake: false,
  left: false,
  right: false,
  handbrake: false,
  nitro: false,
  dragSteer: 0,
};

export type TrafficKind =
  | 'hatchback'
  | 'sedan'
  | 'coupe'
  | 'convertible'
  | 'wagon'
  | 'suv'
  | 'offroad_suv'
  | 'sports'
  | 'supercar'
  | 'pickup'
  | 'van'
  | 'taxi'
  | 'bus'
  | 'school_bus'
  | 'coach'
  | 'truck'
  | 'semi_truck'
  | 'tanker'
  | 'mixer'
  | 'police'
  | 'ambulance'
  | 'fire_engine'
  | 'motorcycle'
  | 'bicycle'
  | 'tractor';

export interface HudSnapshot {
  speedKmh: number;
  gear: number;
  rpmRatio: number;
  rpm: number;
  distanceM: number;
  bestDistanceM: number;
  score: number;
  maxSpeedKmh: number;
  nitro: number; // 0..100
  nitroActive: boolean;
  nearMissText: string | null;
  integrity: number; // 0..100
  absActive: boolean;
  tcsActive: boolean;
  escActive: boolean;
  gLong: number; // longitudinal acceleration in g (+ accel, - brake)
  gLat: number; // lateral acceleration in g (+ right, - left)
  gripUsage: number; // 0..1 tire friction circle saturation
  throttleInput: number;
  brakeInput: number;
  fuelPct: number; // 0..100
  tireTempC: number;
  brakeTempC: number;
  tireWearPct: number; // 0..100 remaining tread
  airborne: boolean;
  windSpeedMs: number;
  realismMode: RealismMode;
  vehicleClass: VehicleClassId;
  cameraView: CameraView;
  timeOfDay: TimeOfDay;
  biome: BiomeId;
  regionName: string;
  surface: SurfaceType;
  elevationM: number;
  tripTimeSec: number;
  avgSpeedKmh: number;
  contacts: number;
  playerX: number;
  playerZ: number;
  headingRad: number;
  currentStreet: string;
  compass: string;
  waypointNodeId: string | null;
  waypointLabel: string | null;
  waypointDistM: number | null;
  waypointEtaSec: number | null;
  trafficDots: Array<{ x: number; z: number }>;
  isNewBest: boolean;
  crashReason: string | null;
}

export interface PersistedRecords {
  bestDistanceM: number;
  bestScore: number;
  paintId: PaintId;
  settings: GameSettings;
}

const STORAGE_KEY = 'neon_drive_save_v1';

export function loadPersistedRecords(): PersistedRecords {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        bestDistanceM: 0,
        bestScore: 0,
        paintId: 'blue',
        settings: { ...DEFAULT_SETTINGS },
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedRecords>;
    const validPaint = PAINT_FINISHES.some((p) => p.id === parsed.paintId)
      ? (parsed.paintId as PaintId)
      : 'blue';
    return {
      bestDistanceM: typeof parsed.bestDistanceM === 'number' ? Math.max(0, parsed.bestDistanceM) : 0,
      bestScore: typeof parsed.bestScore === 'number' ? Math.max(0, parsed.bestScore) : 0,
      paintId: validPaint,
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
      },
    };
  } catch {
    return {
      bestDistanceM: 0,
      bestScore: 0,
      paintId: 'blue',
      settings: { ...DEFAULT_SETTINGS },
    };
  }
}

export function savePersistedRecords(records: PersistedRecords): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

// Road geometry constants shared across city builder, player car, and traffic director
export const ROAD_WIDTH = 20;
export const LANE_COUNT = 4;
export const LANE_WIDTH = ROAD_WIDTH / LANE_COUNT; // 5.0m each
export const LANE_CENTERS = [-7.5, -2.5, 2.5, 7.5]; // Left 2 oncoming, Right 2 same-direction (all closing toward player)
export const ROAD_HALF_PLAYABLE = 8.45;
export const CHUNK_LENGTH = 90;
export const ACTIVE_CHUNKS = 7;
