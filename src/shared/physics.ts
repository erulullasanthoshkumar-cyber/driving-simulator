import {
  findClosestTrackPoint,
  getGridSlotTransform,
  sampleTrack,
  type TrackDefinition,
} from './tracks.ts';
import type {
  CarPhysicsState,
  CompactCarSnapshot,
  Difficulty,
  InputState,
} from './types.ts';

export const CAR_RADIUS = 1.65;
export const MAX_FORWARD_SPEED = 46; // m/s (~165 km/h base arcade feel, scaled to 240+ km/h readout)
export const MAX_REVERSE_SPEED = 14;
export const SPEED_TO_KMH = 4.6;

export function createCarState(
  track: TrackDefinition,
  slotIndex: number,
  meta: {
    id: string;
    name: string;
    liveryId: string;
    isBot: boolean;
    isHuman: boolean;
    difficulty?: Difficulty;
  },
): CarPhysicsState {
  const slot = getGridSlotTransform(track, slotIndex);
  const baseSkill =
    meta.difficulty === 'rookie' ? 0.78 : meta.difficulty === 'ace' ? 0.99 : 0.89;
  const jitter = ((slotIndex * 37) % 10) / 100 - 0.04; // deterministic spread

  return {
    id: meta.id,
    name: meta.name,
    liveryId: meta.liveryId,
    isBot: meta.isBot,
    isHuman: meta.isHuman,
    x: slot.x,
    y: 0,
    z: slot.z,
    vx: 0,
    vz: 0,
    heading: slot.heading,
    speed: 0,
    steerAngle: 0,
    driftAngle: 0,
    drifting: false,
    nitro: 60,
    nitroActive: false,
    onOffroad: false,
    braking: false,
    wrongWay: false,
    lap: 1,
    checkpoint: 0,
    trackS: slot.s,
    lateralOffset: slot.lateralOffset,
    totalProgress: -12 - Math.floor(slotIndex / 2) * 9.5,
    finished: false,
    finishTime: null,
    lapStartTime: 0,
    bestLapMs: null,
    lastLapMs: null,
    boostTimer: 0,
    hitFlash: 0,
    position: slotIndex + 1,
    aiTargetOffset: slot.lateralOffset * 0.6,
    aiLaneTimer: 1.5 + slotIndex * 0.4,
    aiSkill: Math.min(1.03, Math.max(0.72, baseSkill + jitter)),
  };
}

export function resetCarToTrack(track: TrackDefinition, car: CarPhysicsState): void {
  const sm = sampleTrack(track, car.trackS);
  car.x = sm.x;
  car.z = sm.z;
  car.vx = 0;
  car.vz = 0;
  car.speed = 0;
  car.heading = Math.atan2(sm.tx, sm.tz);
  car.driftAngle = 0;
  car.drifting = false;
  car.lateralOffset = 0;
  car.wrongWay = false;
}

