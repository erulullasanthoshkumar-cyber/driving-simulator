import * as THREE from 'three';
import { CAR_LIVERIES, type CarLivery } from '../shared/types.ts';
import {
  createBrakeRotorTexture,
  createCarPaintRoughnessMap,
  createCarbonFiberTextures,
  createClearcoatNormalMap,
  createClearcoatRoughnessMap,
  createNameTagTexture,
} from './textures.ts';

export interface CarRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  paintMat: THREE.MeshPhysicalMaterial;
  brakeMat: THREE.MeshStandardMaterial;
  flameLeft: THREE.Mesh;
  flameRight: THREE.Mesh;
  wheelPivots: {
    fl: THREE.Group;
    fr: THREE.Group;
  };
  wheelSpins: THREE.Object3D[];
  nameSprite?: THREE.Sprite;
  setClearcoat: (intensity: number) => void;
  dispose: () => void;
}

const SHARED = {
  ready: false,
  paintRoughnessMap: null as THREE.CanvasTexture | null,
  clearcoatNormalMap: null as THREE.CanvasTexture | null,
  clearcoatRoughnessMap: null as THREE.CanvasTexture | null,
  carbonMap: null as THREE.CanvasTexture | null,
  carbonRough: null as THREE.CanvasTexture | null,
  rotorTex: null as THREE.CanvasTexture | null,
  tireGeo: null as THREE.LatheGeometry | null,
  rimBarrelGeo: null as THREE.LatheGeometry | null,
  rotorGeo: null as THREE.CylinderGeometry | null,
  centerNutGeo: null as THREE.LatheGeometry | null,
  spokeGeo: null as THREE.BoxGeometry | null,
  caliperGeo: null as THREE.BoxGeometry | null,
  exhaustGeo: null as THREE.LatheGeometry | null,
  tireMat: null as THREE.MeshStandardMaterial | null,
  rimMat: null as THREE.MeshStandardMaterial | null,
  rotorMat: null as THREE.MeshStandardMaterial | null,
  nutMat: null as THREE.MeshStandardMaterial | null,
  carbonMat: null as THREE.MeshPhysicalMaterial | null,
  titaniumMat: null as THREE.MeshStandardMaterial | null,
  grilleMat: null as THREE.MeshStandardMaterial | null,
};

const CLEARCOAT_NORMAL_SCALE = new THREE.Vector2(0.08, 0.08);
const CARBON_CLEARCOAT_SCALE = new THREE.Vector2(0.045, 0.045);

export function setSharedCarbonClearcoat(intensity: number): void {
  if (!SHARED.carbonMat) return;
  const t = Math.max(0, Math.min(1, intensity));
  SHARED.carbonMat.clearcoat = t * 0.92;
  SHARED.carbonMat.clearcoatRoughness = THREE.MathUtils.lerp(0.62, 0.11, t);
  SHARED.carbonMat.envMapIntensity = THREE.MathUtils.lerp(0.85, 1.55, t);
}

