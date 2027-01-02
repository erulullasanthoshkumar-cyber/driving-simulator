import * as THREE from 'three';
import { NPC_VEHICLE_DATA } from './npcCatalog.ts';
import type { TrafficKind } from './types.ts';
import { createContactShadowTexture, createGlowSpriteTexture } from './textures.ts';

export interface TrafficArchetypeSpec {
  kind: TrafficKind;
  halfWidth: number;
  halfLength: number;
  height: number;
  colorPalette: number[];
}

// Re-export specs sourced directly from SI-unit npcCatalog.ts
export const TRAFFIC_SPECS: Record<TrafficKind, TrafficArchetypeSpec> = Object.fromEntries(
  Object.entries(NPC_VEHICLE_DATA).map(([k, v]) => [
    k,
    {
      kind: v.kind,
      halfWidth: v.halfWidth,
      halfLength: v.halfLength,
      height: v.height,
      colorPalette: v.colorPalette,
    },
  ]),
) as Record<TrafficKind, TrafficArchetypeSpec>;

export interface TrafficMesh {
  group: THREE.Group;
  kind: TrafficKind;
  bodyMat: THREE.MeshPhysicalMaterial;
  wheelMeshes: THREE.Object3D[];
  halfWidth: number;
  halfLength: number;
  headGlows: THREE.Sprite[];
  tailGlows: THREE.Sprite[];
  emergencyRed?: THREE.Mesh[];
  emergencyBlue?: THREE.Mesh[];
  amberBeacons?: THREE.Mesh[];
  rotatingDrum?: THREE.Object3D;
  trailerPivot?: THREE.Group;
  brakeMat: THREE.MeshStandardMaterial;
  setBraking: (on: boolean) => void;
  dispose: () => void;
}

class SharedTrafficAssets {
  ready = false;
  shadowTex!: THREE.CanvasTexture;
  glowTex!: THREE.CanvasTexture;
  glassMat!: THREE.MeshPhysicalMaterial;
  trimMat!: THREE.MeshStandardMaterial;
  grilleMat!: THREE.MeshStandardMaterial;
  chromeMat!: THREE.MeshStandardMaterial;
  tireMat!: THREE.MeshStandardMaterial;
  rimMat!: THREE.MeshStandardMaterial;
  rotorMat!: THREE.MeshStandardMaterial;
  headMat!: THREE.MeshStandardMaterial;
  amberMat!: THREE.MeshStandardMaterial;
  plateMat!: THREE.MeshStandardMaterial;
  taxiSignMat!: THREE.MeshStandardMaterial;
  whiteMat!: THREE.MeshStandardMaterial;
  metalTrailerMat!: THREE.MeshStandardMaterial;
  routeLedMat!: THREE.MeshStandardMaterial;
  riderMat!: THREE.MeshStandardMaterial;
  helmetMat!: THREE.MeshStandardMaterial;
  tireGeo!: THREE.LatheGeometry;
  rimBarrelGeo!: THREE.CylinderGeometry;
  spokeGeo!: THREE.BoxGeometry;
  rotorGeo!: THREE.CylinderGeometry;
  bikeWheelGeo!: THREE.TorusGeometry;
  shadowMat!: THREE.MeshBasicMaterial;
  headGlowMat!: THREE.SpriteMaterial;
  tailGlowMat!: THREE.SpriteMaterial;
  redStrobeMat!: THREE.MeshStandardMaterial;
  blueStrobeMat!: THREE.MeshStandardMaterial;