export function computeBotInput(
  track: TrackDefinition,
  car: CarPhysicsState,
  allCars: CarPhysicsState[],
  dt: number,
  difficulty: Difficulty,
): InputState {
  if (car.finished) {
    return {
      throttle: false,
      brake: car.speed > 4,
      left: false,
      right: false,
      drift: false,
      nitro: false,
    };
  }

  // Periodically adjust racing line to overtake or hug apex
  car.aiLaneTimer = (car.aiLaneTimer ?? 0) - dt;
  const maxLane = track.roadWidth * 0.34;
  if (car.aiLaneTimer <= 0) {
    car.aiLaneTimer = 1.4 + Math.random() * 2.0;
    const farSample = sampleTrack(track, car.trackS + 26);
    // Slight apex bias toward inside of upcoming turn
    const apexBias = Math.max(-maxLane, Math.min(maxLane, farSample.curvature * 190));
    car.aiTargetOffset = apexBias + (Math.random() - 0.5) * 3.0;
  }

  // Overtake avoidance when another car is directly ahead
  let avoidPush = 0;
  for (const other of allCars) {
    if (other.id === car.id) continue;
    let ds = other.trackS - car.trackS;
    if (ds < -track.totalLength * 0.5) ds += track.totalLength;
    if (ds > track.totalLength * 0.5) ds -= track.totalLength;
    if (ds > 2.5 && ds < 18) {
      const latDiff = other.lateralOffset - car.lateralOffset;
      if (Math.abs(latDiff) < 3.4) {
        avoidPush += latDiff >= 0 ? -4.2 : 4.2;
      }
    }
  }

  const targetOffset = Math.max(
    -maxLane,
    Math.min(maxLane, (car.aiTargetOffset ?? 0) + avoidPush),
  );

  // Rubber-banding subtly keeps races exciting without cheating
  const leader = allCars.reduce((best, c) => (c.totalProgress > best.totalProgress ? c : best), allCars[0]);
  const gapBehind = Math.max(0, leader.totalProgress - car.totalProgress);
  const rubberBand =
    difficulty === 'rookie'
      ? Math.min(0.06, gapBehind * 0.0004)
      : Math.min(0.09, gapBehind * 0.0006);

  const skill = Math.min(1.04, (car.aiSkill ?? 0.88) + rubberBand);

  const lookaheadDist = 14 + Math.max(0, car.speed) * 0.38;
  const targetSample = sampleTrack(track, car.trackS + lookaheadDist);
  const tx = targetSample.x + targetSample.nx * targetOffset;
  const tz = targetSample.z + targetSample.nz * targetOffset;

  const desiredHeading = Math.atan2(tx - car.x, tz - car.z);
  let diff = desiredHeading - car.heading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  // Check upcoming corner sharpness
  const ahead1 = sampleTrack(track, car.trackS + 20);
  const ahead2 = sampleTrack(track, car.trackS + 38);
  const cornerSeverity = Math.max(Math.abs(ahead1.curvature), Math.abs(ahead2.curvature));

  const targetSpeed =
    MAX_FORWARD_SPEED * skill * (cornerSeverity > 0.032 ? 0.68 : cornerSeverity > 0.02 ? 0.84 : 1.0);

  const left = diff > 0.055;
  const right = diff < -0.055;
  const drift = Math.abs(diff) > 0.42 && car.speed > 20;
  const throttle = car.speed < targetSpeed;
  const brake = car.speed > targetSpeed + 6 && cornerSeverity > 0.025;
  const nitro =
    car.nitro > 45 && cornerSeverity < 0.015 && Math.abs(diff) < 0.16 && !brake;

  return { throttle, brake, left, right, drift, nitro };
}

export interface PhysicsEvent {
  kind: 'collision' | 'lap' | 'finish' | 'boost';
  carId?: string;
  x?: number;
  z?: number;
  intensity?: number;
  lap?: number;
  lapMs?: number;
  position?: number;
  finishTimeMs?: number;
}

