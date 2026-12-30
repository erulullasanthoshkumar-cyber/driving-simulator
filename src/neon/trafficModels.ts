import * as THREE from 'three';
import type { TrafficKind } from './types.ts';
import { createContactShadowTexture, createGlowSpriteTexture } from './textures.ts';

export interface TrafficArchetypeSpec {
  kind: TrafficKind;
  halfWidth: number;
  halfLength: number;
  height: number;
  colorPalette: number[];
}

// Realistic desaturated factory automotive paint palettes
export const TRAFFIC_SPECS: Record<TrafficKind, TrafficArchetypeSpec> = {
  taxi: {
    kind: 'taxi',
    halfWidth: 1.0,
    halfLength: 2.38,
    height: 1.54,
    colorPalette: [0xb9943d, 0xa88638],
  },
  sedan: {
    kind: 'sedan',
    halfWidth: 0.98,
    halfLength: 2.36,
    height: 1.46,
    colorPalette: [0x2a313a, 0x7b828b, 0x454c54, 0x5c262a, 0x223244, 0xb8bdc4, 0x3b3f3d],
  },
  suv: {
    kind: 'suv',
    halfWidth: 1.12,
    halfLength: 2.58,
    height: 1.88,
    colorPalette: [0x1c2229, 0x565d66, 0x343d46, 0x4a4640, 0x283530, 0x8c929a],
  },
  sports: {
    kind: 'sports',
    halfWidth: 1.04,
    halfLength: 2.28,
    height: 1.28,
    colorPalette: [0x6e2026, 0x203854, 0x33363b, 0x9aa2ab, 0x3d3646],
  },
  truck: {
    kind: 'truck',
    halfWidth: 1.38,
    halfLength: 4.18,
    height: 3.3,
    colorPalette: [0x9da3aa, 0x676f78, 0x404750, 0x2e3b47],
  },
};

export interface TrafficMesh {
  group: THREE.Group;
  kind: TrafficKind;
  bodyMat: THREE.MeshPhysicalMaterial;
  wheelMeshes: THREE.Object3D[];
  halfWidth: number;
  halfLength: number;
  headGlows: THREE.Sprite[];
  tailGlows: THREE.Sprite[];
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
  tailMat!: THREE.MeshStandardMaterial;
  amberMat!: THREE.MeshStandardMaterial;
  plateMat!: THREE.MeshStandardMaterial;
  taxiSignMat!: THREE.MeshStandardMaterial;
  tireGeo!: THREE.LatheGeometry;
  rimBarrelGeo!: THREE.CylinderGeometry;
  spokeGeo!: THREE.BoxGeometry;
  rotorGeo!: THREE.CylinderGeometry;
  shadowMat!: THREE.MeshBasicMaterial;
  headGlowMat!: THREE.SpriteMaterial;
  tailGlowMat!: THREE.SpriteMaterial;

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
    this.trimMat = new THREE.MeshStandardMaterial({
      color: 0x16191f,
      roughness: 0.68,
      metalness: 0.22,
    });
    this.grilleMat = new THREE.MeshStandardMaterial({
      color: 0x0d1014,
      roughness: 0.78,
      metalness: 0.45,
    });
    this.chromeMat = new THREE.MeshStandardMaterial({
      color: 0xbac1c9,
      roughness: 0.2,
      metalness: 0.92,
    });
    this.tireMat = new THREE.MeshStandardMaterial({
      color: 0x121418,
      roughness: 0.92,
      metalness: 0.04,
    });
    this.rimMat = new THREE.MeshStandardMaterial({
      color: 0x8f98a3,
      roughness: 0.26,
      metalness: 0.88,
    });
    this.rotorMat = new THREE.MeshStandardMaterial({
      color: 0x626a73,
      roughness: 0.4,
      metalness: 0.82,
    });
    this.headMat = new THREE.MeshStandardMaterial({
      color: 0xf4eee0,
      emissive: 0xfff0d0,
      emissiveIntensity: 2.4,
      roughness: 0.14,
    });
    this.tailMat = new THREE.MeshStandardMaterial({
      color: 0x991b22,
      emissive: 0xd11a24,
      emissiveIntensity: 2.2,
      roughness: 0.18,
    });
    this.amberMat = new THREE.MeshStandardMaterial({
      color: 0xc28a2e,
      emissive: 0xd99126,
      emissiveIntensity: 1.4,
      roughness: 0.24,
    });
    this.plateMat = new THREE.MeshStandardMaterial({
      color: 0xc7ccd1,
      roughness: 0.55,
      metalness: 0.15,
    });
    this.taxiSignMat = new THREE.MeshStandardMaterial({
      color: 0xdcc58c,
      emissive: 0xc9a34d,
      emissiveIntensity: 1.35,
      roughness: 0.3,
    });