function ensureSharedHardSurfaceAssets() {
  if (SHARED.ready) return;
  SHARED.ready = true;

  SHARED.paintRoughnessMap = createCarPaintRoughnessMap();
  SHARED.clearcoatNormalMap = createClearcoatNormalMap();
  SHARED.clearcoatRoughnessMap = createClearcoatRoughnessMap();
  const cf = createCarbonFiberTextures(4);
  SHARED.carbonMap = cf.map;
  SHARED.carbonRough = cf.roughnessMap;
  SHARED.rotorTex = createBrakeRotorTexture();

  // Lathe-turned wide semi-slick racing tire with beveled sidewalls
  const tirePts = [
    new THREE.Vector2(0.27, -0.175),
    new THREE.Vector2(0.39, -0.175),
    new THREE.Vector2(0.422, -0.145),
    new THREE.Vector2(0.428, -0.06),
    new THREE.Vector2(0.428, 0.06),
    new THREE.Vector2(0.422, 0.145),
    new THREE.Vector2(0.39, 0.175),
    new THREE.Vector2(0.27, 0.175),
  ];
  SHARED.tireGeo = new THREE.LatheGeometry(tirePts, 28);
  SHARED.tireGeo.rotateZ(Math.PI / 2);

  // Lathe-turned stepped forged alloy deep-dish rim barrel
  const barrelPts = [
    new THREE.Vector2(0.235, -0.15),
    new THREE.Vector2(0.278, -0.15),
    new THREE.Vector2(0.278, -0.115),
    new THREE.Vector2(0.245, -0.095),
    new THREE.Vector2(0.245, 0.095),
    new THREE.Vector2(0.278, 0.115),
    new THREE.Vector2(0.278, 0.152),
    new THREE.Vector2(0.232, 0.152),
  ];
  SHARED.rimBarrelGeo = new THREE.LatheGeometry(barrelPts, 24);
  SHARED.rimBarrelGeo.rotateZ(Math.PI / 2);

  // Cross-drilled brake disc rotor inside wheel barrel
  SHARED.rotorGeo = new THREE.CylinderGeometry(0.195, 0.195, 0.036, 22);
  SHARED.rotorGeo.rotateZ(Math.PI / 2);

  // Stepped CNC center-lock racing wheel nut
  const nutPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.088, 0.0),
    new THREE.Vector2(0.088, 0.035),
    new THREE.Vector2(0.066, 0.055),
    new THREE.Vector2(0.058, 0.082),
    new THREE.Vector2(0.032, 0.082),
    new THREE.Vector2(0.032, 0.06),
    new THREE.Vector2(0.0, 0.06),
  ];
  SHARED.centerNutGeo = new THREE.LatheGeometry(nutPts, 6); // crisp hex nut facets!
  SHARED.centerNutGeo.rotateZ(Math.PI / 2);

  // Forged Y-spoke bar
  SHARED.spokeGeo = new THREE.BoxGeometry(0.038, 0.24, 0.03);
  // Multi-piston fixed brake caliper block
  SHARED.caliperGeo = new THREE.BoxGeometry(0.075, 0.17, 0.095);

  // Lathe-turned thin-walled flared titanium exhaust tip
  const exPts = [
    new THREE.Vector2(0.062, 0.0),
    new THREE.Vector2(0.072, 0.0),
    new THREE.Vector2(0.082, 0.26),
    new THREE.Vector2(0.074, 0.29),
    new THREE.Vector2(0.064, 0.29),
    new THREE.Vector2(0.058, 0.22),
  ];
  SHARED.exhaustGeo = new THREE.LatheGeometry(exPts, 16);
  SHARED.exhaustGeo.rotateX(Math.PI / 2);

  SHARED.tireMat = new THREE.MeshStandardMaterial({
    color: 0x16181c,
    roughness: 0.94,
    metalness: 0.04,
  });
  SHARED.rimMat = new THREE.MeshStandardMaterial({
    color: 0xd4dae3,
    roughness: 0.2,
    metalness: 0.94,
  });
  SHARED.rotorMat = new THREE.MeshStandardMaterial({
    map: SHARED.rotorTex,
    roughness: 0.34,
    metalness: 0.88,
  });
  SHARED.nutMat = new THREE.MeshStandardMaterial({
    color: 0xc8282b,
    roughness: 0.28,
    metalness: 0.82,
  });
  SHARED.carbonMat = new THREE.MeshPhysicalMaterial({
    map: SHARED.carbonMap,
    roughness: 1.0,
    roughnessMap: SHARED.carbonRough,
    metalness: 0.24,
    ior: 1.55,
    clearcoat: 0.92,
    clearcoatRoughness: 0.11,
    clearcoatNormalMap: SHARED.clearcoatNormalMap,
    clearcoatNormalScale: CARBON_CLEARCOAT_SCALE,
    envMapIntensity: 1.55,
  });
  SHARED.titaniumMat = new THREE.MeshStandardMaterial({
    color: 0xaab6c9,
    metalness: 0.96,
    roughness: 0.18,
  });
  SHARED.grilleMat = new THREE.MeshStandardMaterial({
    color: 0x111317,
    roughness: 0.78,
    metalness: 0.35,
  });
}

