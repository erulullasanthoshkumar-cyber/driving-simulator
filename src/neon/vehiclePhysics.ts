import { CITY_BUILDINGS, type CityBuilding } from './cityMap.ts';
import type { RealismMode, SurfaceType, TimeOfDay, VehicleClassId } from './types.ts';

// Fundamental SI constants
export const GRAVITY = 9.81; // m/s^2
export const AIR_DENSITY = 1.225; // kg/m^3
export const FUEL_DENSITY_KG_PER_L = 0.75; // gasoline kg/L
export const AMBIENT_TEMP_C = 22;

export type DrivetrainLayout = 'FWD' | 'RWD' | 'AWD';

export interface VehiclePhysicsSpec {
  id: VehicleClassId;
  label: string;
  dryMassKg: number;
  iz: number; // yaw moment of inertia (kg*m^2)
  ix: number; // roll moment of inertia (kg*m^2)
  iy: number; // pitch moment of inertia (kg*m^2)
  wheelbaseF: number; // CoG to front axle (m)
  wheelbaseR: number; // CoG to rear axle (m)
  trackF: number; // front track width (m)
  trackR: number; // rear track width (m)
  cgHeight: number; // CoG height above road (m)
  wheelRadius: number; // effective rolling radius (m)
  wheelInertia: number; // per-wheel rotational inertia (kg*m^2)
  chassisRadius: number; // collision hull radius (m)
  frontalArea: number; // m^2
  cd: number; // drag coefficient
  clA: number; // downforce area Cl*A (m^2)
  aeroFrontBalance: number; // 0..1 fraction of downforce on front axle
  drivetrain: DrivetrainLayout;
  torqueSplitFront: number; // 0..1 fraction of drive torque to front axle
  gearRatios: number[];
  reverseRatio: number;
  finalDrive: number;
  drivetrainEff: number;
  peakTorqueNm: number;
  boostTorqueNm: number;
  idleRpm: number;
  redlineRpm: number;
  shiftUpRpm: number;
  shiftDownRpm: number;
  maxReverseMs: number;
  maxForwardMs: number;
  brakeMaxNm: number; // total 4-wheel brake torque capacity (N*m)
  brakeBiasFront: number; // 0..1 front brake bias
  springKFront: number; // N/m per wheel
  springKRear: number; // N/m per wheel
  damperCFront: number; // N*s/m per wheel
  damperCRear: number; // N*s/m per wheel
  arbRollRatioFront: number; // 0..1 fraction of roll stiffness carried by front axle
  maxSuspTravel: number; // m
  maxSteerLowRad: number;
  maxSteerHighRad: number;
  fuelCapacityL: number;
  tireBaseMu: number;
  cornerStiffnessScale: number;
}