    // Rounded lathe-turned realistic tire with beveled sidewalls
    const tirePts = [
      new THREE.Vector2(0.24, -0.14),
      new THREE.Vector2(0.35, -0.14),
      new THREE.Vector2(0.38, -0.115),
      new THREE.Vector2(0.385, 0),
      new THREE.Vector2(0.38, 0.115),
      new THREE.Vector2(0.35, 0.14),
      new THREE.Vector2(0.24, 0.14),
    ];
    this.tireGeo = new THREE.LatheGeometry(tirePts, 20);
    this.tireGeo.rotateZ(Math.PI / 2);

    this.rimBarrelGeo = new THREE.CylinderGeometry(0.255, 0.255, 0.24, 18, 1, true);
    this.rimBarrelGeo.rotateZ(Math.PI / 2);

    this.spokeGeo = new THREE.BoxGeometry(0.032, 0.21, 0.036);

    this.rotorGeo = new THREE.CylinderGeometry(0.175, 0.175, 0.03, 14);
    this.rotorGeo.rotateZ(Math.PI / 2);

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
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.tailGlowMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: 0xd92626,
      transparent: true,
      opacity: 0.42,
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

  const barrel = new THREE.Mesh(SHARED.rimBarrelGeo, SHARED.rimMat);
  wg.add(barrel);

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

/**
 * Helper to create a beveled automotive side-profile extruded along width (X axis).
 * In shape coordinates: +X is FRONT (rotates to -Z), -X is REAR (rotates to +Z).
 */
function buildProfileGeometry(
  pts: Array<[number, number]>,
  width: number,
  bevelSize = 0.07,
  bevelThickness = 0.1,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 3,
    curveSegments: 10,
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
    bevelSegments: 3,
    curveSegments: 12,
  });
  geo.center();
  geo.rotateY(Math.PI / 2);
  return geo;
}

/**
 * Builds sculpted, realistic composite traffic vehicles oriented with FRONT at -Z, REAR at +Z.
 */
