import * as THREE from 'three';
import { RAILWAY_POINTS, sampleGroundHeight } from './cityMap.ts';
import { createGlowSpriteTexture } from './textures.ts';
import type { TimeOfDay } from './types.ts';

interface RailSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  len: number;
  cumStart: number;
}

interface TrainConsist {
  name: string;
  speedMs: number;
  headDist: number;
  carSpacing: number;
  carLen: number;
  cars: THREE.Group[];
  headlightGlow: THREE.Sprite;
  direction: 1 | -1;
}

interface AircraftEntity {
  kind: 'airliner' | 'cargo' | 'jet' | 'prop' | 'heli';
  group: THREE.Group;
  rotors: THREE.Object3D[];
  navRed: THREE.Mesh;
  navGreen: THREE.Mesh;
  strobe: THREE.Mesh;
  searchlight?: THREE.Mesh;
  // Route state
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  cruiseAlt: number;
  phase: number;
  angularSpeed: number;
  runwayAxis?: 'x' | 'z';
  runwayY?: number;
}

interface BoatEntity {
  kind: 'cargo_ship' | 'ferry' | 'fishing' | 'speedboat';
  group: THREE.Group;
  waypoints: Array<[number, number]>;
  segIdx: number;
  segDist: number;
  speedMs: number;
  bobPhase: number;
}

interface SiteVehicleEntity {
  kind: 'excavator' | 'forklift' | 'harvester' | 'tug';
  group: THREE.Group;
  animPivot?: THREE.Object3D;
  baseX: number;
  baseZ: number;
  phase: number;
  halfW: number;
  halfL: number;
  massKg: number;
  vx: number;
  vz: number;
}

export interface SolidBoxObstacle {
  x: number;
  y: number;
  z: number;
  yaw: number;
  halfW: number;
  halfL: number;
  vx: number;
  vz: number;
  massKg: number;
  kind: 'train' | 'site';
}

export interface WorldTransportSystem {
  group: THREE.Group;
  update: (dt: number, elapsedSec: number, timeOfDay: TimeOfDay) => void;
  isTrainNear: (x: number, z: number, radius: number) => boolean;
  getSolidObstacles: () => SolidBoxObstacle[];
  dispose: () => void;
}

function buildRailLoop(): { segments: RailSegment[]; totalLength: number } {
  const segments: RailSegment[] = [];
  let cum = 0;
  for (let i = 0; i < RAILWAY_POINTS.length - 1; i++) {
    const a = RAILWAY_POINTS[i];
    const b = RAILWAY_POINTS[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1) continue;
    segments.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, len, cumStart: cum });
    cum += len;
  }
  return { segments, totalLength: cum };
}

function sampleRailAt(
  segments: RailSegment[],
  totalLength: number,
  rawDist: number,
): { x: number; y: number; z: number; yaw: number; pitch: number } {
  const d = ((rawDist % totalLength) + totalLength) % totalLength;
  let seg = segments[0];
  for (let i = 0; i < segments.length; i++) {
    if (d <= segments[i].cumStart + segments[i].len) {
      seg = segments[i];
      break;
    }
  }
  const t = Math.max(0, Math.min(1, (d - seg.cumStart) / seg.len));
  const x = seg.ax + (seg.bx - seg.ax) * t;
  const z = seg.az + (seg.bz - seg.az) * t;
  const dx = (seg.bx - seg.ax) / seg.len;
  const dz = (seg.bz - seg.az) / seg.len;
  const y = Math.max(2.9, sampleGroundHeight(x, z)) + 0.55;
  const yAhead = Math.max(2.9, sampleGroundHeight(x + dx * 6, z + dz * 6)) + 0.55;
  const yBehind = Math.max(2.9, sampleGroundHeight(x - dx * 6, z - dz * 6)) + 0.55;
  return {
    x,
    y,
    z,
    yaw: Math.atan2(dx, -dz),
    pitch: Math.max(-0.22, Math.min(0.22, Math.atan2(yAhead - yBehind, 12))),
  };
}