export const VEHICLE_CLASSES: Record<VehicleClassId, VehiclePhysicsSpec> = {
  supercar: {
    id: 'supercar',
    label: 'GT-R Supercar (AWD)',
    dryMassKg: 1424.5, // + 55.5 kg full tank (74L) = 1480 kg curb
    iz: 2650,
    ix: 640,
    iy: 2480,
    wheelbaseF: 1.24,
    wheelbaseR: 1.44,
    trackF: 1.62,
    trackR: 1.64,
    cgHeight: 0.44,
    wheelRadius: 0.34,
    wheelInertia: 1.15,
    chassisRadius: 1.55,
    frontalArea: 1.98,
    cd: 0.33,
    clA: 0.62,
    aeroFrontBalance: 0.38,
    drivetrain: 'AWD',
    torqueSplitFront: 0.4,
    gearRatios: [3.42, 2.25, 1.62, 1.24, 0.98, 0.8],
    reverseRatio: 3.25,
    finalDrive: 3.85,
    drivetrainEff: 0.88,
    peakTorqueNm: 540,
    boostTorqueNm: 685,
    idleRpm: 950,
    redlineRpm: 7800,
    shiftUpRpm: 7250,
    shiftDownRpm: 3100,
    maxReverseMs: 11.8,
    maxForwardMs: 96,
    brakeMaxNm: 7600,
    brakeBiasFront: 0.64,
    springKFront: 46000,
    springKRear: 42000,
    damperCFront: 4200,
    damperCRear: 3900,
    arbRollRatioFront: 0.56,
    maxSuspTravel: 0.14,
    maxSteerLowRad: 0.46,
    maxSteerHighRad: 0.088,
    fuelCapacityL: 74,
    tireBaseMu: 1.0,
    cornerStiffnessScale: 1.0,
  },
  sedan: {
    id: 'sedan',
    label: 'Sport Sedan (RWD)',
    dryMassKg: 1511, // + 49 kg full tank (65L) = 1560 kg curb
    iz: 2890,
    ix: 720,
    iy: 2740,
    wheelbaseF: 1.32,
    wheelbaseR: 1.48,
    trackF: 1.56,
    trackR: 1.58,
    cgHeight: 0.52,
    wheelRadius: 0.33,
    wheelInertia: 1.08,
    chassisRadius: 1.58,
    frontalArea: 2.18,
    cd: 0.3,
    clA: 0.16,
    aeroFrontBalance: 0.42,
    drivetrain: 'RWD',
    torqueSplitFront: 0.0,
    gearRatios: [3.6, 2.32, 1.65, 1.26, 1.0, 0.82],
    reverseRatio: 3.3,
    finalDrive: 3.65,
    drivetrainEff: 0.87,
    peakTorqueNm: 410,
    boostTorqueNm: 515,
    idleRpm: 850,
    redlineRpm: 7200,
    shiftUpRpm: 6700,
    shiftDownRpm: 2750,
    maxReverseMs: 11.2,
    maxForwardMs: 80,
    brakeMaxNm: 6900,
    brakeBiasFront: 0.65,
    springKFront: 36000,
    springKRear: 34000,
    damperCFront: 3600,
    damperCRear: 3400,
    arbRollRatioFront: 0.54,
    maxSuspTravel: 0.17,
    maxSteerLowRad: 0.48,
    maxSteerHighRad: 0.092,
    fuelCapacityL: 65,
    tireBaseMu: 0.94,
    cornerStiffnessScale: 0.92,
  },
  suv: {
    id: 'suv',
    label: 'Performance SUV (AWD)',
    dryMassKg: 2211, // + 69 kg full tank (92L) = 2280 kg curb
    iz: 4450,
    ix: 1180,
    iy: 4220,
    wheelbaseF: 1.38,
    wheelbaseR: 1.54,
    trackF: 1.68,
    trackR: 1.7,
    cgHeight: 0.72,
    wheelRadius: 0.39,
    wheelInertia: 1.65,
    chassisRadius: 1.76,
    frontalArea: 2.86,
    cd: 0.38,
    clA: 0.08,
    aeroFrontBalance: 0.5,
    drivetrain: 'AWD',
    torqueSplitFront: 0.45,
    gearRatios: [3.85, 2.45, 1.74, 1.32, 1.0, 0.78],
    reverseRatio: 3.45,
    finalDrive: 3.92,
    drivetrainEff: 0.85,
    peakTorqueNm: 590,
    boostTorqueNm: 720,
    idleRpm: 800,
    redlineRpm: 6600,
    shiftUpRpm: 6150,
    shiftDownRpm: 2500,
    maxReverseMs: 10.6,
    maxForwardMs: 70,
    brakeMaxNm: 10800,
    brakeBiasFront: 0.62,
    springKFront: 42000,
    springKRear: 44000,
    damperCFront: 4600,
    damperCRear: 4700,
    arbRollRatioFront: 0.52,
    maxSuspTravel: 0.24,
    maxSteerLowRad: 0.49,
    maxSteerHighRad: 0.09,
    fuelCapacityL: 92,
    tireBaseMu: 0.91,
    cornerStiffnessScale: 0.84,
  },
  truck: {
    id: 'truck',
    label: 'Heavy Truck (RWD)',
    dryMassKg: 4730, // + 120 kg full tank (160L) = 4850 kg curb
    iz: 12800,
    ix: 3250,
    iy: 12200,
    wheelbaseF: 1.85,
    wheelbaseR: 2.35,
    trackF: 1.98,
    trackR: 2.02,
    cgHeight: 1.05,
    wheelRadius: 0.48,
    wheelInertia: 2.9,
    chassisRadius: 2.15,
    frontalArea: 5.4,
    cd: 0.68,
    clA: 0.0,
    aeroFrontBalance: 0.5,
    drivetrain: 'RWD',
    torqueSplitFront: 0.0,
    gearRatios: [4.65, 2.95, 2.02, 1.48, 1.12, 0.86],
    reverseRatio: 4.1,
    finalDrive: 4.15,
    drivetrainEff: 0.83,
    peakTorqueNm: 920,
    boostTorqueNm: 1080,
    idleRpm: 700,
    redlineRpm: 5200,
    shiftUpRpm: 4750,
    shiftDownRpm: 1950,
    maxReverseMs: 9.2,
    maxForwardMs: 52,
    brakeMaxNm: 22500,
    brakeBiasFront: 0.58,
    springKFront: 68000,
    springKRear: 78000,
    damperCFront: 7200,
    damperCRear: 7800,
    arbRollRatioFront: 0.48,
    maxSuspTravel: 0.28,
    maxSteerLowRad: 0.46,
    maxSteerHighRad: 0.08,
    fuelCapacityL: 160,
    tireBaseMu: 0.84,
    cornerStiffnessScale: 0.72,
  },
};