export function buildTrafficVehicle(kind: TrafficKind): TrafficMesh {
  SHARED.ensure();
  const spec = TRAFFIC_SPECS[kind];
  const group = new THREE.Group();
  const wheelMeshes: THREE.Object3D[] = [];
  const headGlows: THREE.Sprite[] = [];
  const tailGlows: THREE.Sprite[] = [];
  const localGeos: THREE.BufferGeometry[] = [];

  const tGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    localGeos.push(g);
    return g;
  };

  const baseColor = spec.colorPalette[Math.floor(Math.random() * spec.colorPalette.length)];
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: baseColor,
    metalness: kind === 'truck' ? 0.25 : 0.6,
    roughness: kind === 'truck' ? 0.48 : 0.28,
    clearcoat: kind === 'truck' ? 0.3 : 0.9,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.35,
  });

  // Soft ground contact shadow
  const shGeo = tGeo(new THREE.PlaneGeometry(spec.halfWidth * 2.7, spec.halfLength * 2.28));
  shGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(shGeo, SHARED.shadowMat);
  shadow.position.y = 0.03;
  group.add(shadow);

  const addWheel = (x: number, y: number, z: number, scale = 1) => {
    const w = createSculptedWheel(x < 0, scale);
    w.position.set(x, y, z);
    group.add(w);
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
    const bzGeo = tGeo(new THREE.BoxGeometry(width + 0.05, 0.17, 0.07));
    for (const s of [-1, 1]) {
      const bz = new THREE.Mesh(bzGeo, SHARED.trimMat);
      bz.position.set(s * xSpread, y, z + 0.01);
      group.add(bz);
      const lamp = new THREE.Mesh(hGeo, SHARED.headMat);
      lamp.position.set(s * xSpread, y, z - 0.01);
      group.add(lamp);
      const sp = new THREE.Sprite(SHARED.headGlowMat);
      sp.position.set(s * xSpread, y, z - 0.16);
      sp.scale.set(1.05, 0.9, 1);
      group.add(sp);
      headGlows.push(sp);
    }
  };

  const addTaillamps = (xSpread: number, y: number, z: number, bar = false, width = 0.38) => {
    if (bar) {
      const barMesh = new THREE.Mesh(
        tGeo(new THREE.BoxGeometry(xSpread * 2 + 0.24, 0.095, 0.07)),
        SHARED.tailMat,
      );
      barMesh.position.set(0, y, z);
      group.add(barMesh);
    } else {
      const lampGeo = tGeo(new THREE.BoxGeometry(width, 0.13, 0.08));
      for (const s of [-1, 1]) {
        const lamp = new THREE.Mesh(lampGeo, SHARED.tailMat);
        lamp.position.set(s * xSpread, y, z);
        group.add(lamp);
      }
    }
    for (const s of [-1, 1]) {
      const sp = new THREE.Sprite(SHARED.tailGlowMat);
      sp.position.set(s * xSpread, y, z + 0.16);
      sp.scale.set(0.85, 0.72, 1);
      group.add(sp);
      tailGlows.push(sp);
    }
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

  if (kind === 'truck') {
    // Aerodynamic commercial cab profile
    const cabGeo = tGeo(
      buildCurvedShapeGeometry(
        (s) => {
          s.moveTo(-1.15, 0.45);
          s.lineTo(1.22, 0.45);
          s.lineTo(1.26, 1.38);
          s.quadraticCurveTo(1.24, 1.72, 1.0, 2.02);
          s.lineTo(0.68, 2.66);
          s.quadraticCurveTo(0.4, 2.86, -0.3, 2.88);
          s.lineTo(-1.15, 2.88);
          s.closePath();
        },
        2.15,
        0.08,
        0.14,
      ),
    );
    const cab = new THREE.Mesh(cabGeo, bodyMat);
    cab.position.set(0, 1.66, -2.92);
    cab.castShadow = true;
    group.add(cab);

    // Recessed panoramic cab windshield & side windows
    const ws = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.08, 0.72, 0.12)), SHARED.glassMat);
    ws.position.set(0, 2.02, -3.96);
    ws.rotation.x = 0.28;
    group.add(ws);

    const sideWin = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.44, 0.62, 1.08)), SHARED.glassMat);
    sideWin.position.set(0, 2.0, -3.02);
    group.add(sideWin);

    // Front heavy chrome grille slats & steel bumper
    const grille = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.62, 0.66, 0.1)), SHARED.grilleMat);
    grille.position.set(0, 1.12, -4.22);
    group.add(grille);
    for (let i = 0; i < 4; i++) {
      const slat = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.5, 0.04, 0.12)), SHARED.chromeMat);
      slat.position.set(0, 0.88 + i * 0.15, -4.23);
      group.add(slat);
    }
    const bumper = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.58, 0.36, 0.28)), SHARED.trimMat);
    bumper.position.set(0, 0.54, -4.18);
    group.add(bumper);

    // Tall exterior side mirrors on brackets
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.28, 0.05, 0.05)), SHARED.trimMat);
      arm.position.set(s * 1.32, 2.1, -3.45);
      group.add(arm);
      const mir = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.14, 0.42, 0.16)), SHARED.trimMat);
      mir.position.set(s * 1.46, 2.0, -3.45);
      group.add(mir);
    }

    // Wind fairing on roof leading smoothly onto cargo trailer
    const fairingGeo = tGeo(
      buildProfileGeometry(
        [
          [-0.55, 0],
          [0.55, 0],
          [-0.35, 0.54],
          [-0.55, 0.54],
        ],
        2.16,
        0.04,
        0.06,
      ),
    );
    const fairing = new THREE.Mesh(fairingGeo, bodyMat);
    fairing.position.set(0, 3.04, -2.25);
    group.add(fairing);

    // Ribbed aluminum/painted cargo trailer box with beveled frame
    const trailerMat = new THREE.MeshStandardMaterial({
      color: 0xaab0b8,
      roughness: 0.46,
      metalness: 0.32,
    });
    const cargoGeo = tGeo(
      buildProfileGeometry(
        [
          [-2.9, -1.28],
          [2.9, -1.28],
          [2.9, 1.34],
          [-2.9, 1.34],
        ],
        2.44,
        0.06,
        0.08,
      ),
    );
    const cargo = new THREE.Mesh(cargoGeo, trailerMat);
    cargo.position.set(0, 2.06, 1.25);
    cargo.castShadow = true;
    group.add(cargo);

    // Rear roll-up door seams & locking bars
    for (const bx of [-0.52, -0.1, 0.1, 0.52]) {
      const bar = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(0.025, 0.025, 2.38, 6)), SHARED.chromeMat);
      bar.position.set(bx, 2.06, 4.24);
      group.add(bar);
    }
    const rearGuard = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.5, 0.24, 0.16)), SHARED.trimMat);
    rearGuard.position.set(0, 0.62, 4.22);
    group.add(rearGuard);

    // Fuel tank cylinders & exhaust stack
    const tankGeo = tGeo(new THREE.CylinderGeometry(0.28, 0.28, 1.55, 14));
    tankGeo.rotateX(Math.PI / 2);
    for (const s of [-1, 1]) {
      const tank = new THREE.Mesh(tankGeo, SHARED.chromeMat);
      tank.position.set(s * 1.12, 0.6, -1.15);
      group.add(tank);
    }
    const stack = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(0.065, 0.065, 2.5, 8)), SHARED.chromeMat);
    stack.position.set(-1.26, 2.15, -1.7);
    group.add(stack);

    // Clearance amber LED markers on trailer roof
    for (const cx of [-1.08, 0, 1.08]) {
      const mk = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.14, 0.07, 0.08)), SHARED.amberMat);
      mk.position.set(cx, 3.4, -1.68);
      group.add(mk);
    }

    addWheel(-1.24, 0.48, -2.95, 1.26);
    addWheel(1.24, 0.48, -2.95, 1.26);
    addWheel(-1.24, 0.48, 2.1, 1.26);
    addWheel(1.24, 0.48, 2.1, 1.26);
    addWheel(-1.24, 0.48, 3.16, 1.26);
    addWheel(1.24, 0.48, 3.16, 1.26);

    addHeadlamps(0.95, 0.84, -4.25, 0.42);
    addTaillamps(0.98, 0.72, 4.28, false, 0.36);
    addPlates(-4.32, 4.3, 0.52);
  } else if (kind === 'suv') {
    // Sculpted modern crossover SUV silhouette with sloped windshield & tailgate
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
    body.position.set(0, 1.05, 0);
    body.castShadow = true;
    group.add(body);

    // Flush window greenhouse
    const winGeo = tGeo(
      buildCurvedShapeGeometry(
        (s) => {
          s.moveTo(-1.92, 0.0);
          s.lineTo(1.12, 0.0);
          s.lineTo(0.64, 0.54);
          s.lineTo(-1.46, 0.54);
          s.closePath();
        },
        1.78,
        0.04,
        0.16,
      ),
    );
    const glass = new THREE.Mesh(winGeo, SHARED.glassMat);
    glass.position.set(0, 1.38, 0.14);
    group.add(glass);

    // Lower plastic cladding skirts & roof rails
    const cladding = new THREE.Mesh(tGeo(new THREE.BoxGeometry(2.14, 0.22, 4.92)), SHARED.trimMat);
    cladding.position.set(0, 0.44, 0);
    group.add(cladding);

    for (const rx of [-0.72, 0.72]) {
      const rail = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.06, 0.06, 2.35)), SHARED.chromeMat);
      rail.position.set(rx, 1.83, 0.4);
      group.add(rail);
    }

    const grille = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.18, 0.34, 0.1)), SHARED.grilleMat);
    grille.position.set(0, 0.72, -2.55);
    group.add(grille);

    addMirrors(1.12, 1.12, -0.78);
    addWheel(-1.04, 0.44, -1.56, 1.14);
    addWheel(1.04, 0.44, -1.56, 1.14);
    addWheel(-1.04, 0.44, 1.56, 1.14);
    addWheel(1.04, 0.44, 1.56, 1.14);
    addHeadlamps(0.76, 0.84, -2.54);
    addTaillamps(0.76, 0.98, 2.53, true);
    addPlates(-2.6, 2.58, 0.56);
  } else if (kind === 'sports') {
    // Low-slung sculpted coupe profile with fastback roofline & integrated ducktail
    const bodyGeo = tGeo(
      buildCurvedShapeGeometry(
        (s) => {
          s.moveTo(-2.18, 0.26);
          s.lineTo(2.18, 0.24);
          s.quadraticCurveTo(2.36, 0.34, 2.26, 0.56);
          s.lineTo(1.22, 0.74);
          s.lineTo(0.45, 1.18);
          s.quadraticCurveTo(-0.2, 1.24, -0.82, 1.12);
          s.quadraticCurveTo(-1.55, 0.94, -2.18, 0.82);
          s.lineTo(-2.24, 0.42);
          s.closePath();
        },
        1.78,
        0.075,
        0.13,
      ),
    );
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.set(0, 0.74, 0);
    body.castShadow = true;
    group.add(body);

    const winGeo = tGeo(
      buildCurvedShapeGeometry(
        (s) => {
          s.moveTo(-1.12, 0);
          s.lineTo(1.02, 0);
          s.lineTo(0.38, 0.38);
          s.lineTo(-0.74, 0.36);
          s.closePath();
        },
        1.64,
        0.035,
        0.16,
      ),
    );
    const glass = new THREE.Mesh(winGeo, SHARED.glassMat);
    glass.position.set(0, 0.98, 0.08);
    group.add(glass);

    const wing = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.88, 0.045, 0.26)), SHARED.trimMat);
    wing.position.set(0, 1.06, 2.02);
    group.add(wing);

    const grille = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.36, 0.2, 0.1)), SHARED.grilleMat);
    grille.position.set(0, 0.38, -2.28);
    group.add(grille);

    const diffuser = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.76, 0.18, 0.16)), SHARED.trimMat);
    diffuser.position.set(0, 0.32, 2.22);
    group.add(diffuser);

    addMirrors(1.06, 0.86, -0.52);
    addWheel(-0.98, 0.38, -1.36, 1.0);
    addWheel(0.98, 0.38, -1.36, 1.0);
    addWheel(-0.98, 0.38, 1.36, 1.0);
    addWheel(0.98, 0.38, 1.36, 1.0);
    addHeadlamps(0.7, 0.56, -2.28, 0.38);
    addTaillamps(0.72, 0.68, 2.26, true);
    addPlates(-2.34, 2.31, 0.44);
  } else {
    // Sculpted modern 4-door sedan / taxi profile (no boxy rectangles!)
    const bodyGeo = tGeo(
      buildCurvedShapeGeometry(
        (s) => {
          s.moveTo(-2.28, 0.3);
          s.lineTo(2.26, 0.28);
          s.quadraticCurveTo(2.42, 0.4, 2.36, 0.68);
          s.quadraticCurveTo(2.18, 0.82, 1.24, 0.86);
          s.lineTo(0.62, 1.38);
          s.quadraticCurveTo(0.18, 1.46, -0.78, 1.42);
          s.lineTo(-1.42, 0.94);
          s.quadraticCurveTo(-2.08, 0.9, -2.32, 0.78);
          s.lineTo(-2.34, 0.42);
          s.closePath();
        },
        1.74,
        0.075,
        0.13,
      ),
    );
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.set(0, 0.86, 0);
    body.castShadow = true;
    group.add(body);

    const winGeo = tGeo(
      buildCurvedShapeGeometry(
        (s) => {
          s.moveTo(-1.32, 0);
          s.lineTo(1.12, 0);
          s.lineTo(0.58, 0.44);
          s.lineTo(-0.76, 0.44);
          s.closePath();
        },
        1.64,
        0.035,
        0.16,
      ),
    );
    const glass = new THREE.Mesh(winGeo, SHARED.glassMat);
    glass.position.set(0, 1.15, 0.08);
    group.add(glass);

    // Subtle front radiator grille & lower bumper fascia
    const grille = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.12, 0.24, 0.09)), SHARED.grilleMat);
    grille.position.set(0, 0.56, -2.36);
    group.add(grille);

    const chromeBar = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.06, 0.03, 0.11)), SHARED.chromeMat);
    chromeBar.position.set(0, 0.58, -2.37);
    group.add(chromeBar);

    const lowerLip = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.88, 0.14, 0.14)), SHARED.trimMat);
    lowerLip.position.set(0, 0.34, 2.28);
    group.add(lowerLip);

    if (kind === 'taxi') {
      const base = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.56, 0.06, 0.22)), SHARED.trimMat);
      base.position.set(0, 1.48, 0.02);
      group.add(base);
      const sign = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.52, 0.16, 0.18)), SHARED.taxiSignMat);
      sign.position.set(0, 1.56, 0.02);
      group.add(sign);
    }

    addMirrors(1.04, 0.94, -0.68);
    addWheel(-0.96, 0.38, -1.42, 1.0);
    addWheel(0.96, 0.38, -1.42, 1.0);
    addWheel(-0.96, 0.38, 1.42, 1.0);
    addWheel(0.96, 0.38, 1.42, 1.0);
    addHeadlamps(0.7, 0.66, -2.35, 0.36);
    addTaillamps(0.7, 0.72, 2.34, false, 0.38);
    addPlates(-2.42, 2.38, 0.46);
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
    dispose: () => {
      localGeos.forEach((g) => g.dispose());
      bodyMat.dispose();
    },
  };
}