function buildHardSurfaceWheel(isLeftSide: boolean, caliperMat: THREE.Material): {
  knuckleGroup: THREE.Group;
  spinGroup: THREE.Group;
} {
  ensureSharedHardSurfaceAssets();
  const knuckleGroup = new THREE.Group();
  const spinGroup = new THREE.Group();
  knuckleGroup.add(spinGroup);

  const sideSign = isLeftSide ? 1 : -1;

  // Semi-slick beveled tire + stepped forged rim barrel
  const tire = new THREE.Mesh(SHARED.tireGeo!, SHARED.tireMat!);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spinGroup.add(tire);

  const barrel = new THREE.Mesh(SHARED.rimBarrelGeo!, SHARED.rimMat!);
  spinGroup.add(barrel);

  // Split 5-spoke forged Y-spokes (10 sculpted angled spoke blades)
  for (let i = 0; i < 5; i++) {
    const baseAngle = (i / 5) * Math.PI * 2;
    for (const splay of [-0.14, 0.14]) {
      const spoke = new THREE.Mesh(SHARED.spokeGeo!, SHARED.rimMat!);
      const a = baseAngle + splay;
      spoke.position.set(
        sideSign * 0.1,
        Math.cos(a) * 0.132,
        Math.sin(a) * 0.132,
      );
      spoke.rotation.x = -a;
      spoke.rotation.z = sideSign * 0.12;
      spinGroup.add(spoke);
    }
  }

  // Cross-drilled brake disc rotor (rotates with wheel)
  const rotor = new THREE.Mesh(SHARED.rotorGeo!, SHARED.rotorMat!);
  rotor.position.x = -sideSign * 0.015;
  spinGroup.add(rotor);

  // Hex center-lock anodized wheel nut facing outward
  const nut = new THREE.Mesh(SHARED.centerNutGeo!, SHARED.nutMat!);
  nut.position.x = sideSign * 0.092;
  if (!isLeftSide) nut.rotation.y = Math.PI;
  spinGroup.add(nut);

  // Fixed multi-piston brake caliper bolted to the knuckle (does NOT spin!)
  const caliper = new THREE.Mesh(SHARED.caliperGeo!, caliperMat);
  caliper.position.set(sideSign * 0.025, 0.055, -0.145);
  caliper.rotation.x = 0.32;
  knuckleGroup.add(caliper);

  return { knuckleGroup, spinGroup };
}

export function getLivery(liveryId: string): CarLivery {
  return CAR_LIVERIES.find((l) => l.id === liveryId) ?? CAR_LIVERIES[0];
}