export interface SurfaceMaterialSpec {
  muPeak: number;
  muSlide: number;
  crr: number;
  roughness: number; // bump amplitude in meters
  dragMult: number;
  wetFactor: number; // gentle wet grip multiplier applied in simulation/advanced modes
}

export const SURFACE_MATERIALS: Record<SurfaceType, SurfaceMaterialSpec> = {
  asphalt: {
    muPeak: 1.08,
    muSlide: 0.94,
    crr: 0.014,
    roughness: 0.008,
    dragMult: 1.0,
    wetFactor: 0.89,
  },
  runway: {
    muPeak: 1.1,
    muSlide: 0.96,
    crr: 0.013,
    roughness: 0.005,
    dragMult: 1.0,
    wetFactor: 0.9,
  },
  bridge: {
    muPeak: 1.04,
    muSlide: 0.9,
    crr: 0.014,
    roughness: 0.011,
    dragMult: 1.0,
    wetFactor: 0.86,
  },
  dirt: {
    muPeak: 0.82,
    muSlide: 0.72,
    crr: 0.044,
    roughness: 0.042,
    dragMult: 1.32,
    wetFactor: 0.84,
  },
  sand: {
    muPeak: 0.72,
    muSlide: 0.64,
    crr: 0.068,
    roughness: 0.055,
    dragMult: 1.6,
    wetFactor: 0.95,
  },
  grass: {
    muPeak: 0.84,
    muSlide: 0.74,
    crr: 0.036,
    roughness: 0.034,
    dragMult: 1.24,
    wetFactor: 0.83,
  },
};

// Wheel index ordering: 0 = FL, 1 = FR, 2 = RL, 3 = RR
export interface WheelState {
  id: 'FL' | 'FR' | 'RL' | 'RR';
  isFront: boolean;
  isLeft: boolean;
  omega: number; // rad/s
  slipRatio: number; // regularized longitudinal slip (-1..1)
  slipAngle: number; // rad
  fz: number; // normal load (N)
  suspComp: number; // compression (m)
  suspVel: number; // m/s
  tempC: number; // tire tread temperature (C)
  brakeTempC: number; // brake rotor temperature (C)
  wear: number; // 0 = new, 1 = worn
  surface: SurfaceType;
  onGround: boolean;
  contactY: number;
  muEff: number;
  fx: number; // local longitudinal force (N)
  fy: number; // local lateral force (N)
}

export function createInitialWheels(): [WheelState, WheelState, WheelState, WheelState] {
  const mk = (id: 'FL' | 'FR' | 'RL' | 'RR', isFront: boolean, isLeft: boolean): WheelState => ({
    id,
    isFront,
    isLeft,
    omega: 0,
    slipRatio: 0,
    slipAngle: 0,
    fz: 0,
    suspComp: 0,
    suspVel: 0,
    tempC: 34,
    brakeTempC: 45,
    wear: 0,
    surface: 'asphalt',
    onGround: true,
    contactY: 0,
    muEff: 1.08,
    fx: 0,
    fy: 0,
  });
  return [mk('FL', true, true), mk('FR', true, false), mk('RL', false, true), mk('RR', false, false)];
}

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