export function stepCarPhysics(
  track: TrackDefinition,
  car: CarPhysicsState,
  input: InputState,
  dt: number,
  raceElapsedMs: number,
  totalLaps: number,
  canDrive: boolean,
  events: PhysicsEvent[],
): void {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
  car.hitFlash = Math.max(0, car.hitFlash - safeDt * 3.5);
  car.boostTimer = Math.max(0, car.boostTimer - safeDt);

  const effectiveInput: InputState = canDrive
    ? input
    : { throttle: false, brake: true, left: false, right: false, drift: false, nitro: false };

  // Unit forward & right vectors
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  const rx = -fz;
  const rz = fx;

  let forwardVel = car.vx * fx + car.vz * fz;
  let lateralVel = car.vx * rx + car.vz * rz;

  // Nitro boost logic
  const wantsNitro = effectiveInput.nitro && car.nitro > 4 && canDrive && !car.finished;
  if (wantsNitro && (car.nitroActive || car.nitro > 14)) {
    car.nitroActive = true;
    car.nitro = Math.max(0, car.nitro - 29 * safeDt);
  } else {
    car.nitroActive = false;
    car.nitro = Math.min(100, car.nitro + 3.2 * safeDt);
  }

  const boostMult = car.nitroActive ? 1.32 : car.boostTimer > 0 ? 1.38 : 1.0;
  const maxSpeed = MAX_FORWARD_SPEED * (car.onOffroad ? 0.66 : 1.0) * boostMult;

  // Throttle & Brake
  let accel = 0;
  car.braking = false;
  if (effectiveInput.throttle) {
    // Punchy low-end acceleration curving into high-speed pull
    const ratio = Math.max(0, forwardVel) / maxSpeed;
    const torque = Math.max(0.28, 1 - ratio * ratio * 0.72);
    accel = 31 * torque * (car.nitroActive ? 1.55 : car.boostTimer > 0 ? 1.7 : 1.0);
  }
  if (effectiveInput.brake) {
    if (forwardVel > 2.5) {
      accel = -42;
      car.braking = true;
    } else {
      accel = -15;
    }
  }

  forwardVel += accel * safeDt;

  // Natural rolling resistance / drag
  if (!effectiveInput.throttle && !effectiveInput.brake) {
    forwardVel *= Math.exp(-0.95 * safeDt);
  }
  if (car.onOffroad) {
    forwardVel *= Math.exp(-1.55 * safeDt);
  }
  if (car.nitroActive && forwardVel < maxSpeed * 0.92) {
    forwardVel += 16 * safeDt;
  }

  // Clamp speed
  if (forwardVel > maxSpeed) {
    forwardVel += (maxSpeed - forwardVel) * Math.min(1, safeDt * 6);
  }
  if (forwardVel < -MAX_REVERSE_SPEED) forwardVel = -MAX_REVERSE_SPEED;

  // Steering & Drift
  const steerInput = (effectiveInput.left ? 1 : 0) - (effectiveInput.right ? 1 : 0);
  car.steerAngle += (steerInput * 0.48 - car.steerAngle) * Math.min(1, safeDt * 12);

  const absSpeed = Math.abs(forwardVel);
  const speedSteerFactor = Math.min(1, absSpeed / 9) * (1 - Math.min(0.4, absSpeed / 95));
  const isDrifting =
    effectiveInput.drift && absSpeed > 13 && Math.abs(steerInput) > 0.1 && !car.onOffroad;
  car.drifting = isDrifting;

  const turnRate = (isDrifting ? 2.85 : 2.15) * speedSteerFactor;
  const reverseSign = forwardVel >= -0.5 ? 1 : -1;
  car.heading += steerInput * turnRate * reverseSign * safeDt;

  // Re-align basis after heading change
  const nfx = Math.sin(car.heading);
  const nfz = Math.cos(car.heading);
  const nrx = -nfz;
  const nrz = nfx;

  // Lateral grip: snappy when gripping, controlled slide when drifting
  const lateralGrip = isDrifting ? 2.4 : car.onOffroad ? 5.2 : 9.6;
  lateralVel *= Math.exp(-lateralGrip * safeDt);

  // Charge nitro faster while drifting!
  if (isDrifting) {
    car.nitro = Math.min(100, car.nitro + 19 * safeDt);
  }

  // Visual slip angle
  const targetDriftAngle = isDrifting ? steerInput * 0.28 : steerInput * 0.045 * Math.min(1, absSpeed / 20);
  car.driftAngle += (targetDriftAngle - car.driftAngle) * Math.min(1, safeDt * 9);

  // Integrate world velocity & position
  car.vx = nfx * forwardVel + nrx * lateralVel;
  car.vz = nfz * forwardVel + nrz * lateralVel;
  car.x += car.vx * safeDt;
  car.z += car.vz * safeDt;
  car.speed = forwardVel;

  // Project onto track
  const prevS = car.trackS;
  const closest = findClosestTrackPoint(track, car.x, car.z, prevS);
  car.trackS = closest.s;
  car.lateralOffset = closest.lateralOffset;

  const halfRoad = track.roadWidth * 0.5;
  car.onOffroad = Math.abs(closest.lateralOffset) > halfRoad + 0.55;

  // Soft guardrail barrier collision
  const limit = track.barrierOffset - CAR_RADIUS;
  if (Math.abs(closest.lateralOffset) > limit) {
    const sign = Math.sign(closest.lateralOffset) || 1;
    const clampedX = closest.sample.x + closest.sample.nx * sign * limit;
    const clampedZ = closest.sample.z + closest.sample.nz * sign * limit;
    car.x = clampedX;
    car.z = clampedZ;
    car.lateralOffset = sign * limit;

    // Reflect outward normal velocity component and dampen slightly
    const vn = car.vx * closest.sample.nx + car.vz * closest.sample.nz;
    if (vn * sign > 0) {
      const impact = Math.abs(vn);
      car.vx -= closest.sample.nx * vn * 1.35;
      car.vz -= closest.sample.nz * vn * 1.35;
      car.vx *= 0.92;
      car.vz *= 0.92;
      car.speed = car.vx * nfx + car.vz * nfz;
      if (impact > 4) {
        car.hitFlash = Math.min(1, impact / 18);
        events.push({
          kind: 'collision',
          carId: car.id,
          x: car.x + closest.sample.nx * sign * 0.9,
          z: car.z + closest.sample.nz * sign * 0.9,
          intensity: Math.min(1, impact / 22),
        });
      }
    }
  }

  // Boost pad detection
  if (canDrive) {
    for (const pad of track.boostPads) {
      const dx = car.x - pad.x;
      const dz = car.z - pad.z;
      if (dx * dx + dz * dz < 10.5 && car.boostTimer < 0.35) {
        car.boostTimer = 0.85;
        car.nitro = Math.min(100, car.nitro + 12);
        events.push({ kind: 'boost', carId: car.id });
      }
    }
  }

  // Wrong-way detection
  const headingDot = nfx * closest.sample.tx + nfz * closest.sample.tz;
  car.wrongWay = canDrive && absSpeed > 4 && headingDot < -0.35;

  // Sector checkpoints & lap crossing
  const frac = closest.s / track.totalLength;
  const sector = Math.min(3, Math.floor(frac * 4));
  if (sector === car.checkpoint + 1) {
    car.checkpoint = sector;
  }

  // Crossed start/finish line forward (prevS near end, closest.s near 0)
  if (
    canDrive &&
    !car.finished &&
    prevS > track.totalLength * 0.82 &&
    closest.s < track.totalLength * 0.18 &&
    car.checkpoint >= 2
  ) {
    const lapMs = Math.max(0, Math.round(raceElapsedMs - car.lapStartTime));
    car.lastLapMs = lapMs;
    if (car.bestLapMs === null || lapMs < car.bestLapMs) {
      car.bestLapMs = lapMs;
    }
    car.lapStartTime = raceElapsedMs;
    car.checkpoint = 0;

    if (car.lap >= totalLaps) {
      car.finished = true;
      car.finishTime = Math.round(raceElapsedMs);
      events.push({
        kind: 'finish',
        carId: car.id,
        position: car.position,
        finishTimeMs: car.finishTime,
      });
    } else {
      car.lap += 1;
      events.push({
        kind: 'lap',
        carId: car.id,
        lap: car.lap,
        lapMs,
      });
    }
  }

  // Monotonic race progress for standings
  const beforeStart = car.lap === 1 && car.checkpoint === 0 && closest.s > track.totalLength * 0.82;
  const sProgress = beforeStart ? closest.s - track.totalLength : closest.s;
  car.totalProgress = car.finished
    ? totalLaps * track.totalLength + 5000 - (car.finishTime ?? 0) * 0.001
    : (car.lap - 1) * track.totalLength + sProgress;
}