  ensure() {
    if (this.ready) return;
    this.ready = true;
    this.shadowTex = createContactShadowTexture();
    this.glowTex = createGlowSpriteTexture();

    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b1017,
      roughness: 0.05,
      metalness: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.65,
    });
    this.trimMat = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.68, metalness: 0.22 });
    this.grilleMat = new THREE.MeshStandardMaterial({ color: 0x0d1014, roughness: 0.78, metalness: 0.45 });
    this.chromeMat = new THREE.MeshStandardMaterial({ color: 0xbac1c9, roughness: 0.2, metalness: 0.92 });
    this.tireMat = new THREE.MeshStandardMaterial({ color: 0x121418, roughness: 0.92, metalness: 0.04 });
    this.rimMat = new THREE.MeshStandardMaterial({ color: 0x8f98a3, roughness: 0.26, metalness: 0.88 });
    this.rotorMat = new THREE.MeshStandardMaterial({ color: 0x626a73, roughness: 0.4, metalness: 0.82 });
    this.headMat = new THREE.MeshStandardMaterial({
      color: 0xf4eee0,
      emissive: 0xfff0d0,
      emissiveIntensity: 2.3,
      roughness: 0.14,
    });
    this.amberMat = new THREE.MeshStandardMaterial({
      color: 0xc28a2e,
      emissive: 0xd99126,
      emissiveIntensity: 1.45,
      roughness: 0.24,
    });
    this.plateMat = new THREE.MeshStandardMaterial({ color: 0xc7ccd1, roughness: 0.55, metalness: 0.15 });
    this.taxiSignMat = new THREE.MeshStandardMaterial({
      color: 0xdcc58c,
      emissive: 0xc9a34d,
      emissiveIntensity: 1.35,
      roughness: 0.3,
    });
    this.whiteMat = new THREE.MeshStandardMaterial({ color: 0xe2e6eb, roughness: 0.38, metalness: 0.18 });
    this.metalTrailerMat = new THREE.MeshStandardMaterial({ color: 0xb4bac2, roughness: 0.42, metalness: 0.38 });
    this.routeLedMat = new THREE.MeshStandardMaterial({
      color: 0x14181e,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.35,
      roughness: 0.3,
    });
    this.riderMat = new THREE.MeshStandardMaterial({ color: 0x262f3b, roughness: 0.72, metalness: 0.08 });
    this.helmetMat = new THREE.MeshStandardMaterial({ color: 0xdce2e8, roughness: 0.25, metalness: 0.2 });
    this.redStrobeMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xff2222,
      emissiveIntensity: 2.8,
      roughness: 0.2,
    });
    this.blueStrobeMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: 0x2563eb,
      emissiveIntensity: 2.8,
      roughness: 0.2,
    });

    const tirePts = [
      new THREE.Vector2(0.24, -0.14),
      new THREE.Vector2(0.35, -0.14),
      new THREE.Vector2(0.38, -0.115),
      new THREE.Vector2(0.385, 0),
      new THREE.Vector2(0.38, 0.115),
      new THREE.Vector2(0.35, 0.14),
      new THREE.Vector2(0.24, 0.14),
    ];
    this.tireGeo = new THREE.LatheGeometry(tirePts, 18);
    this.tireGeo.rotateZ(Math.PI / 2);
    this.rimBarrelGeo = new THREE.CylinderGeometry(0.255, 0.255, 0.24, 16, 1, true);
    this.rimBarrelGeo.rotateZ(Math.PI / 2);
    this.spokeGeo = new THREE.BoxGeometry(0.032, 0.21, 0.036);
    this.rotorGeo = new THREE.CylinderGeometry(0.175, 0.175, 0.03, 12);
    this.rotorGeo.rotateZ(Math.PI / 2);
    this.bikeWheelGeo = new THREE.TorusGeometry(0.3, 0.055, 8, 18);
    this.bikeWheelGeo.rotateY(Math.PI / 2);

    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    this.headGlowMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: 0xffecc9,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.tailGlowMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: 0xd92626,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  }
}

const SHARED = new SharedTrafficAssets();

function createSculptedWheel(isLeft: boolean, scale = 1): THREE.Group {
  const wg = new THREE.Group();
  const outSign = isLeft ? -1 : 1;
  const tire = new THREE.Mesh(SHARED.tireGeo, SHARED.tireMat);
  tire.castShadow = true;
  wg.add(tire);
  wg.add(new THREE.Mesh(SHARED.rimBarrelGeo, SHARED.rimMat));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(SHARED.spokeGeo, SHARED.rimMat);
    spoke.position.set(outSign * 0.088, Math.cos(a) * 0.12, Math.sin(a) * 0.12);
    spoke.rotation.x = -a;
    wg.add(spoke);
  }
  const rotor = new THREE.Mesh(SHARED.rotorGeo, SHARED.rotorMat);
  rotor.position.x = -outSign * 0.025;
  wg.add(rotor);
  wg.scale.set(scale, scale, scale);
  return wg;
}

function buildProfileGeometry(
  pts: Array<[number, number]>,
  width: number,
  bevelSize = 0.07,
  bevelThickness = 0.1,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.center();
  geo.rotateY(Math.PI / 2); // +X -> -Z (front)
  return geo;
}

function buildCurvedShapeGeometry(
  drawFn: (s: THREE.Shape) => void,
  width: number,
  bevelSize = 0.065,
  bevelThickness = 0.1,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  drawFn(shape);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.center();
  geo.rotateY(Math.PI / 2);
  return geo;
}

/**
 * Builds 25 sculpted NPC road vehicle archetypes oriented with FRONT at -Z, REAR at +Z.
 */