/** Simplified Pacejka Magic Formula producing normalized force factor in [-D, D]. */
export function pacejkaNormalized(x: number, B: number, C: number, E: number): number {
  const bx = B * x;
  return Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

/** Tire load sensitivity: friction coefficient drops slightly as vertical load rises beyond nominal. */
export function tireLoadSensitivity(fz: number, nominalFz: number): number {
  if (nominalFz <= 1) return 1;
  const ratio = (fz - nominalFz) / nominalFz;
  return clamp(1 - 0.075 * ratio, 0.84, 1.08);
}

/** Grip modifier from tread temperature (peaks near 80–100 C) and wear. */
export function tireConditionFactor(tempC: number, wear: number, mode: RealismMode): number {
  if (mode === 'accessible') return 1.0;
  // Cold tires slightly less sticky; hot tires fade modestly above 115 C
  let tempFactor = 1.0;
  if (tempC < 65) {
    tempFactor = 0.94 + clamp((tempC - 20) / 45, 0, 1) * 0.06;
  } else if (tempC > 110) {
    tempFactor = 1.0 - clamp((tempC - 110) / 90, 0, 1) * (mode === 'advanced' ? 0.14 : 0.07);
  }
  const wearPenalty = mode === 'advanced' ? wear * 0.22 : wear * 0.09;
  return clamp(tempFactor * (1 - wearPenalty), 0.72, 1.04);
}

/** Effective surface grip factoring weather, mode, and mild high-speed hydroplaning in rain. */
export function computeEffectiveMu(
  surface: SurfaceType,
  spec: VehiclePhysicsSpec,
  speedMs: number,
  fz: number,
  nominalFz: number,
  tempC: number,
  wear: number,
  timeOfDay: TimeOfDay,
  mode: RealismMode,
): number {
  const mat = SURFACE_MATERIALS[surface] ?? SURFACE_MATERIALS.asphalt;
  const loadFactor = tireLoadSensitivity(fz, nominalFz);
  const condFactor = tireConditionFactor(tempC, wear, mode);

  // Weather scaling respects accessible dry feel & avoids overly slippery rain
  let weatherFactor = 1.0;
  if (timeOfDay === 'rain' && mode !== 'accessible') {
    const baseWet = mode === 'advanced' ? mat.wetFactor - 0.05 : mat.wetFactor;
    const hydroFactor =
      speedMs > 30
        ? clamp(((speedMs - 30) / 55) * (mode === 'advanced' ? 0.09 : 0.04), 0, 0.09)
        : 0;
    weatherFactor = Math.max(0.72, baseWet - hydroFactor);
  }

  const accessibleBonus = mode === 'accessible' ? 1.08 : 1.0;
  return clamp(mat.muPeak * spec.tireBaseMu * loadFactor * condFactor * weatherFactor * accessibleBonus, 0.42, 1.28);
}

/** Regularized longitudinal slip ratio avoiding division by zero near standstill. */
export function computeSlipRatio(wheelTangentialSpeed: number, contactSpeedLong: number): number {
  const denom = Math.max(Math.abs(contactSpeedLong), Math.abs(wheelTangentialSpeed), 0.75);
  return clamp((wheelTangentialSpeed - contactSpeedLong) / denom, -1.5, 1.5);
}

/** Brake rotor thermal fade multiplier. */
export function computeBrakeFadeFactor(brakeTempC: number, mode: RealismMode): number {
  if (mode === 'accessible' || brakeTempC < 480) return 1.0;
  const excess = clamp((brakeTempC - 480) / 420, 0, 1);
  return 1.0 - excess * (mode === 'advanced' ? 0.34 : 0.16);
}

/** Step tire tread & brake rotor temperatures + gradual tread wear. */
export function stepWheelThermals(
  wheel: WheelState,
  slipWorkW: number,
  brakeWorkW: number,
  airSpeedMs: number,
  mode: RealismMode,
  dt: number,
): void {
  const coolingGain = 0.032 + Math.min(0.085, Math.abs(airSpeedMs) * 0.0022);
  // Tire temperature
  const tireHeatRate = (slipWorkW * 0.00055) / 10.0;
  const tireCoolRate = (wheel.tempC - (AMBIENT_TEMP_C + 10)) * coolingGain;
  wheel.tempC = clamp(wheel.tempC + (tireHeatRate - tireCoolRate) * dt, AMBIENT_TEMP_C, 195);

  // Brake rotor temperature
  const brakeHeatRate = (brakeWorkW * 0.0014) / 10.0;
  const brakeCoolRate = (wheel.brakeTempC - (AMBIENT_TEMP_C + 12)) * (coolingGain * 1.45);
  wheel.brakeTempC = clamp(wheel.brakeTempC + (brakeHeatRate - brakeCoolRate) * dt, AMBIENT_TEMP_C, 920);

  // Tread wear from high slip work
  if (mode !== 'accessible' && wheel.onGround && slipWorkW > 450) {
    const wearRate = mode === 'advanced' ? 2.8e-7 : 9e-8;
    wheel.wear = clamp(wheel.wear + slipWorkW * wearRate * dt, 0, 1);
  }
}

/** Fuel burn rate (L/s) proportional to engine power output. */
export function computeFuelBurnRateLps(
  rpm: number,
  throttleCmd: number,
  boostActive: boolean,
  idleRpm: number,
  redlineRpm: number,
  mode: RealismMode,
): number {
  if (mode === 'accessible') return 0;
  const rpmNorm = clamp((rpm - idleRpm) / Math.max(1000, redlineRpm - idleRpm), 0, 1);
  const idleFlow = 0.00038; // ~1.35 L/h
  const loadFlow = throttleCmd * (0.0018 + rpmNorm * 0.0062) * (boostActive ? 1.55 : 1.0);
  const modeScale = mode === 'advanced' ? 1.15 : 0.75;
  return (idleFlow + loadFlow) * modeScale;
}

/** World-space ambient wind vector (m/s) varying smoothly by weather & elevation. */
export function computeWindVector(
  timeOfDay: TimeOfDay,
  timeSec: number,
  elevationM: number,
  mode: RealismMode,
): { wx: number; wz: number; speedMs: number } {
  if (mode === 'accessible') return { wx: 0, wz: 0, speedMs: 0 };
  const base =
    timeOfDay === 'rain' ? 6.8 : timeOfDay === 'sunset' ? 3.2 : timeOfDay === 'night' ? 2.4 : 2.8;
  const altBoost = clamp(elevationM / 110, 0, 1) * 4.5;
  const gust = Math.sin(timeSec * 0.27) * 1.4 + Math.sin(timeSec * 0.71) * 0.6;
  const speedMs = Math.max(0, (base + altBoost + gust) * (mode === 'advanced' ? 1.0 : 0.65));
  const dir = 0.62 + Math.sin(timeSec * 0.09) * 0.4;
  return {
    wx: Math.cos(dir) * speedMs,
    wz: Math.sin(dir) * speedMs,
    speedMs,
  };
}

/** Engine torque curve sampling (N*m) for any configured vehicle class. */
export function sampleVehicleEngineTorque(
  spec: VehiclePhysicsSpec,
  rpm: number,
  boostActive: boolean,
): number {
  const r = clamp((rpm - spec.idleRpm) / Math.max(1000, spec.redlineRpm - spec.idleRpm), 0, 1);
  const curve =
    r < 0.55 ? 0.72 + (r / 0.55) * 0.28 : 1.0 - Math.pow((r - 0.55) / 0.45, 1.8) * 0.24;
  return (boostActive ? spec.boostTorqueNm : spec.peakTorqueNm) * curve;
}

// === Spatial hash grid for solid CITY_BUILDINGS rigid-body collisions ===
const CELL_SIZE = 64;
const buildingGrid = new Map<string, CityBuilding[]>();

function gridKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

(() => {
  for (const b of CITY_BUILDINGS) {
    const minCx = Math.floor((b.x - b.w * 0.5 - 4) / CELL_SIZE);
    const maxCx = Math.floor((b.x + b.w * 0.5 + 4) / CELL_SIZE);
    const minCz = Math.floor((b.z - b.d * 0.5 - 4) / CELL_SIZE);
    const maxCz = Math.floor((b.z + b.d * 0.5 + 4) / CELL_SIZE);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = gridKey(cx, cz);
        let bucket = buildingGrid.get(key);
        if (!bucket) {
          bucket = [];
          buildingGrid.set(key, bucket);
        }
        bucket.push(b);
      }
    }
  }
})();