export function buildCarRig(options: {
  liveryId: string;
  contactShadowTex: THREE.CanvasTexture;
  label?: string;
  isPlayer?: boolean;
}): CarRig {
  ensureSharedHardSurfaceAssets();
  const livery = getLivery(options.liveryId);
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTex: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  // Multi-layer automotive clearcoat metallic paint with linear flake roughness & orange-peel normal map
  const paintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(livery.body),
      metalness: 0.68,
      roughness: 1.0,
      roughnessMap: SHARED.paintRoughnessMap,
      ior: 1.54,
      clearcoat: 1.0,
      clearcoatRoughness: 0.52,
      clearcoatRoughnessMap: SHARED.clearcoatRoughnessMap,
      clearcoatNormalMap: SHARED.clearcoatNormalMap,
      clearcoatNormalScale: CLEARCOAT_NORMAL_SCALE,
      reflectivity: 1.0,
      sheen: 0.12,
      sheenRoughness: 0.38,
      envMapIntensity: 1.78,
    }),
  );
  const stripeMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(livery.stripe),
      roughness: 0.22,
      metalness: 0.22,
      ior: 1.54,
      clearcoat: 1.0,
      clearcoatRoughness: 0.65,
      clearcoatRoughnessMap: SHARED.clearcoatRoughnessMap,
      clearcoatNormalMap: SHARED.clearcoatNormalMap,
      clearcoatNormalScale: CLEARCOAT_NORMAL_SCALE,
      reflectivity: 1.0,
      envMapIntensity: 1.65,
    }),
  );
  const caliperMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: livery.id === 'crimson' ? 0xe5a00d : 0xdc2626,
      roughness: 0.26,
      metalness: 0.45,
      clearcoat: 0.88,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.35,
    }),
  );
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0c1723,
      metalness: 0.22,
      roughness: 0.04,
      ior: 1.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      reflectivity: 1.0,
      envMapIntensity: 1.9,
    }),
  );
  const lensMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.32,
      roughness: 0.03,
      ior: 1.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.8,
    }),
  );
  const drlMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff3cf,
      emissiveIntensity: 1.45,
      roughness: 0.1,
    }),
  );
  const brakeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c0f12,
      emissive: 0xef1f26,
      emissiveIntensity: 0.5,
      roughness: 0.2,
    }),
  );
  const carbonMat = SHARED.carbonMat!;
  const grilleMat = SHARED.grilleMat!;

  // Soft contact shadow directly under chassis
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(3.0, 5.4));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: options.contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    }),
  );
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.y = 0.035;
  root.add(shadowPlane);

  // 1. Primary sculpted GT3 monocoque tub (beveled ExtrudeGeometry)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-2.18, 0.27);
  hullShape.lineTo(2.12, 0.24);
  hullShape.lineTo(2.29, 0.42);
  hullShape.lineTo(2.02, 0.68);
  hullShape.lineTo(1.22, 0.8);
  hullShape.lineTo(0.84, 0.86);
  hullShape.lineTo(0.16, 1.27);
  hullShape.lineTo(-0.82, 1.25);
  hullShape.lineTo(-1.38, 1.0);
  hullShape.lineTo(-1.86, 0.92);
  hullShape.lineTo(-2.22, 0.84);
  hullShape.lineTo(-2.24, 0.38);
  hullShape.closePath();

  const hullGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 1.72,
      bevelEnabled: true,
      bevelThickness: 0.11,
      bevelSize: 0.065,
      bevelSegments: 3,
    }),
  );
  hullGeo.center();
  hullGeo.rotateY(-Math.PI / 2);
  const hull = new THREE.Mesh(hullGeo, paintMat);
  hull.position.set(0, 0.76, 0);
  hull.castShadow = true;
  hull.receiveShadow = true;
  bodyPivot.add(hull);

  // 2. Hard-surface wide-body flared wheel arch fenders (4 sculpted chamfered arches)
  const archShape = new THREE.Shape();
  archShape.absarc(0, 0, 0.56, 0, Math.PI, false);
  archShape.lineTo(-0.46, 0);
  archShape.absarc(0, 0, 0.46, Math.PI, 0, true);
  archShape.closePath();
  const archGeo = trackGeo(
    new THREE.ExtrudeGeometry(archShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.025,
      bevelSegments: 2,
    }),
  );
  archGeo.rotateY(Math.PI / 2);
  for (const [ax, az] of [
    [0.88, 1.38],
    [-1.12, 1.38],
    [0.92, -1.32],
    [-1.16, -1.32],
  ]) {
    const arch = new THREE.Mesh(archGeo, paintMat);
    arch.position.set(ax, 0.42, az);
    arch.castShadow = true;
    bodyPivot.add(arch);
  }

  // 3. Recessed side cooling intake pods with angled louver fins
  const intakeHousingGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.34, 0.72));
  const louverGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.035, 0.16));
  for (const side of [-1, 1]) {
    const intake = new THREE.Mesh(intakeHousingGeo, grilleMat);
    intake.position.set(side * 0.96, 0.58, -0.58);
    bodyPivot.add(intake);

    for (let li = 0; li < 3; li++) {
      const fin = new THREE.Mesh(louverGeo, carbonMat);
      fin.position.set(side * 0.97, 0.5 + li * 0.085, -0.45 - li * 0.08);
      fin.rotation.y = side * 0.22;
      bodyPivot.add(fin);
    }
  }

  // 4. Woven carbon fiber front splitter, side aero skirts & twin dive-plane canards
  const splitterShape = new THREE.Shape();
  splitterShape.moveTo(-1.08, 0);
  splitterShape.lineTo(1.08, 0);
  splitterShape.lineTo(0.96, 0.52);
  splitterShape.lineTo(-0.96, 0.52);
  splitterShape.closePath();
  const splitterGeo = trackGeo(
    new THREE.ExtrudeGeometry(splitterShape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 2,
    }),
  );
  splitterGeo.rotateX(Math.PI / 2);
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.25, 1.98);
  splitter.castShadow = true;
  bodyPivot.add(splitter);

  // Front grille opening & radiator slats
  const grilleRecess = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.36, 0.24, 0.14)), grilleMat);
  grilleRecess.position.set(0, 0.39, 2.24);
  bodyPivot.add(grilleRecess);

  const slatGeo = trackGeo(new THREE.BoxGeometry(1.28, 0.025, 0.06));
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.Mesh(slatGeo, carbonMat);
    slat.position.set(0, 0.32 + i * 0.068, 2.29);
    bodyPivot.add(slat);
  }

  // Twin side front dive-plane canards
  const canardGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.028, 0.38));
  for (const side of [-1, 1]) {
    const canard = new THREE.Mesh(canardGeo, carbonMat);
    canard.position.set(side * 1.03, 0.42, 2.02);
    canard.rotation.set(0.18, side * 0.14, -side * 0.18);
    bodyPivot.add(canard);
  }

  // Carbon side aero skirts with rear winglets
  const skirtGeo = trackGeo(new THREE.BoxGeometry(2.14, 0.075, 2.35));
  const skirt = new THREE.Mesh(skirtGeo, carbonMat);
  skirt.position.set(0, 0.245, 0.02);
  skirt.castShadow = true;
  bodyPivot.add(skirt);

  // 5. Vented hood extractor scoop & louver slats
  const hoodScoop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.86, 0.055, 0.56)), grilleMat);
  hoodScoop.position.set(0, 0.85, 1.38);
  hoodScoop.rotation.x = 0.16;
  bodyPivot.add(hoodScoop);

  const hoodFinGeo = trackGeo(new THREE.BoxGeometry(0.82, 0.022, 0.06));
  for (let i = 0; i < 4; i++) {
    const hf = new THREE.Mesh(hoodFinGeo, carbonMat);
    hf.position.set(0, 0.88 - i * 0.015, 1.2 + i * 0.12);
    hf.rotation.x = 0.35;
    bodyPivot.add(hf);
  }

  // Center racing stripe & panel accent lines
  const hoodStripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.032, 0.54)), stripeMat);
  hoodStripe.position.set(0, 0.815, 1.9);
  hoodStripe.rotation.x = 0.19;
  bodyPivot.add(hoodStripe);

  const roofStripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.032, 1.08)), stripeMat);
  roofStripe.position.set(0, 1.335, -0.32);
  bodyPivot.add(roofStripe);

  // 6. Glass canopy, GT3 roof intake snorkel, rear window louvers, wiper & antenna
  const windshield = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.56, 0.52, 0.72)), glassMat);
  windshield.position.set(0, 1.08, 0.54);
  windshield.rotation.x = -0.62;
  bodyPivot.add(windshield);

  const sideGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.74, 0.27, 1.18)), glassMat);
  sideGlass.position.set(0, 1.08, -0.26);
  bodyPivot.add(sideGlass);

  // Single center-parked racing windshield wiper blade
  const wiper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.03, 0.03, 0.54)), grilleMat);
  wiper.position.set(0, 1.08, 0.74);
  wiper.rotation.x = -0.62;
  bodyPivot.add(wiper);

  // Roof-mounted carbon air intake snorkel + whip radio antenna
  const snorkel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.38, 0.16, 0.58)), carbonMat);
  snorkel.position.set(0, 1.38, -0.22);
  snorkel.castShadow = true;
  bodyPivot.add(snorkel);
  const snorkelMouth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.1, 0.06)), grilleMat);
  snorkelMouth.position.set(0, 1.38, 0.06);
  bodyPivot.add(snorkelMouth);

  const antenna = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.008, 0.012, 0.42, 6)),
    SHARED.titaniumMat!,
  );
  antenna.position.set(0, 1.54, -0.68);
  antenna.rotation.x = -0.22;
  bodyPivot.add(antenna);

  // Flush rear deck louver slats over mid-engine bay
  const rearDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.24, 0.04, 0.72)), grilleMat);
  rearDeck.position.set(0, 1.14, -1.16);
  rearDeck.rotation.x = 0.28;
  bodyPivot.add(rearDeck);
  for (let i = 0; i < 4; i++) {
    const rl = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.18, 0.024, 0.075)), carbonMat);
    rl.position.set(0, 1.2 - i * 0.045, -0.94 - i * 0.15);
    rl.rotation.x = 0.12;
    bodyPivot.add(rl);
  }

  // 7. Rear multi-strake carbon diffuser + F1 rain light
  const diffuserBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.88, 0.22, 0.42)), carbonMat);
  diffuserBase.position.set(0, 0.34, -2.14);
  bodyPivot.add(diffuserBase);

  const strakeGeo = trackGeo(new THREE.BoxGeometry(0.036, 0.26, 0.48));
  for (let i = -2; i <= 2; i++) {
    const strake = new THREE.Mesh(strakeGeo, carbonMat);
    strake.position.set(i * 0.34, 0.31, -2.22);
    strake.rotation.x = 0.18;
    bodyPivot.add(strake);
  }

  // Centered FIA rear rain LED light
  const rainLight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.1, 0.06)), brakeMat);
  rainLight.position.set(0, 0.42, -2.36);
  bodyPivot.add(rainLight);

  // 8. Swan-neck beveled GT3 rear wing with sculpted endplates & gurney flap
  const wingShape = new THREE.Shape();
  wingShape.moveTo(-0.22, 0.02);
  wingShape.quadraticCurveTo(0, 0.085, 0.22, 0.0);
  wingShape.lineTo(0.22, -0.028);
  wingShape.quadraticCurveTo(0, 0.02, -0.22, -0.015);
  wingShape.closePath();
  const wingGeo = trackGeo(
    new THREE.ExtrudeGeometry(wingShape, {
      depth: 2.12,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.012,
      bevelSegments: 2,
    }),
  );
  wingGeo.center();
  wingGeo.rotateY(Math.PI / 2);
  const wingBlade = new THREE.Mesh(wingGeo, carbonMat);
  wingBlade.position.set(0, 1.32, -2.02);
  wingBlade.rotation.x = 0.14;
  wingBlade.castShadow = true;
  bodyPivot.add(wingBlade);

  // Crisp painted trailing-edge Gurney flap
  const gurney = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.12, 0.048, 0.03)), paintMat);
  gurney.position.set(0, 1.36, -2.24);
  bodyPivot.add(gurney);

  // Sculpted beveled wing endplates
  const endShape = new THREE.Shape();
  endShape.moveTo(-0.28, -0.14);
  endShape.lineTo(0.28, -0.1);
  endShape.lineTo(0.32, 0.18);
  endShape.lineTo(-0.24, 0.16);
  endShape.closePath();
  const endGeo = trackGeo(
    new THREE.ExtrudeGeometry(endShape, {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 1,
    }),
  );
  endGeo.rotateY(Math.PI / 2);
  for (const sx of [-1.09, 1.05]) {
    const ep = new THREE.Mesh(endGeo, paintMat);
    ep.position.set(sx, 1.31, -2.02);
    ep.castShadow = true;
    bodyPivot.add(ep);
  }

  // Swan-neck top-mounted machined aluminum pylons
  const pylonShape = new THREE.Shape();
  pylonShape.moveTo(0, 0);
  pylonShape.lineTo(0.18, 0);
  pylonShape.lineTo(0.28, 0.44);
  pylonShape.lineTo(0.12, 0.5);
  pylonShape.lineTo(0.08, 0.44);
  pylonShape.lineTo(0.12, 0.36);
  pylonShape.closePath();
  const pylonGeo = trackGeo(
    new THREE.ExtrudeGeometry(pylonShape, { depth: 0.055, bevelEnabled: false }),
  );
  pylonGeo.rotateY(Math.PI / 2);
  for (const sx of [-0.46, 0.41]) {
    const pylon = new THREE.Mesh(pylonGeo, SHARED.titaniumMat!);
    pylon.position.set(sx, 0.92, -1.86);
    pylon.castShadow = true;
    bodyPivot.add(pylon);
  }

  // 9. Twin recessed projector LED headlights under clear lens covers
  const hlHousingGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.15, 0.12));
  const projectorGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.08, 12));
  projectorGeo.rotateX(Math.PI / 2);
  const lensGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.16, 0.03));
  for (const sx of [-0.68, 0.68]) {
    const housing = new THREE.Mesh(hlHousingGeo, grilleMat);
    housing.position.set(sx, 0.6, 2.18);
    bodyPivot.add(housing);

    for (const px of [-0.1, 0.1]) {
      const proj = new THREE.Mesh(projectorGeo, drlMat);
      proj.position.set(sx + px, 0.6, 2.22);
      bodyPivot.add(proj);
    }

    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.set(sx, 0.6, 2.26);
    bodyPivot.add(lens);
  }

  // Rear sculpted LED light blades + smoked backing strip
  const tailBackdrop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.78, 0.16, 0.08)), grilleMat);
  tailBackdrop.position.set(0, 0.78, -2.21);
  bodyPivot.add(tailBackdrop);
  const brakeBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.72, 0.085, 0.06)), brakeMat);
  brakeBar.position.set(0, 0.78, -2.25);
  bodyPivot.add(brakeBar);

  // 10. Front & rear anodized tow hooks (classic GT motorsport touch)
  const hookGeo = trackGeo(new THREE.TorusGeometry(0.055, 0.015, 8, 14));
  const frontHook = new THREE.Mesh(hookGeo, caliperMat);
  frontHook.rotation.x = Math.PI / 2;
  frontHook.position.set(0.45, 0.34, 2.34);
  bodyPivot.add(frontHook);
  const rearHook = new THREE.Mesh(hookGeo, caliperMat);
  rearHook.rotation.x = Math.PI / 2;
  rearHook.position.set(-0.48, 0.39, -2.35);
  bodyPivot.add(rearHook);

  // 11. Lathe-turned rolled-edge titanium twin exhaust pipes + nitro flame cones
  const flameGeo = trackGeo(new THREE.ConeGeometry(0.11, 0.88, 10));
  flameGeo.rotateX(-Math.PI / 2);
  const flameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  const flameLeft = new THREE.Mesh(flameGeo, flameMat);
  flameLeft.position.set(-0.34, 0.36, -2.74);
  flameLeft.visible = false;
  bodyPivot.add(flameLeft);

  const flameRight = new THREE.Mesh(flameGeo, flameMat);
  flameRight.position.set(0.34, 0.36, -2.74);
  flameRight.visible = false;
  bodyPivot.add(flameRight);

  for (const sx of [-0.34, 0.34]) {
    const ex = new THREE.Mesh(SHARED.exhaustGeo!, SHARED.titaniumMat!);
    ex.position.set(sx, 0.36, -2.42);
    bodyPivot.add(ex);
  }

  // 12. Carbon aero wing mirrors on angled stalks
  const mirrorCapGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.1, 0.16));
  const mirrorStalkGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.035, 0.06));
  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(mirrorStalkGeo, carbonMat);
    stalk.position.set(side * 0.92, 0.92, 0.62);
    stalk.rotation.z = side * 0.38;
    bodyPivot.add(stalk);
    const cap = new THREE.Mesh(mirrorCapGeo, carbonMat);
    cap.position.set(side * 1.03, 0.96, 0.6);
    bodyPivot.add(cap);
  }

  // 13. Four hard-surface wheel, rotor, caliper & center-lock nut assemblies
  const wheelCoords: Array<{ key: 'fl' | 'fr' | 'rl' | 'rr'; x: number; z: number; left: boolean }> = [
    { key: 'fl', x: 0.98, z: 1.38, left: true },
    { key: 'fr', x: -0.98, z: 1.38, left: false },
    { key: 'rl', x: 1.02, z: -1.32, left: true },
    { key: 'rr', x: -1.02, z: -1.32, left: false },
  ];

  const wheelSpins: THREE.Object3D[] = [];
  const flPivot = new THREE.Group();
  const frPivot = new THREE.Group();

  for (const wc of wheelCoords) {
    const built = buildHardSurfaceWheel(wc.left, caliperMat);
    wheelSpins.push(built.spinGroup);
    if (wc.key === 'fl') {
      flPivot.position.set(wc.x, 0.425, wc.z);
      flPivot.add(built.knuckleGroup);
      root.add(flPivot);
    } else if (wc.key === 'fr') {
      frPivot.position.set(wc.x, 0.425, wc.z);
      frPivot.add(built.knuckleGroup);
      root.add(frPivot);
    } else {
      built.knuckleGroup.position.set(wc.x, 0.425, wc.z);
      root.add(built.knuckleGroup);
    }
  }

  // Optional opponent name tag
  let nameSprite: THREE.Sprite | undefined;
  if (options.label && !options.isPlayer) {
    const tex = createNameTagTexture(options.label, livery.body);
    disposableTex.push(tex);
    const spMat = trackMat(
      new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
      }),
    );
    nameSprite = new THREE.Sprite(spMat);
    nameSprite.position.set(0, 2.4, 0);
    nameSprite.scale.set(3.4, 0.75, 1);
    root.add(nameSprite);
  }

  const setClearcoat = (intensity: number) => {
    const t = Math.max(0, Math.min(1, intensity));
    paintMat.clearcoat = t;
    // Map values span ~0.04..0.15, so scaling clearcoatRoughness yields mirror wet lacquer at 1.0 and satin-matte at 0.0
    paintMat.clearcoatRoughness = THREE.MathUtils.lerp(1.0, 0.42, t);
    paintMat.envMapIntensity = THREE.MathUtils.lerp(0.85, 1.85, t);
    paintMat.reflectivity = THREE.MathUtils.lerp(0.45, 1.0, t);

    stripeMat.clearcoat = t;
    stripeMat.clearcoatRoughness = THREE.MathUtils.lerp(1.0, 0.55, t);
    stripeMat.envMapIntensity = THREE.MathUtils.lerp(0.8, 1.68, t);

    caliperMat.clearcoat = t * 0.9;
    caliperMat.clearcoatRoughness = THREE.MathUtils.lerp(0.55, 0.09, t);

    glassMat.clearcoat = THREE.MathUtils.lerp(0.2, 1.0, t);
    glassMat.clearcoatRoughness = THREE.MathUtils.lerp(0.28, 0.025, t);

    lensMat.clearcoat = THREE.MathUtils.lerp(0.25, 1.0, t);
    lensMat.clearcoatRoughness = THREE.MathUtils.lerp(0.25, 0.02, t);
  };

  return {
    root,
    bodyPivot,
    paintMat,
    brakeMat,
    flameLeft,
    flameRight,
    wheelPivots: { fl: flPivot, fr: frPivot },
    wheelSpins,
    nameSprite,
    setClearcoat,
    dispose: () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTex.forEach((t) => t.dispose());
    },
  };
}