export function resolveCarCollisions(cars: CarPhysicsState[], events: PhysicsEvent[]): void {
  const minDist = CAR_RADIUS * 2.02;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dSq = dx * dx + dz * dz;
      if (dSq >= minDistSq || dSq < 0.0001) continue;

      const dist = Math.sqrt(dSq);
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = (minDist - dist) * 0.5;

      a.x -= nx * overlap;
      a.z -= nz * overlap;
      b.x += nx * overlap;
      b.z += nz * overlap;

      const rvx = b.vx - a.vx;
      const rvz = b.vz - a.vz;
      const velAlongNormal = rvx * nx + rvz * nz;
      if (velAlongNormal < 0) {
        const restitution = 0.55;
        const impulse = -(1 + restitution) * velAlongNormal * 0.5;
        a.vx -= nx * impulse;
        a.vz -= nz * impulse;
        b.vx += nx * impulse;
        b.vz += nz * impulse;

        const intensity = Math.min(1, Math.abs(velAlongNormal) / 18);
        if (intensity > 0.12) {
          a.hitFlash = Math.max(a.hitFlash, intensity);
          b.hitFlash = Math.max(b.hitFlash, intensity);
          events.push({
            kind: 'collision',
            x: (a.x + b.x) * 0.5,
            z: (a.z + b.z) * 0.5,
            intensity,
          });
        }
      }
    }
  }
}

export function updateStandings(cars: CarPhysicsState[]): void {
  const sorted = [...cars].sort((a, b) => {
    if (a.finished && b.finished) {
      return (a.finishTime ?? 0) - (b.finishTime ?? 0);
    }
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
  for (let i = 0; i < sorted.length; i++) {
    sorted[i].position = i + 1;
  }
}

export function toCompactSnapshot(car: CarPhysicsState): CompactCarSnapshot {
  return {
    id: car.id,
    x: Number(car.x.toFixed(2)),
    z: Number(car.z.toFixed(2)),
    vx: Number(car.vx.toFixed(2)),
    vz: Number(car.vz.toFixed(2)),
    h: Number(car.heading.toFixed(3)),
    s: Number(car.speed.toFixed(2)),
    st: Number(car.steerAngle.toFixed(3)),
    da: Number(car.driftAngle.toFixed(3)),
    dr: car.drifting ? 1 : 0,
    ni: Math.round(car.nitro * 10) / 10,
    na: car.nitroActive ? 1 : 0,
    br: car.braking ? 1 : 0,
    of: car.onOffroad ? 1 : 0,
    ww: car.wrongWay ? 1 : 0,
    la: car.lap,
    tp: Number(car.totalProgress.toFixed(1)),
    po: car.position,
    fn: car.finished ? 1 : 0,
    ft: car.finishTime,
    bl: car.bestLapMs,
    ll: car.lastLapMs,
    bt: Number(car.boostTimer.toFixed(2)),
    hf: Number(car.hitFlash.toFixed(2)),
    ts: Number(car.trackS.toFixed(1)),
  };
}