export interface BuildingCollisionResult {
  collided: boolean;
  nx: number;
  nz: number;
  penetration: number;
  contactX: number;
  contactZ: number;
  dv: number; // velocity impulse magnitude (m/s)
  energyLossJ: number; // kinetic energy dissipated in collision (J)
  outVx: number;
  outVz: number;
  outYawRateDelta: number;
  outX: number;
  outZ: number;
}

/**
 * Resolves solid circle-vs-AABB collision against CITY_BUILDINGS with
 * restitution, tangential scraping friction, angular deflection, and energy loss.
 */
export function resolveBuildingCollision(
  x: number,
  y: number,
  z: number,
  vx: number,
  vz: number,
  yaw: number,
  radius: number,
  massKg: number,
  iz: number,
): BuildingCollisionResult {
  const cx = Math.floor(x / CELL_SIZE);
  const cz = Math.floor(z / CELL_SIZE);
  const bucket = buildingGrid.get(gridKey(cx, cz));

  if (!bucket || bucket.length === 0) {
    return {
      collided: false,
      nx: 0,
      nz: 0,
      penetration: 0,
      contactX: x,
      contactZ: z,
      dv: 0,
      energyLossJ: 0,
      outVx: vx,
      outVz: vz,
      outYawRateDelta: 0,
      outX: x,
      outZ: z,
    };
  }

  let outX = x;
  let outZ = z;
  let outVx = vx;
  let outVz = vz;
  let outYawRateDelta = 0;
  let collided = false;
  let bestNx = 0;
  let bestNz = 0;
  let bestPen = 0;
  let bestContactX = x;
  let bestContactZ = z;
  let totalDv = 0;
  let totalEnergyLoss = 0;

  for (let i = 0; i < bucket.length; i++) {
    const b = bucket[i];
    // Ignore if airborne well above roof
    if (y > b.maxCornerY + b.h + 1.5) continue;

    const hw = b.w * 0.5;
    const hd = b.d * 0.5;
    const closestX = clamp(outX, b.x - hw, b.x + hw);
    const closestZ = clamp(outZ, b.z - hd, b.z + hd);
    let dx = outX - closestX;
    let dz = outZ - closestZ;
    let distSq = dx * dx + dz * dz;

    if (distSq >= radius * radius) continue;

    let nx = 0;
    let nz = 0;
    let pen = 0;
    if (distSq > 1e-6) {
      const dist = Math.sqrt(distSq);
      nx = dx / dist;
      nz = dz / dist;
      pen = radius - dist;
    } else {
      // Deep inside box fallback: push out along nearest face
      const dLeft = Math.abs(outX - (b.x - hw));
      const dRight = Math.abs(b.x + hw - outX);
      const dTop = Math.abs(outZ - (b.z - hd));
      const dBot = Math.abs(b.z + hd - outZ);
      const m = Math.min(dLeft, dRight, dTop, dBot);
      if (m === dLeft) {
        nx = -1;
        nz = 0;
        pen = dLeft + radius;
      } else if (m === dRight) {
        nx = 1;
        nz = 0;
        pen = dRight + radius;
      } else if (m === dTop) {
        nx = 0;
        nz = -1;
        pen = dTop + radius;
      } else {
        nx = 0;
        nz = 1;
        pen = dBot + radius;
      }
    }

    outX += nx * pen;
    outZ += nz * pen;
    collided = true;
    if (pen > bestPen) {
      bestPen = pen;
      bestNx = nx;
      bestNz = nz;
      bestContactX = closestX;
      bestContactZ = closestZ;
    }

    const vn = outVx * nx + outVz * nz;
    if (vn < 0) {
      const restitution = 0.22;
      const preKe = 0.5 * massKg * (outVx * outVx + outVz * outVz);
      const jn = -(1 + restitution) * vn * massKg;
      outVx += (jn * nx) / massKg;
      outVz += (jn * nz) / massKg;

      // Tangential wall-scraping Coulomb friction
      const tx = -nz;
      const tz = nx;
      const vt = outVx * tx + outVz * tz;
      const muWall = 0.36;
      const jt = clamp(-vt * massKg, -muWall * jn, muWall * jn);
      outVx += (jt * tx) / massKg;
      outVz += (jt * tz) / massKg;

      const postKe = 0.5 * massKg * (outVx * outVx + outVz * outVz);
      const dv = Math.abs(jn) / massKg;
      totalDv += dv;
      totalEnergyLoss += Math.max(0, preKe - postKe);

      // Rotational yaw torque around CoG from off-center scrape/glancing hit
      const rx = closestX - outX;
      const rz = closestZ - outZ;
      const impulseX = jn * nx + jt * tx;
      const impulseZ = jn * nz + jt * tz;
      const torqueY = rx * impulseZ - rz * impulseX;
      outYawRateDelta += clamp((torqueY / Math.max(500, iz)) * 0.28, -0.55, 0.55);
    }
  }

  // Keep yaw sign unused-check happy if needed (used for optional forward alignment later)
  void yaw;

  return {
    collided,
    nx: bestNx,
    nz: bestNz,
    penetration: bestPen,
    contactX: bestContactX,
    contactZ: bestContactZ,
    dv: totalDv,
    energyLossJ: totalEnergyLoss,
    outVx,
    outVz,
    outYawRateDelta,
    outX,
    outZ,
  };
}