export function buildTrafficVehicle(kind: TrafficKind): TrafficMesh {
  SHARED.ensure();
  const spec = TRAFFIC_SPECS[kind];
  const group = new THREE.Group();
  const wheelMeshes: THREE.Object3D[] = [];
  const headGlows: THREE.Sprite[] = [];
  const tailGlows: THREE.Sprite[] = [];
  const emergencyRed: THREE.Mesh[] = [];
  const emergencyBlue: THREE.Mesh[] = [];
  const amberBeacons: THREE.Mesh[] = [];
  const localGeos: THREE.BufferGeometry[] = [];
  let rotatingDrum: THREE.Object3D | undefined;
  let trailerPivot: THREE.Group | undefined;

  const tGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    localGeos.push(g);
    return g;
  };

  const baseColor = spec.colorPalette[Math.floor(Math.random() * spec.colorPalette.length)];
  const isCommercial =
    kind === 'truck' ||
    kind === 'semi_truck' ||
    kind === 'tanker' ||
    kind === 'mixer' ||
    kind === 'bus' ||
    kind === 'school_bus' ||
    kind === 'coach' ||
    kind === 'tractor' ||
    kind === 'fire_engine';

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: baseColor,
    metalness: isCommercial ? 0.25 : 0.62,
    roughness: isCommercial ? 0.44 : 0.26,
    clearcoat: isCommercial ? 0.35 : 0.9,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.35,
  });

  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x991b22,
    emissive: 0xd11a24,
    emissiveIntensity: 1.6,
    roughness: 0.18,
  });

  // Soft ground contact shadow
  const shGeo = tGeo(new THREE.PlaneGeometry(spec.halfWidth * 2.65, spec.halfLength * 2.24));
  shGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(shGeo, SHARED.shadowMat);
  shadow.position.y = 0.03;
  group.add(shadow);

  const addWheel = (parent: THREE.Object3D, x: number, y: number, z: number, scale = 1) => {
    const w = createSculptedWheel(x < 0, scale);
    w.position.set(x, y, z);
    parent.add(w);
    wheelMeshes.push(w);
  };

  const addMirrors = (x: number, y: number, z: number) => {
    const mGeo = tGeo(new THREE.BoxGeometry(0.18, 0.1, 0.14));
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(mGeo, bodyMat);
      m.position.set(s * x, y, z);
      group.add(m);
    }
  };

  const addHeadlamps = (xSpread: number, y: number, z: number, width = 0.36) => {
    const hGeo = tGeo(new THREE.BoxGeometry(width, 0.13, 0.09));
    for (const s of [-1, 1]) {
      const lamp = new THREE.Mesh(hGeo, SHARED.headMat);
      lamp.position.set(s * xSpread, y, z - 0.01);
      group.add(lamp);
      const sp = new THREE.Sprite(SHARED.headGlowMat);
      sp.position.set(s * xSpread, y, z - 0.16);
      sp.scale.set(1.0, 0.85, 1);
      group.add(sp);
      headGlows.push(sp);
    }
  };

  const addTaillamps = (
    parent: THREE.Object3D,
    xSpread: number,
    y: number,
    z: number,
    bar = false,
    width = 0.36,
  ) => {
    if (bar) {
      const barMesh = new THREE.Mesh(tGeo(new THREE.BoxGeometry(xSpread * 2 + 0.22, 0.095, 0.07)), brakeMat);
      barMesh.position.set(0, y, z);
      parent.add(barMesh);
    } else {
      const lampGeo = tGeo(new THREE.BoxGeometry(width, 0.13, 0.08));
      for (const s of [-1, 1]) {
        const lamp = new THREE.Mesh(lampGeo, brakeMat);
        lamp.position.set(s * xSpread, y, z);
        parent.add(lamp);
      }
    }
    for (const s of [-1, 1]) {
      const sp = new THREE.Sprite(SHARED.tailGlowMat);
      sp.position.set(s * xSpread, y, z + 0.16);
      sp.scale.set(0.85, 0.72, 1);
      parent.add(sp);
      tailGlows.push(sp);
    }
  };

  const addEmergencyBar = (y: number, z: number, wide = 1.2) => {
    const base = new THREE.Mesh(tGeo(new THREE.BoxGeometry(wide, 0.06, 0.26)), SHARED.trimMat);
    base.position.set(0, y, z);
    group.add(base);
    const lRed = new THREE.Mesh(tGeo(new THREE.BoxGeometry(wide * 0.44, 0.12, 0.22)), SHARED.redStrobeMat);
    lRed.position.set(-wide * 0.26, y + 0.07, z);
    group.add(lRed);
    emergencyRed.push(lRed);
    const lBlue = new THREE.Mesh(
      tGeo(new THREE.BoxGeometry(wide * 0.44, 0.12, 0.22)),
      kind === 'police' ? SHARED.blueStrobeMat : SHARED.whiteMat,
    );
    lBlue.position.set(wide * 0.26, y + 0.07, z);
    group.add(lBlue);
    emergencyBlue.push(lBlue);
  };

  const addPlates = (frontZ: number, rearZ: number, y: number) => {
    const pGeo = tGeo(new THREE.BoxGeometry(0.46, 0.12, 0.03));
    const fp = new THREE.Mesh(pGeo, SHARED.plateMat);
    fp.position.set(0, y, frontZ);
    group.add(fp);
    const rp = new THREE.Mesh(pGeo, SHARED.plateMat);
    rp.position.set(0, y, rearZ);
    group.add(rp);
  };

  // === BUILD ARCHETYPE GEOMETRY ===
  if (kind === 'motorcycle' || kind === 'bicycle') {
    const isMoto = kind === 'motorcycle';
    const wScale = isMoto ? 1.05 : 1.0;
    const fz = isMoto ? -0.78 : -0.64;
    const rz = isMoto ? 0.78 : 0.64;
    for (const wz of [fz, rz]) {
      const wheel = new THREE.Mesh(SHARED.bikeWheelGeo, SHARED.tireMat);
      wheel.position.set(0, 0.34, wz);
      wheel.scale.setScalar(wScale);
      group.add(wheel);
      wheelMeshes.push(wheel);
    }
    // Frame / fairing
    const frame = new THREE.Mesh(
      tGeo(new THREE.BoxGeometry(isMoto ? 0.34 : 0.08, isMoto ? 0.44 : 0.36, isMoto ? 1.25 : 1.05)),
      bodyMat,
    );
    frame.position.set(0, isMoto ? 0.66 : 0.62, 0);
    frame.castShadow = true;
    group.add(frame);

    // Handlebar
    const bar = new THREE.Mesh(tGeo(new THREE.BoxGeometry(isMoto ? 0.72 : 0.56, 0.05, 0.05)), SHARED.chromeMat);
    bar.position.set(0, isMoto ? 1.02 : 0.94, isMoto ? -0.45 : -0.4);
    group.add(bar);

    // Rider silhouette + helmet
    const torso = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.36, 0.52, 0.28)), SHARED.riderMat);
    torso.position.set(0, isMoto ? 1.12 : 1.14, isMoto ? 0.1 : 0.08);
    torso.rotation.x = isMoto ? 0.34 : 0.2;
    group.add(torso);
    const head = new THREE.Mesh(
      tGeo(new THREE.SphereGeometry(0.145, 10, 8)),
      isMoto ? SHARED.helmetMat : SHARED.riderMat,
    );
    head.position.set(0, isMoto ? 1.48 : 1.5, isMoto ? 0.0 : 0.02);
    group.add(head);

    if (isMoto) {
      addHeadlamps(0, 0.84, -0.82, 0.18);
      addTaillamps(group, 0, 0.78, 0.95, false, 0.16);
    }
  } else if (kind === 'tractor') {
    const body = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.12, 0.78, 2.35)), bodyMat);
    body.position.set(0, 1.05, -0.35);
    body.castShadow = true;
    group.add(body);
    const cab = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.36, 1.15, 1.35)), bodyMat);
    cab.position.set(0, 1.98, 0.45);
    group.add(cab);
    const cabGlass = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.4, 0.72, 1.18)), SHARED.glassMat);
    cabGlass.position.set(0, 2.02, 0.45);
    group.add(cabGlass);
    const exhaust = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(0.055, 0.055, 1.15, 8)), SHARED.trimMat);
    exhaust.position.set(0.45, 1.88, -0.85);
    group.add(exhaust);
    const beacon = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.14, 10)), SHARED.amberMat);
    beacon.position.set(0, 2.64, 0.45);
    group.add(beacon);
    amberBeacons.push(beacon);
    addWheel(group, -0.88, 0.44, -1.25, 1.1);
    addWheel(group, 0.88, 0.44, -1.25, 1.1);
    addWheel(group, -1.04, 0.72, 0.72, 1.85);
    addWheel(group, 1.04, 0.72, 0.72, 1.85);
    addHeadlamps(0.45, 1.0, -1.56, 0.22);
    addTaillamps(group, 0.65, 1.28, 1.2, false, 0.2);
  } else if (kind === 'semi_truck') {
    // Tractor cab unit
    const cab = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.38, 2.32, 2.8)), bodyMat);
    cab.position.set(0, 1.72, -5.1);
    cab.castShadow = true;
    group.add(cab);
    const ws = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.26, 0.72, 0.12)), SHARED.glassMat);
    ws.position.set(0, 2.15, -6.48);
    ws.rotation.x = 0.2;
    group.add(ws);
    const grille = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.55, 0.82, 0.1)), SHARED.grilleMat);
    grille.position.set(0, 1.1, -6.52);
    group.add(grille);
    const bumper = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.54, 0.36, 0.24)), SHARED.chromeMat);
    bumper.position.set(0, 0.56, -6.5);
    group.add(bumper);
    const fairing = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.2, 0.65, 1.2)), bodyMat);
    fairing.position.set(0, 3.12, -4.35);
    group.add(fairing);
    // Tractor wheels
    addWheel(group, -1.24, 0.48, -5.75, 1.26);
    addWheel(group, 1.24, 0.48, -5.75, 1.26);
    addWheel(group, -1.24, 0.48, -3.55, 1.26);
    addWheel(group, 1.24, 0.48, -3.55, 1.26);
    addHeadlamps(0.92, 0.86, -6.54, 0.4);

    // Articulated trailer pivoted at fifth-wheel hitch (z = -3.4)
    trailerPivot = new THREE.Group();
    trailerPivot.position.set(0, 0, -3.4);
    group.add(trailerPivot);
    const trailerBody = new THREE.Mesh(
      tGeo(new THREE.BoxGeometry(2.48, 2.75, 10.6)),
      SHARED.metalTrailerMat,
    );
    trailerBody.position.set(0, 2.38, 5.2);
    trailerBody.castShadow = true;
    trailerPivot.add(trailerBody);
    addWheel(trailerPivot, -1.24, 0.48, 8.2, 1.26);
    addWheel(trailerPivot, 1.24, 0.48, 8.2, 1.26);
    addWheel(trailerPivot, -1.24, 0.48, 9.35, 1.26);
    addWheel(trailerPivot, 1.24, 0.48, 9.35, 1.26);
    addTaillamps(trailerPivot, 0.96, 0.88, 10.52, false, 0.34);
  } else if (kind === 'tanker') {
    const cab = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.34, 2.18, 2.45)), SHARED.whiteMat);
    cab.position.set(0, 1.62, -3.4);
    cab.castShadow = true;
    group.add(cab);
    const ws = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.2, 0.68, 0.12)), SHARED.glassMat);
    ws.position.set(0, 2.02, -4.62);
    group.add(ws);
    const tankGeo = tGeo(new THREE.CylinderGeometry(1.12, 1.12, 6.4, 18));
    tankGeo.rotateX(Math.PI / 2);
    const tank = new THREE.Mesh(tankGeo, SHARED.chromeMat);
    tank.position.set(0, 1.98, 1.2);
    tank.castShadow = true;
    group.add(tank);
    addWheel(group, -1.22, 0.48, -3.45, 1.26);
    addWheel(group, 1.22, 0.48, -3.45, 1.26);
    addWheel(group, -1.22, 0.48, 2.15, 1.26);
    addWheel(group, 1.22, 0.48, 2.15, 1.26);
    addWheel(group, -1.22, 0.48, 3.25, 1.26);
    addWheel(group, 1.22, 0.48, 3.25, 1.26);
    addHeadlamps(0.92, 0.86, -4.65, 0.38);
    addTaillamps(group, 0.94, 0.86, 4.45, false, 0.32);
  } else if (kind === 'mixer') {
    const cab = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.28, 2.15, 2.35)), bodyMat);
    cab.position.set(0, 1.56, -2.95);
    cab.castShadow = true;
    group.add(cab);
    const ws = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.14, 0.68, 0.12)), SHARED.glassMat);
    ws.position.set(0, 1.95, -4.12);
    group.add(ws);
    const frame = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.15, 0.36, 7.6)), SHARED.trimMat);
    frame.position.set(0, 0.82, 0.1);
    group.add(frame);
    const drumGroup = new THREE.Group();
    drumGroup.position.set(0, 2.18, 1.05);
    drumGroup.rotation.x = 0.24;
    const drumGeo = tGeo(new THREE.CylinderGeometry(0.92, 1.06, 4.4, 14));
    drumGeo.rotateX(Math.PI / 2);
    const drum = new THREE.Mesh(drumGeo, SHARED.whiteMat);
    drum.castShadow = true;
    drumGroup.add(drum);
    const stripeGeo = tGeo(new THREE.TorusGeometry(1.01, 0.08, 6, 16));
    const stripe = new THREE.Mesh(stripeGeo, bodyMat);
    drumGroup.add(stripe);
    group.add(drumGroup);
    rotatingDrum = drumGroup;
    const beacon = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 10)), SHARED.amberMat);
    beacon.position.set(0, 2.72, -2.9);
    group.add(beacon);
    amberBeacons.push(beacon);
    addWheel(group, -1.2, 0.48, -2.9, 1.24);
    addWheel(group, 1.2, 0.48, -2.9, 1.24);
    addWheel(group, -1.2, 0.48, 1.7, 1.24);
    addWheel(group, 1.2, 0.48, 1.7, 1.24);
    addWheel(group, -1.2, 0.48, 2.8, 1.24);
    addWheel(group, 1.2, 0.48, 2.8, 1.24);
    addHeadlamps(0.88, 0.84, -4.16, 0.34);
    addTaillamps(group, 0.9, 0.78, 3.92, false, 0.3);
  } else if (kind === 'bus' || kind === 'school_bus' || kind === 'coach') {
    const len = kind === 'coach' ? 12.1 : kind === 'school_bus' ? 9.6 : 10.6;
    const h = kind === 'coach' ? 2.85 : 2.52;
    const body = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.44, h, len)), bodyMat);
    body.position.set(0, h * 0.5 + 0.52, 0);
    body.castShadow = true;
    group.add(body);
    const sideGlass = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.5, h * 0.42, len * 0.86)), SHARED.glassMat);
    sideGlass.position.set(0, h * 0.64 + 0.52, 0.15);
    group.add(sideGlass);
    const frontGlass = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.28, h * 0.48, 0.12)), SHARED.glassMat);
    frontGlass.position.set(0, h * 0.62 + 0.52, -len * 0.5 - 0.02);
    group.add(frontGlass);
    if (kind !== 'school_bus') {
      const led = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.4, 0.22, 0.08)), SHARED.routeLedMat);
      led.position.set(0, h + 0.24, -len * 0.5 - 0.04);
      group.add(led);
    } else {
      const beacon = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.9, 0.14, 0.16)), SHARED.amberMat);
      beacon.position.set(0, h + 0.58, -len * 0.5 + 0.4);
      group.add(beacon);
      amberBeacons.push(beacon);
    }
    addWheel(group, -1.24, 0.48, -len * 0.3, 1.24);
    addWheel(group, 1.24, 0.48, -len * 0.3, 1.24);
    addWheel(group, -1.24, 0.48, len * 0.27, 1.24);
    addWheel(group, 1.24, 0.48, len * 0.27, 1.24);
    if (kind === 'coach') {
      addWheel(group, -1.24, 0.48, len * 0.38, 1.24);
      addWheel(group, 1.24, 0.48, len * 0.38, 1.24);
    }
    addHeadlamps(0.9, 0.84, -len * 0.5 - 0.05, 0.38);
    addTaillamps(group, 0.92, 0.88, len * 0.5 + 0.05, false, 0.34);
  } else if (kind === 'fire_engine') {
    const body = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.42, 2.38, 8.6)), bodyMat);
    body.position.set(0, 1.72, 0);
    body.castShadow = true;
    group.add(body);
    const stripe = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.48, 0.26, 8.4)), SHARED.whiteMat);
    stripe.position.set(0, 1.25, 0);
    group.add(stripe);
    const ws = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.26, 0.78, 0.12)), SHARED.glassMat);
    ws.position.set(0, 2.15, -4.32);
    group.add(ws);
    // Roof ladder rack
    const ladder = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.68, 0.18, 6.2)), SHARED.chromeMat);
    ladder.position.set(0, 3.04, 0.65);
    group.add(ladder);
    addEmergencyBar(2.96, -3.5, 1.55);
    addWheel(group, -1.24, 0.48, -2.75, 1.25);
    addWheel(group, 1.24, 0.48, -2.75, 1.25);
    addWheel(group, -1.24, 0.48, 2.1, 1.25);
    addWheel(group, 1.24, 0.48, 2.1, 1.25);
    addWheel(group, -1.24, 0.48, 3.18, 1.25);
    addWheel(group, 1.24, 0.48, 3.18, 1.25);
    addHeadlamps(0.92, 0.88, -4.34, 0.36);
    addTaillamps(group, 0.96, 0.92, 4.34, false, 0.36);
  } else if (kind === 'ambulance') {
    const cab = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.12, 1.66, 2.0)), bodyMat);
    cab.position.set(0, 1.24, -1.95);
    cab.castShadow = true;
    group.add(cab);
    const box = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.28, 2.08, 3.8)), SHARED.whiteMat);
    box.position.set(0, 1.56, 0.85);
    box.castShadow = true;
    group.add(box);
    const crossMat = SHARED.redStrobeMat;
    const redStripe = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.34, 0.24, 3.7)), crossMat);
    redStripe.position.set(0, 1.38, 0.85);
    group.add(redStripe);
    const ws = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.98, 0.66, 0.12)), SHARED.glassMat);
    ws.position.set(0, 1.62, -2.96);
    group.add(ws);
    addEmergencyBar(2.65, -0.7, 1.4);
    addWheel(group, -1.08, 0.42, -1.95, 1.08);
    addWheel(group, 1.08, 0.42, -1.95, 1.08);
    addWheel(group, -1.08, 0.42, 1.85, 1.08);
    addWheel(group, 1.08, 0.42, 1.85, 1.08);
    addHeadlamps(0.8, 0.78, -2.98, 0.32);
    addTaillamps(group, 0.88, 0.9, 2.78, false, 0.3);
  } else if (kind === 'van') {
    const body = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.04, 1.88, 5.25)), bodyMat);
    body.position.set(0, 1.34, 0);
    body.castShadow = true;
    group.add(body);
    const ws = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.9, 0.68, 0.12)), SHARED.glassMat);
    ws.position.set(0, 1.72, -2.62);
    ws.rotation.x = 0.18;
    group.add(ws);
    addMirrors(1.1, 1.32, -1.95);
    addWheel(group, -1.0, 0.39, -1.78, 1.04);
    addWheel(group, 1.0, 0.39, -1.78, 1.04);
    addWheel(group, -1.0, 0.39, 1.72, 1.04);
    addWheel(group, 1.0, 0.39, 1.72, 1.04);
    addHeadlamps(0.76, 0.78, -2.64, 0.32);
    addTaillamps(group, 0.82, 0.92, 2.65, false, 0.28);
    addPlates(-2.68, 2.68, 0.48);
  } else if (kind === 'pickup') {
    const cab = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.98, 1.44, 2.95)), bodyMat);
    cab.position.set(0, 1.18, -1.02);
    cab.castShadow = true;
    group.add(cab);
    const bed = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.98, 0.78, 2.38)), bodyMat);
    bed.position.set(0, 0.86, 1.62);
    bed.castShadow = true;
    group.add(bed);
    const glass = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.86, 0.56, 1.65)), SHARED.glassMat);
    glass.position.set(0, 1.54, -0.78);
    group.add(glass);
    addMirrors(1.1, 1.24, -1.25);
    addWheel(group, -1.04, 0.44, -1.78, 1.15);
    addWheel(group, 1.04, 0.44, -1.78, 1.15);
    addWheel(group, -1.04, 0.44, 1.72, 1.15);
    addWheel(group, 1.04, 0.44, 1.72, 1.15);
    addHeadlamps(0.76, 0.84, -2.52, 0.36);
    addTaillamps(group, 0.8, 0.9, 2.82, false, 0.3);
    addPlates(-2.55, 2.86, 0.56);
  } else if (kind === 'truck') {
    // Original box truck sculpted cab + cargo box
    const cab = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.26, 2.28, 2.4)), bodyMat);
    cab.position.set(0, 1.64, -2.9);
    cab.castShadow = true;
    group.add(cab);
    const ws = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.12, 0.72, 0.12)), SHARED.glassMat);
    ws.position.set(0, 2.02, -4.1);
    group.add(ws);
    const cargo = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.46, 2.66, 5.75)), SHARED.metalTrailerMat);
    cargo.position.set(0, 2.06, 1.25);
    cargo.castShadow = true;
    group.add(cargo);
    addWheel(group, -1.22, 0.48, -2.95, 1.25);
    addWheel(group, 1.22, 0.48, -2.95, 1.25);
    addWheel(group, -1.22, 0.48, 2.1, 1.25);
    addWheel(group, 1.22, 0.48, 2.1, 1.25);
    addWheel(group, -1.22, 0.48, 3.16, 1.25);
    addWheel(group, 1.22, 0.48, 3.16, 1.25);
    addHeadlamps(0.95, 0.84, -4.14, 0.4);
    addTaillamps(group, 0.98, 0.76, 4.16, false, 0.34);
    addPlates(-4.18, 4.2, 0.52);
  } else if (kind === 'suv' || kind === 'offroad_suv') {
    const isOff = kind === 'offroad_suv';
    const lift = isOff ? 0.12 : 0;
    const bodyGeo = tGeo(
      buildCurvedShapeGeometry(
        (s) => {
          s.moveTo(-2.45, 0.36);
          s.lineTo(2.42, 0.36);
          s.quadraticCurveTo(2.58, 0.48, 2.52, 0.78);
          s.quadraticCurveTo(2.45, 0.96, 2.1, 1.0);
          s.lineTo(1.25, 1.06);
          s.lineTo(0.68, 1.66);
          s.quadraticCurveTo(0.45, 1.78, -1.45, 1.76);
          s.quadraticCurveTo(-1.92, 1.72, -2.28, 1.15);
          s.lineTo(-2.5, 0.96);
          s.lineTo(-2.5, 0.52);
          s.closePath();
        },
        1.86,
        0.075,
        0.13,
      ),
    );
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.set(0, 1.05 + lift, 0);
    body.castShadow = true;
    group.add(body);
    const glass = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.9, 0.52, 2.7)), SHARED.glassMat);
    glass.position.set(0, 1.44 + lift, 0.16);
    group.add(glass);
    for (const rx of [-0.72, 0.72]) {
      const rail = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.06, 0.06, 2.35)), isOff ? SHARED.trimMat : SHARED.chromeMat);
      rail.position.set(rx, 1.83 + lift, 0.4);
      group.add(rail);
    }
    if (isOff) {
      const spare = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.24, 14)), SHARED.tireMat);
      spare.rotation.x = Math.PI / 2;
      spare.position.set(0, 1.12 + lift, 2.58);
      group.add(spare);
    }
    addMirrors(1.12, 1.12 + lift, -0.78);
    addWheel(group, -1.04, 0.44 + lift * 0.35, -1.56, isOff ? 1.24 : 1.14);
    addWheel(group, 1.04, 0.44 + lift * 0.35, -1.56, isOff ? 1.24 : 1.14);
    addWheel(group, -1.04, 0.44 + lift * 0.35, 1.56, isOff ? 1.24 : 1.14);
    addWheel(group, 1.04, 0.44 + lift * 0.35, 1.56, isOff ? 1.24 : 1.14);
    addHeadlamps(0.76, 0.84 + lift, -2.54);
    addTaillamps(group, 0.76, 0.98 + lift, 2.53, true);
    addPlates(-2.6, 2.58, 0.56 + lift);
  } else if (kind === 'sports' || kind === 'supercar' || kind === 'coupe') {
    const isSuper = kind === 'supercar';
    const bodyGeo = tGeo(
      buildCurvedShapeGeometry(
        (s) => {
          s.moveTo(-2.18, 0.24);
          s.lineTo(2.18, 0.22);
          s.quadraticCurveTo(2.38, 0.34, 2.26, isSuper ? 0.5 : 0.58);
          s.lineTo(1.22, isSuper ? 0.68 : 0.74);
          s.lineTo(0.45, isSuper ? 1.08 : 1.18);
          s.quadraticCurveTo(-0.2, isSuper ? 1.12 : 1.24, -0.82, 1.06);
          s.quadraticCurveTo(-1.55, 0.9, -2.18, 0.8);
          s.lineTo(-2.24, 0.4);
          s.closePath();
        },
        isSuper ? 1.92 : 1.78,
        0.07,
        0.12,
      ),
    );
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.set(0, 0.7, 0);
    body.castShadow = true;
    group.add(body);
    const glass = new THREE.Mesh(tGeo(new THREE.BoxGeometry(isSuper ? 1.7 : 1.62, 0.36, 1.85)), SHARED.glassMat);
    glass.position.set(0, isSuper ? 0.92 : 0.98, 0.08);
    group.add(glass);
    if (kind !== 'coupe') {
      const wing = new THREE.Mesh(tGeo(new THREE.BoxGeometry(isSuper ? 2.02 : 1.88, 0.05, 0.28)), SHARED.trimMat);
      wing.position.set(0, isSuper ? 1.08 : 1.04, 2.05);
      group.add(wing);
    }
    addMirrors(isSuper ? 1.1 : 1.04, 0.82, -0.52);
    addWheel(group, -0.99, 0.38, -1.36, 1.0);
    addWheel(group, 0.99, 0.38, -1.36, 1.0);
    addWheel(group, -0.99, 0.38, 1.36, 1.0);
    addWheel(group, 0.99, 0.38, 1.36, 1.0);
    addHeadlamps(0.7, 0.56, -2.28, 0.38);
    addTaillamps(group, 0.72, 0.66, 2.26, true);
    addPlates(-2.34, 2.31, 0.44);
  } else {
    // Hatchback, Sedan, Convertible, Station Wagon, Taxi, Police
    const lenScale = kind === 'hatchback' ? 0.86 : kind === 'wagon' ? 1.08 : 1.0;
    const isConv = kind === 'convertible';
    const bodyGeo = tGeo(
      buildCurvedShapeGeometry(
        (s) => {
          s.moveTo(-2.28 * lenScale, 0.3);
          s.lineTo(2.26 * lenScale, 0.28);
          s.quadraticCurveTo(2.42 * lenScale, 0.4, 2.36 * lenScale, 0.68);
          s.quadraticCurveTo(2.18 * lenScale, 0.82, 1.24, 0.86);
          if (isConv) {
            s.lineTo(0.88, 0.92);
            s.lineTo(-1.12, 0.9);
          } else {
            s.lineTo(0.62, 1.38);
            s.quadraticCurveTo(
              kind === 'wagon' ? -1.4 : -0.78,
              1.44,
              kind === 'wagon' || kind === 'hatchback' ? -1.9 * lenScale : -1.42,
              kind === 'wagon' || kind === 'hatchback' ? 1.36 : 0.94,
            );
          }
          s.lineTo(-2.32 * lenScale, 0.78);
          s.lineTo(-2.34 * lenScale, 0.42);
          s.closePath();
        },
        1.74,
        0.075,
        0.13,
      ),
    );
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.set(0, isConv ? 0.62 : 0.86, 0);
    body.castShadow = true;
    group.add(body);

    if (isConv) {
      const ws = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.62, 0.38, 0.08)), SHARED.glassMat);
      ws.position.set(0, 1.04, -0.78);
      ws.rotation.x = 0.55;
      group.add(ws);
      const rider = new THREE.Mesh(tGeo(new THREE.SphereGeometry(0.14, 10, 8)), SHARED.riderMat);
      rider.position.set(-0.35, 1.08, 0.05);
      group.add(rider);
    } else {
      const glass = new THREE.Mesh(
        tGeo(new THREE.BoxGeometry(1.76, 0.42, kind === 'wagon' ? 2.6 : 1.95)),
        SHARED.glassMat,
      );
      glass.position.set(0, 1.15, kind === 'wagon' ? 0.25 : 0.06);
      group.add(glass);
    }

    if (kind === 'taxi') {
      const sign = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.54, 0.16, 0.18)), SHARED.taxiSignMat);
      sign.position.set(0, 1.54, 0.02);
      group.add(sign);
    } else if (kind === 'police') {
      // Classic black & white doors + red/blue light bar
      const doors = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.94, 0.52, 1.75)), SHARED.whiteMat);
      doors.position.set(0, 0.62, 0.05);
      group.add(doors);
      const roof = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.68, 0.12, 1.5)), SHARED.whiteMat);
      roof.position.set(0, 1.44, 0.02);
      group.add(roof);
      addEmergencyBar(1.52, 0.06, 1.24);
    }

    addMirrors(1.04, 0.94, -0.68);
    addWheel(group, -0.96, 0.38, -1.42 * lenScale, 1.0);
    addWheel(group, 0.96, 0.38, -1.42 * lenScale, 1.0);
    addWheel(group, -0.96, 0.38, 1.42 * lenScale, 1.0);
    addWheel(group, 0.96, 0.38, 1.42 * lenScale, 1.0);
    addHeadlamps(0.7, 0.66, -2.35 * lenScale, 0.36);
    addTaillamps(group, 0.7, 0.72, 2.34 * lenScale, false, 0.38);
    addPlates(-2.42 * lenScale, 2.38 * lenScale, 0.46);
  }

  return {
    group,
    kind,
    bodyMat,
    wheelMeshes,
    halfWidth: spec.halfWidth,
    halfLength: spec.halfLength,
    headGlows,
    tailGlows,
    emergencyRed: emergencyRed.length ? emergencyRed : undefined,
    emergencyBlue: emergencyBlue.length ? emergencyBlue : undefined,
    amberBeacons: amberBeacons.length ? amberBeacons : undefined,
    rotatingDrum,
    trailerPivot,
    brakeMat,
    setBraking: (on: boolean) => {
      brakeMat.emissiveIntensity = on ? 4.2 : 1.5;
      for (const sp of tailGlows) {
        sp.scale.setScalar(on ? 1.15 : 0.85);
      }
    },
    dispose: () => {
      localGeos.forEach((g) => g.dispose());
      bodyMat.dispose();
      brakeMat.dispose();
    },
  };
}