export function createWorldTransportSystem(): WorldTransportSystem {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const glowTex = createGlowSpriteTexture();

  const tGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const tMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  // Shared materials
  const glassMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x101826,
      emissive: 0x385880,
      emissiveIntensity: 0.35,
      roughness: 0.14,
      metalness: 0.5,
    }),
  );
  const windowWarmMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.0,
      roughness: 0.25,
    }),
  );
  const darkMetalMat = tMat(new THREE.MeshStandardMaterial({ color: 0x1f242c, roughness: 0.65, metalness: 0.55 }));
  const whiteMat = tMat(new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.34, metalness: 0.28 }));
  const steelMat = tMat(new THREE.MeshStandardMaterial({ color: 0x9aa2ad, roughness: 0.38, metalness: 0.72 }));
  const headMat = tMat(
    new THREE.MeshStandardMaterial({ color: 0xfff7ed, emissive: 0xfff0c4, emissiveIntensity: 2.8 }),
  );
  const redNavMat = tMat(
    new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xff2222, emissiveIntensity: 2.4 }),
  );
  const greenNavMat = tMat(
    new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 2.4 }),
  );
  const yellowMat = tMat(new THREE.MeshStandardMaterial({ color: 0xd9a124, roughness: 0.44, metalness: 0.24 }));
  const searchMat = tMat(
    new THREE.MeshBasicMaterial({
      color: 0xfff6d6,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const wakeMat = tMat(
    new THREE.MeshBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );

  // =========================================================================
  // 1. RAILWAY SYSTEM (3 full-consist trains on the exact RAILWAY_POINTS loop)
  // =========================================================================
  const { segments: railSegments, totalLength: railTotalLen } = buildRailLoop();
  const trains: TrainConsist[] = [];

  const mkTrainCar = (
    colorHex: number,
    length: number,
    isLoco: boolean,
    isFreight: boolean,
    isHighSpeed: boolean,
    wagonIdx = 0,
  ): THREE.Group => {
    const car = new THREE.Group();
    const paint = tMat(new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.36, metalness: 0.42 }));

    // Bogies / chassis
    const chassis = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.9, 0.55, length - 0.5)), darkMetalMat);
    chassis.position.y = 0.65;
    car.add(chassis);

    if (isFreight && !isLoco) {
      const wagonType = wagonIdx % 4;
      if (wagonType === 0) {
        // Double-stacked intermodal container
        const cColors = [0x9f332c, 0x25537a, 0x3b6e52, 0xc78d2e];
        const cm = tMat(new THREE.MeshStandardMaterial({ color: cColors[wagonIdx % cColors.length], roughness: 0.55 }));
        const c1 = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.6, 2.4, length - 1.4)), cm);
        c1.position.y = 2.15;
        c1.castShadow = true;
        car.add(c1);
      } else if (wagonType === 1) {
        // Cylindrical tank wagon
        const tg = tGeo(new THREE.CylinderGeometry(1.22, 1.22, length - 1.6, 16));
        tg.rotateX(Math.PI / 2);
        const tk = new THREE.Mesh(tg, steelMat);
        tk.position.y = 2.18;
        tk.castShadow = true;
        car.add(tk);
      } else if (wagonType === 2) {
        // Coal hopper
        const coal = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.7, 1.75, length - 1.4)), darkMetalMat);
        coal.position.y = 1.8;
        coal.castShadow = true;
        car.add(coal);
      } else {
        // Covered box freight car
        const box = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.8, 2.7, length - 1.2)), paint);
        box.position.y = 2.28;
        box.castShadow = true;
        car.add(box);
      }
    } else {
      // Locomotive / passenger / high-speed body
      const bodyH = isHighSpeed ? 2.65 : 2.95;
      const body = new THREE.Mesh(tGeo(new THREE.BoxGeometry(3.0, bodyH, length)), paint);
      body.position.y = 0.9 + bodyH * 0.5;
      body.castShadow = true;
      car.add(body);

      // Lit passenger window band
      if (!isLoco || isHighSpeed) {
        const win = new THREE.Mesh(
          tGeo(new THREE.BoxGeometry(3.06, 0.88, length * 0.84)),
          windowWarmMat,
        );
        win.position.y = 2.6;
        car.add(win);
      } else {
        const cabWin = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.75, 0.8, 1.1)), glassMat);
        cabWin.position.set(0, 3.05, -length * 0.42);
        car.add(cabWin);
      }

      if (isLoco) {
        if (isHighSpeed) {
          const noseGeo = tGeo(new THREE.ConeGeometry(1.6, 4.4, 8));
          noseGeo.rotateX(-Math.PI / 2);
          noseGeo.scale(0.95, 0.72, 1.0);
          const nose = new THREE.Mesh(noseGeo, paint);
          nose.position.set(0, 1.85, -length * 0.5 - 1.8);
          car.add(nose);
        }
        const lamp = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.1, 0.34, 0.2)), headMat);
        lamp.position.set(0, 1.8, -length * 0.5 - 0.12);
        car.add(lamp);
      }
    }
    group.add(car);
    return car;
  };

  const addTrain = (
    name: string,
    startDist: number,
    speedMs: number,
    direction: 1 | -1,
    carCount: number,
    locoColor: number,
    carColor: number,
    isFreight: boolean,
    isHighSpeed: boolean,
  ) => {
    const carLen = isFreight ? 16 : 18.5;
    const cars: THREE.Group[] = [];
    cars.push(mkTrainCar(locoColor, carLen, true, isFreight, isHighSpeed, 0));
    for (let i = 1; i < carCount; i++) {
      cars.push(mkTrainCar(carColor, carLen, false, isFreight, isHighSpeed, i));
    }
    const glowMat = tMat(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xffecc9,
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const headlightGlow = new THREE.Sprite(glowMat);
    headlightGlow.scale.set(8.5, 6.5, 1);
    headlightGlow.position.set(0, 1.9, -carLen * 0.55);
    cars[0].add(headlightGlow);
    trains.push({
      name,
      speedMs,
      headDist: startDist,
      carSpacing: carLen + 1.35,
      carLen,
      cars,
      headlightGlow,
      direction,
    });
  };

  addTrain('Passenger Express', 600, 26, 1, 5, 0x1d4e89, 0xcfd6de, false, false);
  addTrain('Freight Consist', railTotalLen * 0.38, 17, -1, 6, 0x3b3f46, 0x6b7280, true, false);
  addTrain('High-Speed Bullet', railTotalLen * 0.72, 42, 1, 4, 0xd8dee6, 0x991b22, false, true);

  // =========================================================================
  // 2. AIRCRAFT & HELICOPTER SYSTEM (4 airports + scenic skyline loops)
  // =========================================================================
  const aircraft: AircraftEntity[] = [];

  const mkPlane = (
    kind: 'airliner' | 'cargo' | 'jet' | 'prop',
    fuseColor: number,
    stripeColor: number,
    scale: number,
  ): AircraftEntity => {
    const g = new THREE.Group();
    const fMat = tMat(new THREE.MeshStandardMaterial({ color: fuseColor, roughness: 0.3, metalness: 0.45 }));
    const sMat = tMat(new THREE.MeshStandardMaterial({ color: stripeColor, roughness: 0.36, metalness: 0.3 }));
    const rotors: THREE.Object3D[] = [];

    const fuseGeo = tGeo(new THREE.CylinderGeometry(1.15, 1.15, 18, 14));
    fuseGeo.rotateX(Math.PI / 2);
    const fuse = new THREE.Mesh(fuseGeo, fMat);
    fuse.castShadow = true;
    g.add(fuse);

    const noseGeo = tGeo(new THREE.ConeGeometry(1.15, 3.8, 14));
    noseGeo.rotateX(-Math.PI / 2);
    const nose = new THREE.Mesh(noseGeo, fMat);
    nose.position.z = -10.9;
    g.add(nose);

    const tailConeGeo = tGeo(new THREE.ConeGeometry(1.15, 4.4, 14));
    tailConeGeo.rotateX(Math.PI / 2);
    const tailCone = new THREE.Mesh(tailConeGeo, fMat);
    tailCone.position.z = 11.2;
    g.add(tailCone);

    const wings = new THREE.Mesh(tGeo(new THREE.BoxGeometry(26, 0.34, 3.2)), whiteMat);
    wings.position.set(0, -0.25, -0.6);
    wings.castShadow = true;
    g.add(wings);

    const hTail = new THREE.Mesh(tGeo(new THREE.BoxGeometry(9.2, 0.25, 2.0)), whiteMat);
    hTail.position.set(0, 0.25, 10.6);
    g.add(hTail);

    const vTail = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.32, 4.2, 3.0)), sMat);
    vTail.position.set(0, 2.1, 10.2);
    g.add(vTail);

    if (kind === 'prop') {
      const prop = new THREE.Group();
      const b1 = new THREE.Mesh(tGeo(new THREE.BoxGeometry(3.4, 0.2, 0.08)), darkMetalMat);
      const b2 = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.2, 3.4, 0.08)), darkMetalMat);
      prop.add(b1, b2);
      prop.position.set(0, 0, -12.9);
      g.add(prop);
      rotors.push(prop);
    } else {
      for (const sx of [-5.2, 5.2]) {
        const engGeo = tGeo(new THREE.CylinderGeometry(0.62, 0.56, 2.6, 12));
        engGeo.rotateX(Math.PI / 2);
        const eng = new THREE.Mesh(engGeo, steelMat);
        eng.position.set(sx, -0.95, -1.6);
        g.add(eng);
      }
    }

    const navRed = new THREE.Mesh(tGeo(new THREE.SphereGeometry(0.28, 6, 6)), redNavMat);
    navRed.position.set(-13, -0.1, -0.6);
    g.add(navRed);
    const navGreen = new THREE.Mesh(tGeo(new THREE.SphereGeometry(0.28, 6, 6)), greenNavMat);
    navGreen.position.set(13, -0.1, -0.6);
    g.add(navGreen);
    const strobe = new THREE.Mesh(tGeo(new THREE.SphereGeometry(0.32, 6, 6)), headMat);
    strobe.position.set(0, 4.25, 10.2);
    g.add(strobe);

    g.scale.setScalar(scale);
    group.add(g);

    return {
      kind,
      group: g,
      rotors,
      navRed,
      navGreen,
      strobe,
      cx: 0,
      cz: 0,
      rx: 1200,
      rz: 1200,
      cruiseAlt: 180,
      phase: 0,
      angularSpeed: 0.05,
    };
  };

  const mkHeli = (bodyColor: number, isRescue: boolean): AircraftEntity => {
    const g = new THREE.Group();
    const bMat = tMat(new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.3, metalness: 0.48 }));
    const cabin = new THREE.Mesh(tGeo(new THREE.SphereGeometry(1.5, 12, 10)), bMat);
    cabin.scale.set(0.95, 0.86, 1.55);
    cabin.castShadow = true;
    g.add(cabin);
    const boom = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.45, 0.45, 5.2)), bMat);
    boom.position.set(0, 0.25, 3.8);
    g.add(boom);
    const skids = tGeo(new THREE.BoxGeometry(0.14, 0.14, 3.8));
    for (const sx of [-0.95, 0.95]) {
      const sk = new THREE.Mesh(skids, darkMetalMat);
      sk.position.set(sx, -1.25, -0.2);
      g.add(sk);
    }

    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 1.55, 0);
    mainRotor.add(new THREE.Mesh(tGeo(new THREE.BoxGeometry(9.6, 0.08, 0.34)), darkMetalMat));
    mainRotor.add(new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.34, 0.08, 9.6)), darkMetalMat));
    g.add(mainRotor);

    const tailRotor = new THREE.Group();
    tailRotor.position.set(0.36, 0.35, 6.2);
    tailRotor.add(new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.08, 2.0, 0.16)), darkMetalMat));
    g.add(tailRotor);

    const navRed = new THREE.Mesh(tGeo(new THREE.SphereGeometry(0.18, 6, 6)), redNavMat);
    navRed.position.set(-1.3, 0.1, 0);
    g.add(navRed);
    const navGreen = new THREE.Mesh(tGeo(new THREE.SphereGeometry(0.18, 6, 6)), greenNavMat);
    navGreen.position.set(1.3, 0.1, 0);
    g.add(navGreen);
    const strobe = new THREE.Mesh(tGeo(new THREE.SphereGeometry(0.22, 6, 6)), headMat);
    strobe.position.set(0, 1.85, 0);
    g.add(strobe);

    let searchlight: THREE.Mesh | undefined;
    if (isRescue) {
      const coneGeo = tGeo(new THREE.ConeGeometry(11, 56, 12, 1, true));
      searchlight = new THREE.Mesh(coneGeo, searchMat);
      searchlight.position.set(0, -28, -4);
      searchlight.rotation.x = 0.18;
      g.add(searchlight);
    }

    group.add(g);
    return {
      kind: 'heli',
      group: g,
      rotors: [mainRotor, tailRotor],
      navRed,
      navGreen,
      strobe,
      searchlight,
      cx: 1750,
      cz: 920,
      rx: 460,
      rz: 340,
      cruiseAlt: 105,
      phase: 0,
      angularSpeed: 0.12,
    };
  };

  // Commercial airliner circling LS International
  const lsJet = mkPlane('airliner', 0xe5e7eb, 0x1d4ed8, 1.25);
  Object.assign(lsJet, { cx: 1430, cz: 2050, rx: 1450, rz: 620, cruiseAlt: 175, phase: 0, angularSpeed: 0.048, runwayAxis: 'x', runwayY: 5.2 });
  aircraft.push(lsJet);

  // Cargo plane circling LV Intl / Bone County
  const lvCargo = mkPlane('cargo', 0x9ca3af, 0xb91c1c, 1.38);
  Object.assign(lvCargo, { cx: 1360, cz: -820, rx: 760, rz: 1450, cruiseAlt: 205, phase: 2.1, angularSpeed: 0.042, runwayAxis: 'z', runwayY: 5.4 });
  aircraft.push(lvCargo);

  // Private jet crossing San Fierro / Easter Bay
  const sfJet = mkPlane('jet', 0xf3f4f6, 0x0f766e, 0.72);
  Object.assign(sfJet, { cx: -1280, cz: 620, rx: 980, rz: 1200, cruiseAlt: 155, phase: 4.1, angularSpeed: 0.068 });
  aircraft.push(sfJet);

  // Propeller plane over Verdant Meadows & Desert
  const propPlane = mkPlane('prop', 0xd97706, 0x1f2937, 0.56);
  Object.assign(propPlane, { cx: -180, cz: -1950, rx: 900, rz: 620, cruiseAlt: 118, phase: 1.0, angularSpeed: 0.075 });
  aircraft.push(propPlane);

  // Two helicopters: LS Police/News & SF Bay Rescue
  const heliLS = mkHeli(0x1f2937, true);
  Object.assign(heliLS, { cx: 1740, cz: 920, rx: 460, rz: 360, cruiseAlt: 112, phase: 0.4, angularSpeed: 0.14 });
  aircraft.push(heliLS);

  const heliSF = mkHeli(0xdc2626, true);
  Object.assign(heliSF, { cx: -1350, cz: -450, rx: 480, rz: 380, cruiseAlt: 92, phase: 3.1, angularSpeed: 0.11 });
  aircraft.push(heliSF);

  // =========================================================================
  // 3. WATER VESSELS (verified deep ocean + SF Bay channel routes)
  // =========================================================================
  const boats: BoatEntity[] = [];

  const mkBoat = (kind: BoatEntity['kind'], waypoints: Array<[number, number]>, speedMs: number): BoatEntity => {
    const g = new THREE.Group();
    if (kind === 'cargo_ship') {
      const hull = new THREE.Mesh(tGeo(new THREE.BoxGeometry(14, 6.2, 62)), tMat(new THREE.MeshStandardMaterial({ color: 0x3b1f1f, roughness: 0.72 })));
      hull.position.y = 2.0;
      g.add(hull);
      const bridge = new THREE.Mesh(tGeo(new THREE.BoxGeometry(12, 12, 8.5)), whiteMat);
      bridge.position.set(0, 10.5, 22);
      g.add(bridge);
      const colors = [0x9f332c, 0x25537a, 0x3b6e52, 0xc78d2e];
      for (let row = 0; row < 5; row++) {
        for (let col = -1; col <= 1; col++) {
          const cm = tMat(new THREE.MeshStandardMaterial({ color: colors[(row + col + 4) % colors.length], roughness: 0.58 }));
          const box = new THREE.Mesh(tGeo(new THREE.BoxGeometry(3.4, 3.8, 7.6)), cm);
          box.position.set(col * 3.8, 6.8 + (row % 2) * 1.9, -20 + row * 8.6);
          g.add(box);
        }
      }
      const wake = new THREE.Mesh(tGeo(new THREE.PlaneGeometry(18, 48)), wakeMat);
      wake.rotation.x = -Math.PI / 2;
      wake.position.set(0, 0.08, 48);
      g.add(wake);
    } else if (kind === 'ferry') {
      const hull = new THREE.Mesh(tGeo(new THREE.BoxGeometry(9.5, 3.2, 32)), tMat(new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.5 })));
      hull.position.y = 1.1;
      g.add(hull);
      const deck = new THREE.Mesh(tGeo(new THREE.BoxGeometry(8.8, 4.4, 22)), whiteMat);
      deck.position.set(0, 4.6, 0);
      g.add(deck);
      const win = new THREE.Mesh(tGeo(new THREE.BoxGeometry(9.0, 1.2, 18)), windowWarmMat);
      win.position.set(0, 5.2, 0);
      g.add(win);
      const wake = new THREE.Mesh(tGeo(new THREE.PlaneGeometry(11, 28)), wakeMat);
      wake.rotation.x = -Math.PI / 2;
      wake.position.set(0, 0.08, 26);
      g.add(wake);
    } else if (kind === 'fishing') {
      const hull = new THREE.Mesh(tGeo(new THREE.BoxGeometry(4.2, 1.8, 12)), whiteMat);
      hull.position.y = 0.7;
      g.add(hull);
      const cabin = new THREE.Mesh(tGeo(new THREE.BoxGeometry(3.2, 2.2, 3.6)), tMat(new THREE.MeshStandardMaterial({ color: 0x2a6f97, roughness: 0.5 })));
      cabin.position.set(0, 2.4, -0.5);
      g.add(cabin);
      const wake = new THREE.Mesh(tGeo(new THREE.PlaneGeometry(4.8, 14)), wakeMat);
      wake.rotation.x = -Math.PI / 2;
      wake.position.set(0, 0.07, 11);
      g.add(wake);
    } else {
      // Speedboat
      const hull = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.4, 0.9, 7.6)), tMat(new THREE.MeshStandardMaterial({ color: 0xc81e1e, roughness: 0.25, metalness: 0.4 })));
      hull.position.y = 0.45;
      g.add(hull);
      const ws = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.0, 0.65, 1.6)), glassMat);
      ws.position.set(0, 1.15, -0.4);
      g.add(ws);
      const wake = new THREE.Mesh(tGeo(new THREE.PlaneGeometry(3.4, 16)), wakeMat);
      wake.rotation.x = -Math.PI / 2;
      wake.position.set(0, 0.07, 11);
      g.add(wake);
    }

    const navR = new THREE.Mesh(tGeo(new THREE.SphereGeometry(0.28, 6, 6)), redNavMat);
    navR.position.set(-1.5, 2.2, -1);
    g.add(navR);
    group.add(g);
    return { kind, group: g, waypoints, segIdx: 0, segDist: 0, speedMs, bobPhase: Math.random() * Math.PI * 2 };
  };

  // Outer Pacific deep ocean loop (strictly verified open water: x=±2820, z=±2650)
  boats.push(
    mkBoat('cargo_ship', [[2820, 2520], [2820, -2520], [-2820, -2520], [-2820, 2520]], 11.5),
    mkBoat('ferry', [[-1400, -900], [-1040, -900], [-1040, -320], [-1320, -560]], 8.5),
    mkBoat('fishing', [[600, 2600], [1800, 2600], [2820, 2480], [1400, 2720]], 6.8),
    mkBoat('speedboat', [[-1280, -760], [-1060, -680], [-1080, -380], [-1280, -480]], 18.0),
  );

  // =========================================================================
  // 4. SITE-BASED INDUSTRIAL, AIRPORT & AGRICULTURAL VEHICLES
  // =========================================================================
  const siteVehicles: SiteVehicleEntity[] = [];
  const mkSiteVehicle = (kind: SiteVehicleEntity['kind'], x: number, z: number): SiteVehicleEntity => {
    const g = new THREE.Group();
    const gy = sampleGroundHeight(x, z);
    let animPivot: THREE.Object3D | undefined;

    if (kind === 'excavator') {
      const tracks = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.8, 0.9, 4.2)), darkMetalMat);
      tracks.position.y = 0.45;
      g.add(tracks);
      const cabPivot = new THREE.Group();
      cabPivot.position.y = 0.9;
      const cab = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.5, 2.0, 3.2)), yellowMat);
      cab.position.set(0, 1.0, 0.3);
      cabPivot.add(cab);
      const boom = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.5, 0.65, 5.2)), yellowMat);
      boom.position.set(0, 2.2, -2.5);
      boom.rotation.x = -0.35;
      cabPivot.add(boom);
      g.add(cabPivot);
      animPivot = cabPivot;
    } else if (kind === 'forklift') {
      const body = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.3, 1.2, 2.2)), yellowMat);
      body.position.y = 0.78;
      g.add(body);
      const mast = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.1, 2.6, 0.25)), darkMetalMat);
      mast.position.set(0, 1.5, -1.2);
      g.add(mast);
    } else if (kind === 'harvester') {
      const body = new THREE.Mesh(tGeo(new THREE.BoxGeometry(3.4, 2.8, 6.2)), tMat(new THREE.MeshStandardMaterial({ color: 0xa62626, roughness: 0.48 })));
      body.position.y = 2.0;
      g.add(body);
      const header = new THREE.Mesh(tGeo(new THREE.BoxGeometry(6.8, 1.2, 1.4)), darkMetalMat);
      header.position.set(0, 1.0, -3.6);
      g.add(header);
      animPivot = header;
    } else {
      // Airport baggage tug
      const tug = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.8, 1.2, 3.2)), whiteMat);
      tug.position.y = 0.85;
      g.add(tug);
      const cart = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.7, 1.1, 2.8)), steelMat);
      cart.position.set(0, 0.8, 3.6);
      g.add(cart);
    }

    const halfW = kind === 'excavator' ? 1.5 : kind === 'forklift' ? 0.72 : kind === 'harvester' ? 2.1 : 1.0;
    const halfL = kind === 'excavator' ? 2.6 : kind === 'forklift' ? 1.25 : kind === 'harvester' ? 3.8 : 3.2;
    const massKg = kind === 'excavator' ? 22000 : kind === 'forklift' ? 4200 : kind === 'harvester' ? 15500 : 3400;
    g.position.set(x, gy, z);
    group.add(g);
    return {
      kind,
      group: g,
      animPivot,
      baseX: x,
      baseZ: z,
      phase: Math.random() * Math.PI * 2,
      halfW,
      halfL,
      massKg,
      vx: 0,
      vz: 0,
    };
  };

  siteVehicles.push(
    mkSiteVehicle('excavator', 2080, 1790), // LS Ocean Docks industrial yard
    mkSiteVehicle('forklift', 2020, 1825),  // LS container apron
    mkSiteVehicle('harvester', 220, 420),   // Red County farmland
    mkSiteVehicle('tug', 1460, 2065),       // LS Intl airport apron
  );

  // =========================================================================
  // UPDATE LOOP
  // =========================================================================
  const update = (dt: number, elapsedSec: number, timeOfDay: TimeOfDay) => {
    const isNightish = timeOfDay === 'night' || timeOfDay === 'sunset' || timeOfDay === 'rain';
    windowWarmMat.emissiveIntensity = isNightish ? 1.55 : 0.15;

    // 1. Update trains along exact RAILWAY_POINTS loop
    for (const tr of trains) {
      tr.headDist = (tr.headDist + tr.speedMs * tr.direction * dt + railTotalLen) % railTotalLen;
      tr.headlightGlow.visible = isNightish;
      for (let i = 0; i < tr.cars.length; i++) {
        const carDist = tr.headDist - tr.direction * i * tr.carSpacing;
        const p = sampleRailAt(railSegments, railTotalLen, carDist);
        const car = tr.cars[i];
        car.position.set(p.x, p.y, p.z);
        car.rotation.order = 'YXZ';
        const yaw = tr.direction === 1 ? p.yaw : p.yaw + Math.PI;
        car.rotation.set(tr.direction === 1 ? p.pitch : -p.pitch, -yaw, 0);
      }
    }

    // 2. Update aircraft & helicopters
    const strobeOn = Math.sin(elapsedSec * 9.5) > 0.72;
    for (const ac of aircraft) {
      ac.phase += ac.angularSpeed * dt;
      const x = ac.cx + Math.cos(ac.phase) * ac.rx;
      const z = ac.cz + Math.sin(ac.phase) * ac.rz;
      const dx = -Math.sin(ac.phase) * ac.rx;
      const dz = Math.cos(ac.phase) * ac.rz;
      const yaw = Math.atan2(dx, -dz);

      // Smooth gentle takeoff/approach dip near airport runway phase for airliner/cargo
      let alt = ac.cruiseAlt;
      let pitch = 0;
      if (ac.kind === 'airliner' || ac.kind === 'cargo') {
        const dip = Math.pow(Math.max(0, Math.cos(ac.phase - Math.PI * 0.5)), 6);
        alt = ac.cruiseAlt - dip * (ac.cruiseAlt - 48);
        pitch = Math.sin(ac.phase - Math.PI * 0.5) * dip * 0.14;
      } else {
        alt += Math.sin(elapsedSec * 0.5 + ac.phase) * 4;
      }

      ac.group.position.set(x, alt, z);
      ac.group.rotation.order = 'YXZ';
      ac.group.rotation.set(pitch, -yaw, ac.kind === 'heli' ? -0.14 : -0.18);
      ac.strobe.visible = strobeOn;
      if (ac.searchlight) ac.searchlight.visible = isNightish;

      if (ac.kind === 'prop') {
        for (const r of ac.rotors) r.rotation.z += dt * 42;
      } else if (ac.kind === 'heli') {
        if (ac.rotors[0]) ac.rotors[0].rotation.y += dt * 28;
        if (ac.rotors[1]) ac.rotors[1].rotation.x += dt * 36;
      }
    }

    // 3. Update water vessels
    for (const b of boats) {
      const a = b.waypoints[b.segIdx];
      const c = b.waypoints[(b.segIdx + 1) % b.waypoints.length];
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const segLen = Math.max(1, Math.hypot(dx, dz));
      b.segDist += b.speedMs * dt;
      if (b.segDist >= segLen) {
        b.segDist -= segLen;
        b.segIdx = (b.segIdx + 1) % b.waypoints.length;
      }
      const na = b.waypoints[b.segIdx];
      const nc = b.waypoints[(b.segIdx + 1) % b.waypoints.length];
      const ndx = nc[0] - na[0];
      const ndz = nc[1] - na[1];
      const nLen = Math.max(1, Math.hypot(ndx, ndz));
      const t = b.segDist / nLen;
      const x = na[0] + ndx * t;
      const z = na[1] + ndz * t;
      const yaw = Math.atan2(ndx, -ndz);
      b.bobPhase += dt * 1.4;
      b.group.position.set(x, -0.5 + Math.sin(b.bobPhase) * 0.16, z);
      b.group.rotation.order = 'YXZ';
      b.group.rotation.set(Math.sin(b.bobPhase * 0.8) * 0.015, -yaw, Math.cos(b.bobPhase * 0.6) * 0.02);
    }

    // 4. Animate site vehicles (excavator swing, forklift shuttle, harvester pass, airport tug)
    for (const sv of siteVehicles) {
      sv.phase += dt;
      if (sv.kind === 'excavator' && sv.animPivot) {
        sv.animPivot.rotation.y = Math.sin(sv.phase * 0.45) * 1.1;
        sv.vx = 0;
        sv.vz = 0;
      } else if (sv.kind === 'forklift') {
        const prevZ = sv.group.position.z;
        sv.group.position.z = sv.baseZ + Math.sin(sv.phase * 0.55) * 14;
        sv.group.rotation.y = Math.cos(sv.phase * 0.55) >= 0 ? Math.PI : 0;
        sv.vx = 0;
        sv.vz = dt > 0.0001 ? (sv.group.position.z - prevZ) / dt : 0;
      } else if (sv.kind === 'harvester') {
        const prevX = sv.group.position.x;
        sv.group.position.x = sv.baseX + Math.sin(sv.phase * 0.14) * 32;
        sv.group.rotation.y = Math.cos(sv.phase * 0.14) >= 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
        sv.vx = dt > 0.0001 ? (sv.group.position.x - prevX) / dt : 0;
        sv.vz = 0;
      } else if (sv.kind === 'tug') {
        const prevX = sv.group.position.x;
        sv.group.position.x = sv.baseX + Math.sin(sv.phase * 0.25) * 58;
        sv.group.rotation.y = Math.cos(sv.phase * 0.25) >= 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
        sv.vx = dt > 0.0001 ? (sv.group.position.x - prevX) / dt : 0;
        sv.vz = 0;
      }
    }
  };

  const isTrainNear = (x: number, z: number, radius: number): boolean => {
    const rSq = radius * radius;
    for (const tr of trains) {
      for (let i = 0; i < tr.cars.length; i++) {
        const p = tr.cars[i].position;
        const dx = p.x - x;
        const dz = p.z - z;
        if (dx * dx + dz * dz <= rSq) return true;
      }
    }
    return false;
  };

  const getSolidObstacles = (): SolidBoxObstacle[] => {
    const list: SolidBoxObstacle[] = [];
    for (const tr of trains) {
      for (let i = 0; i < tr.cars.length; i++) {
        const car = tr.cars[i];
        const yaw = -car.rotation.y;
        const spd = tr.speedMs;
        list.push({
          x: car.position.x,
          y: car.position.y,
          z: car.position.z,
          yaw,
          halfW: 1.55,
          halfL: tr.carLen * 0.5,
          vx: Math.sin(yaw) * spd,
          vz: -Math.cos(yaw) * spd,
          massKg: 85000,
          kind: 'train',
        });
      }
    }
    for (const sv of siteVehicles) {
      list.push({
        x: sv.group.position.x,
        y: sv.group.position.y,
        z: sv.group.position.z,
        yaw: -sv.group.rotation.y,
        halfW: sv.halfW,
        halfL: sv.halfL,
        vx: sv.vx,
        vz: sv.vz,
        massKg: sv.massKg,
        kind: 'site',
      });
    }
    return list;
  };

  return {
    group,
    update,
    isTrainNear,
    getSolidObstacles,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      glowTex.dispose();
    },
  };
}