export interface OBBContact {
  collided: boolean;
  /** Minimum translation unit normal pointing from B toward A (pushes A out of B). */
  nx: number;
  nz: number;
  /** Penetration depth along (nx, nz) in meters. */
  penetration: number;
  contactX: number;
  contactZ: number;
}

/**
 * Exact 2D Separating Axis Theorem (SAT) collision test for two oriented rectangles.
 * Convention matches the simulator: yaw = 0 faces -Z (North), +PI/2 faces +X (East).
 * Forward axis = (sin(yaw), -cos(yaw)), right axis = (cos(yaw), sin(yaw)).
 */
export function resolveOBBCollision(
  ax: number,
  az: number,
  aYaw: number,
  aHalfW: number,
  aHalfL: number,
  bx: number,
  bz: number,
  bYaw: number,
  bHalfW: number,
  bHalfL: number,
): OBBContact {
  const sinA = Math.sin(aYaw);
  const cosA = Math.cos(aYaw);
  const sinB = Math.sin(bYaw);
  const cosB = Math.cos(bYaw);

  // Local right (W) and forward (L) unit axes for boxes A and B
  const aRx = cosA;
  const aRz = sinA;
  const aFx = sinA;
  const aFz = -cosA;

  const bRx = cosB;
  const bRz = sinB;
  const bFx = sinB;
  const bFz = -cosB;

  const dx = ax - bx;
  const dz = az - bz;

  // Quick bounding-radius reject
  const radA = Math.hypot(aHalfW, aHalfL);
  const radB = Math.hypot(bHalfW, bHalfL);
  if (dx * dx + dz * dz > (radA + radB) * (radA + radB)) {
    return { collided: false, nx: 0, nz: 0, penetration: 0, contactX: 0, contactZ: 0 };
  }

  let minOverlap = Infinity;
  let bestNx = 0;
  let bestNz = 0;

  // Test the 4 unique separating axes (A's right/forward, B's right/forward)
  const axesX = [aRx, aFx, bRx, bFx];
  const axesZ = [aRz, aFz, bRz, bFz];
  for (let i = 0; i < 4; i++) {
    const ux = axesX[i];
    const uz = axesZ[i];
    const projDist = dx * ux + dz * uz;
    const extA = Math.abs(ux * aRx + uz * aRz) * aHalfW + Math.abs(ux * aFx + uz * aFz) * aHalfL;
    const extB = Math.abs(ux * bRx + uz * bRz) * bHalfW + Math.abs(ux * bFx + uz * bFz) * bHalfL;
    const overlap = extA + extB - Math.abs(projDist);
    if (overlap <= 0) {
      return { collided: false, nx: 0, nz: 0, penetration: 0, contactX: 0, contactZ: 0 };
    }
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sign = projDist >= 0 ? 1 : -1;
      bestNx = ux * sign;
      bestNz = uz * sign;
    }
  }

  // Approximate contact point clamped onto box A's surface toward B
  const relA = (bx - ax) * aRx + (bz - az) * aRz;
  const fwdA = (bx - ax) * aFx + (bz - az) * aFz;
  const cRight = clamp(relA, -aHalfW, aHalfW);
  const cFwd = clamp(fwdA, -aHalfL, aHalfL);
  const contactX = ax + aRx * cRight + aFx * cFwd;
  const contactZ = az + aRz * cRight + aFz * cFwd;

  return {
    collided: true,
    nx: bestNx,
    nz: bestNz,
    penetration: minOverlap,
    contactX,
    contactZ,
  };
}

export interface VehiclePairImpulseResult {
  ax: number;
  az: number;
  aVx: number;
  aVz: number;
  aYawRateDelta: number;
  bx: number;
  bz: number;
  bVx: number;
  bVz: number;
  dvA: number;
  tangentialSpeed: number;
  energyLossJ: number;
  normalImpulse: number;
}

/**
 * Resolves a solid inelastic collision between rigid vehicle A (player) and rigid vehicle B (NPC/trailer/train/site).
 * Enforces inverse-mass positional separation, Newton's 3rd Law normal impulse, Coulomb scraping friction,
 * angular yaw torque, and strictly non-increasing kinetic energy.
 */
export function resolveVehiclePairImpulse(
  ax: number,
  az: number,
  aVx: number,
  aVz: number,
  aMassKg: number,
  aIz: number,
  bx: number,
  bz: number,
  bVx: number,
  bVz: number,
  bMassKg: number,
  nx: number,
  nz: number,
  penetration: number,
  contactX: number,
  contactZ: number,
  restitution = 0.24,
  muFriction = 0.34,
): VehiclePairImpulseResult {
  const invM1 = 1 / Math.max(100, aMassKg);
  const invM2 = bMassKg === Infinity ? 0 : 1 / Math.max(100, bMassKg);
  const invSum = invM1 + invM2;
  const w1 = invM1 / invSum;
  const w2 = invM2 / invSum;

  // Hard positional separation so overlapping solid boxes are immediately pushed apart
  const sep = penetration + 0.008;
  const outAx = ax + nx * sep * w1;
  const outAz = az + nz * sep * w1;
  const outBx = bx - nx * sep * w2;
  const outBz = bz - nz * sep * w2;

  let outAVx = aVx;
  let outAVz = aVz;
  let outBVx = bVx;
  let outBVz = bVz;
  let outAYawRateDelta = 0;
  let dvA = 0;
  let energyLossJ = 0;
  let normalImpulse = 0;

  const rvx = aVx - bVx;
  const rvz = aVz - bVz;
  const tx = -nz;
  const tz = nx;
  const vt = rvx * tx + rvz * tz;
  const vn = rvx * nx + rvz * nz;

  if (vn < 0) {
    const preKe =
      0.5 * aMassKg * (aVx * aVx + aVz * aVz) +
      (bMassKg === Infinity ? 0 : 0.5 * bMassKg * (bVx * bVx + bVz * bVz));

    const jn = (-(1 + restitution) * vn) / invSum;
    normalImpulse = jn;
    outAVx += jn * nx * invM1;
    outAVz += jn * nz * invM1;
    outBVx -= jn * nx * invM2;
    outBVz -= jn * nz * invM2;

    // Tangential Coulomb metal-to-metal scraping friction
    const jt = clamp(-vt / invSum, -muFriction * jn, muFriction * jn);
    outAVx += jt * tx * invM1;
    outAVz += jt * tz * invM1;
    outBVx -= jt * tx * invM2;
    outBVz -= jt * tz * invM2;

    const postKe =
      0.5 * aMassKg * (outAVx * outAVx + outAVz * outAVz) +
      (bMassKg === Infinity ? 0 : 0.5 * bMassKg * (outBVx * outBVx + outBVz * outBVz));
    energyLossJ = Math.max(0, preKe - postKe);
    dvA = jn * invM1;

    // Off-center yaw torque around vehicle A's center of gravity
    const rx = contactX - outAx;
    const rz = contactZ - outAz;
    const impX = jn * nx + jt * tx;
    const impZ = jn * nz + jt * tz;
    const torqueY = rx * impZ - rz * impX;
    outAYawRateDelta = clamp((torqueY / Math.max(500, aIz)) * 0.25, -0.65, 0.65);
  }

  return {
    ax: outAx,
    az: outAz,
    aVx: outAVx,
    aVz: outAVz,
    aYawRateDelta: outAYawRateDelta,
    bx: outBx,
    bz: outBz,
    bVx: outBVx,
    bVz: outBVz,
    dvA,
    tangentialSpeed: Math.abs(vt),
    energyLossJ,
    normalImpulse,
  };
}
