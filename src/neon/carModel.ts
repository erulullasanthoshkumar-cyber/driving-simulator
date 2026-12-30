import * as THREE from 'three';
import { PAINT_FINISHES, type PaintFinish, type PaintId } from './types.ts';
import {
  createCarPaintRoughnessMap,
  createCarbonTexture,
  createClearcoatNormalMap,
  createContactShadowTexture,
  createGlowSpriteTexture,
  createRoadReflectionPoolTexture,
} from './textures.ts';

export interface PlayerCarRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  paintMat: THREE.MeshPhysicalMaterial;
  frontWheels: THREE.Group[];
  spinGroups: THREE.Object3D[];
  tailLightMats: THREE.MeshStandardMaterial[];
  tailGlowSprites: THREE.Sprite[];
  roadTailPool: THREE.Mesh;
  roadHeadPool: THREE.Mesh;
  nitroFlames: THREE.Mesh[];
  headlightLeft: THREE.SpotLight;
  headlightRight: THREE.SpotLight;
  brakeGlowIntensity: number;
  setPaint: (paintId: PaintId) => void;
  setBraking: (active: boolean) => void;
  setNitro: (active: boolean, timeSec: number) => void;
  dispose: () => void;
}

function createHoneycombGrilleTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#1f242e';
  ctx.lineWidth = 3.2;
  const r = 14;
  const h = Math.sqrt(3) * r;
  for (let row = -1; row < 256 / h + 2; row++) {
    for (let col = -1; col < 256 / (r * 1.5) + 2; col++) {
      const cx = col * r * 1.5;
      const cy = row * h + (col % 2 === 0 ? 0 : h / 2);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.2, 1.4);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createGtrBadgeTexture(withPlateBg: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = withPlateBg ? 512 : 256;
  c.height = withPlateBg ? 256 : 192;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);

  if (withPlateBg) {
    ctx.fillStyle = '#14171e';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#3c4352';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, c.width - 20, c.height - 20);
  }

  const cx = c.width / 2;
  const cy = c.height / 2;

  // Metallic silver "GT"
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = withPlateBg ? '900 78px sans-serif' : '900 72px sans-serif';
  ctx.strokeStyle = '#090b10';
  ctx.lineWidth = 6;
  ctx.fillStyle = '#e6ecf5';
  ctx.strokeText('GT', cx, cy - (withPlateBg ? 44 : 38));
  ctx.fillText('GT', cx, cy - (withPlateBg ? 44 : 38));

  // Signature crimson "R"
  ctx.font = withPlateBg ? 'italic 900 132px sans-serif' : 'italic 900 116px sans-serif';
  ctx.strokeStyle = '#f2f5fa';
  ctx.lineWidth = 7;
  ctx.fillStyle = '#d11c26';
  ctx.strokeText('R', cx + 4, cy + (withPlateBg ? 42 : 34));
  ctx.fillText('R', cx + 4, cy + (withPlateBg ? 42 : 34));

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBrakeRotorTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const cx = 256;
  const cy = 256;

  // Dark inner hat
  ctx.fillStyle = '#20242c';
  ctx.fillRect(0, 0, 512, 512);

  // Brushed steel friction ring
  const grad = ctx.createRadialGradient(cx, cy, 108, cx, cy, 248);
  grad.addColorStop(0, '#4d5563');
  grad.addColorStop(0.2, '#8b95a6');
  grad.addColorStop(0.55, '#a8b2c2');
  grad.addColorStop(0.88, '#7b8594');
  grad.addColorStop(1, '#323842');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 248, 0, Math.PI * 2);
  ctx.fill();

  // Inner dark rotor hat
  ctx.fillStyle = '#262b34';
  ctx.beginPath();
  ctx.arc(cx, cy, 112, 0, Math.PI * 2);
  ctx.fill();

  // Concentric lathe grooves
  ctx.strokeStyle = 'rgba(30,36,44,0.28)';
  ctx.lineWidth = 2;
  for (let r = 122; r < 242; r += 8) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Cross-drilled ventilation holes
  ctx.fillStyle = '#181c22';
  for (let i = 0; i < 16; i++) {
    const base = (i / 16) * Math.PI * 2;
    for (let k = 0; k < 3; k++) {
      const r = 144 + k * 34;
      const a = base + k * 0.09;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 5.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Builds a high-detail sculpted Nissan GT-R (R35) matching the Bayside Blue reference
 * (front faces -Z, rear faces +Z, tires rest flush at y = 0).
 */
export function buildPlayerSupercar(anisotropy: number, initialPaint: PaintId = 'blue'): PlayerCarRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const tGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const tMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  const tTex = <T extends THREE.Texture>(t: T): T => {
    texs.push(t);
    return t;
  };

  const paintRough = tTex(createCarPaintRoughnessMap());
  const ccNormal = tTex(createClearcoatNormalMap());
  const carbonTex = tTex(createCarbonTexture(anisotropy));
  const grilleTex = tTex(createHoneycombGrilleTexture(anisotropy));
  const badgeTex = tTex(createGtrBadgeTexture(false));
  const plateTex = tTex(createGtrBadgeTexture(true));
  const rotorTex = tTex(createBrakeRotorTexture(anisotropy));
  const glowTex = tTex(createGlowSpriteTexture());
  const shadowTex = tTex(createContactShadowTexture());
  const poolTex = tTex(createRoadReflectionPoolTexture());

  const initialFinish = PAINT_FINISHES.find((p) => p.id === initialPaint) ?? PAINT_FINISHES[0];

  // Deep metallic automotive paint with mirror clearcoat (Bayside Blue default)
  const paintMat = tMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(initialFinish.body),
      metalness: initialFinish.metalness,
      roughness: 1.0,
      roughnessMap: paintRough,
      ior: 1.56,
      clearcoat: initialFinish.clearcoat,
      clearcoatRoughness: 0.035,
      clearcoatNormalMap: ccNormal,
      clearcoatNormalScale: new THREE.Vector2(0.05, 0.05),
      reflectivity: 1.0,
      envMapIntensity: 2.15,
    }),
  );

  // Dark tinted automotive glass (windshield, rear fastback glass, side glass)
  const glassMat = tMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x05080f,
      metalness: 0.22,
      roughness: 0.025,
      ior: 1.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.015,
      reflectivity: 1.0,
      envMapIntensity: 2.2,
    }),
  );

  // Gloss black trim (A-pillars, B-pillars, window surrounds, mirror stalks)
  const glossBlackMat = tMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x090b10,
      metalness: 0.35,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.8,
    }),
  );

  // Exposed dark gloss carbon fiber (splitter, side skirts, rear diffuser, V-motion bar)
  const carbonMat = tMat(
    new THREE.MeshPhysicalMaterial({
      map: carbonTex,
      color: 0x3b414e,
      roughness: 0.28,
      metalness: 0.32,
      clearcoat: 0.92,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.5,
    }),
  );

  const grilleMat = tMat(
    new THREE.MeshStandardMaterial({
      map: grilleTex,
      roughness: 0.78,
      metalness: 0.35,
    }),
  );

  const trimDarkMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x0a0d12,
      roughness: 0.85,
      metalness: 0.2,
    }),
  );

  const brushedSilverMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2cad6,
      roughness: 0.24,
      metalness: 0.92,
    }),
  );

  const tireMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x111318,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );

  // Gloss black forged Y-spoke wheel finish (exact match to photo!)
  const wheelBlackMat = tMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0f1218,
      roughness: 0.2,
      metalness: 0.88,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.65,
    }),
  );

  const rotorMat = tMat(
    new THREE.MeshStandardMaterial({
      map: rotorTex,
      roughness: 0.3,
      metalness: 0.92,
    }),
  );

  // Iconic bright red 6-piston Brembo brake calipers
  const caliperMat = tMat(
    new THREE.MeshPhysicalMaterial({
      color: initialPaint === 'red' ? 0xd9a11e : 0xc81c24,
      roughness: 0.22,
      metalness: 0.32,
      clearcoat: 0.95,
      clearcoatRoughness: 0.08,
    }),
  );

  const exhaustChromeMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xb5c0d0,
      roughness: 0.16,
      metalness: 0.97,
      side: THREE.DoubleSide,
    }),
  );

  const exhaustHeatMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x4562a8,
      roughness: 0.22,
      metalness: 0.92,
      side: THREE.DoubleSide,
    }),
  );

  const headlightLedMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fbff,
      emissive: 0xedf4ff,
      emissiveIntensity: 2.6,
      roughness: 0.1,
    }),
  );

  const drlMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xdceaff,
      emissiveIntensity: 2.4,
      roughness: 0.08,
    }),
  );

  // Ground contact shadow
  const shadowGeo = tGeo(new THREE.PlaneGeometry(3.1, 5.8));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMesh = new THREE.Mesh(
    shadowGeo,
    tMat(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.92,
      }),
    ),
  );
  shadowMesh.position.y = 0.025;
  root.add(shadowMesh);

  // Road light reflection pools
  const tailPoolGeo = tGeo(new THREE.PlaneGeometry(3.4, 8.2));
  tailPoolGeo.rotateX(-Math.PI / 2);
  const roadTailPool = new THREE.Mesh(
    tailPoolGeo,
    tMat(
      new THREE.MeshBasicMaterial({
        map: poolTex,
        color: 0xc81e28,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );
  roadTailPool.position.set(0, 0.04, 5.9);
  root.add(roadTailPool);

  const headPoolGeo = tGeo(new THREE.PlaneGeometry(6.6, 22));
  headPoolGeo.rotateX(-Math.PI / 2);
  const roadHeadPool = new THREE.Mesh(
    headPoolGeo,
    tMat(
      new THREE.MeshBasicMaterial({
        map: poolTex,
        color: 0xf4f7ff,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );
  roadHeadPool.position.set(0, 0.04, -12.4);
  root.add(roadHeadPool);

  // === 1. SCULPTED R35 LOWER BODY HULL WITH REAL WHEEL-ARCH CUTOUTS ===
  // In 2D shape space: +X rotates to -Z (FRONT), -X rotates to +Z (REAR) via rotateY(+PI/2)
  const frontAxleX = 1.38;
  const rearAxleX = -1.36;
  const archR = 0.455;
  const archCenterY = 0.375;

  const lowerShape = new THREE.Shape();
  // Start at rear lower diffuser edge
  lowerShape.moveTo(-2.32, 0.25);
  lowerShape.lineTo(rearAxleX - archR, 0.2);
  // Carve rear wheel arch cleanly
  lowerShape.absarc(rearAxleX, archCenterY, archR, Math.PI + 0.36, -0.36, true);
  // Side rocker bottom
  lowerShape.lineTo(frontAxleX - archR, 0.2);
  // Carve front wheel arch cleanly
  lowerShape.absarc(frontAxleX, archCenterY, archR, Math.PI + 0.36, -0.36, true);
  // Front bumper chin
  lowerShape.lineTo(2.3, 0.2);
  // Upright R35 nose profile
  lowerShape.lineTo(2.34, 0.38);
  lowerShape.quadraticCurveTo(2.34, 0.65, 2.2, 0.72);
  // Long clamshell hood rising gently to cowl
  lowerShape.quadraticCurveTo(1.58, 0.83, 0.74, 0.91);
  // Beltline sweeping smoothly to muscular rear haunches & flat coupe deck
  lowerShape.lineTo(-0.98, 0.98);
  lowerShape.quadraticCurveTo(-1.66, 1.0, -2.18, 0.94);
  // Crisp upright R35 rear tail fascia
  lowerShape.quadraticCurveTo(-2.35, 0.91, -2.35, 0.72);
  lowerShape.lineTo(-2.34, 0.38);
  lowerShape.closePath();

  const bodyDepth = 1.78;
  const lowerGeo = tGeo(
    new THREE.ExtrudeGeometry(lowerShape, {
      depth: bodyDepth,
      bevelEnabled: true,
      bevelThickness: 0.085,
      bevelSize: 0.045,
      bevelSegments: 5,
      curveSegments: 20,
    }),
  );
  lowerGeo.translate(0, 0, -bodyDepth / 2);
  lowerGeo.rotateY(Math.PI / 2); // +X -> -Z (front)
  const lowerHull = new THREE.Mesh(lowerGeo, paintMat);
  lowerHull.castShadow = true;
  lowerHull.receiveShadow = true;
  bodyPivot.add(lowerHull);

  // Dark inner wheel-well liners behind cutouts so no gaps are visible from any angle
  const linerGeo = tGeo(new THREE.CylinderGeometry(0.44, 0.44, 0.44, 24, 1, false, 0, Math.PI));
  linerGeo.rotateZ(Math.PI / 2);
  for (const [lx, lz] of [
    [-0.78, -frontAxleX],
    [0.78, -frontAxleX],
    [-0.81, -rearAxleX],
    [0.81, -rearAxleX],
  ]) {
    const liner = new THREE.Mesh(linerGeo, trimDarkMat);
    liner.position.set(lx, archCenterY, lz);
    bodyPivot.add(liner);
  }

  // Solid dark underbody chassis floor pan
  const underPan = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.76, 0.08, 4.48)), trimDarkMat);
  underPan.position.set(0, 0.19, 0.02);
  bodyPivot.add(underPan);

  // Muscular flared wheel-arch lips hugging all four fenders
  const flareShape = new THREE.Shape();
  flareShape.absarc(0, 0, 0.515, -0.1, Math.PI + 0.1, false);
  flareShape.absarc(0, 0, 0.448, Math.PI + 0.1, -0.1, true);
  flareShape.closePath();
  const flareGeo = tGeo(
    new THREE.ExtrudeGeometry(flareShape, {
      depth: 0.13,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.018,
      bevelSegments: 3,
      curveSegments: 22,
    }),
  );
  flareGeo.rotateY(Math.PI / 2);
  for (const [fx, fz] of [
    [0.91, -frontAxleX],
    [-1.04, -frontAxleX],
    [0.935, -rearAxleX],
    [-1.065, -rearAxleX],
  ]) {
    const flare = new THREE.Mesh(flareGeo, paintMat);
    flare.position.set(fx, archCenterY, fz);
    flare.castShadow = true;
    bodyPivot.add(flare);
  }

  // Hood sculpted center power-dome + twin NACA hood air extractors
  const domeGeo = tGeo(new THREE.BoxGeometry(1.06, 0.045, 1.32));
  const dome = new THREE.Mesh(domeGeo, paintMat);
  dome.position.set(0, 0.855, -1.44);
  dome.rotation.x = -0.13;
  bodyPivot.add(dome);

  const hoodVentGeo = tGeo(new THREE.BoxGeometry(0.14, 0.028, 0.34));
  for (const sx of [-0.46, 0.46]) {
    const hv = new THREE.Mesh(hoodVentGeo, trimDarkMat);
    hv.position.set(sx, 0.865, -1.44);
    hv.rotation.set(-0.13, sx * 0.14, 0);
    bodyPivot.add(hv);
  }

  // === 2. SCULPTED FASTBACK GT-R CABIN (BLUE ROOF + BLACK A-PILLARS + TINTED GLASS) ===
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-1.72, 0.94); // rear base of fastback glass
  cabinShape.quadraticCurveTo(-1.12, 1.24, -0.35, 1.34); // sweeping fastback curve
  cabinShape.quadraticCurveTo(0.08, 1.37, 0.32, 1.32); // crown
  cabinShape.lineTo(0.84, 0.89); // raked windshield to cowl
  cabinShape.closePath();

  // Inner dark glass core slightly narrower than body-colored roof arch
  const glassDepth = 1.46;
  const glassGeo = tGeo(
    new THREE.ExtrudeGeometry(cabinShape, {
      depth: glassDepth,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.02,
      bevelSegments: 3,
      curveSegments: 18,
    }),
  );
  glassGeo.translate(0, 0, -glassDepth / 2);
  glassGeo.rotateY(Math.PI / 2);
  const cabinGlass = new THREE.Mesh(glassGeo, glassMat);
  cabinGlass.position.set(0, 0.01, 0);
  bodyPivot.add(cabinGlass);

  // Signature BODY-COLORED roof cap curving over the dark tinted cabin
  const roofCapShape = new THREE.Shape();
  roofCapShape.moveTo(-0.98, 1.26);
  roofCapShape.quadraticCurveTo(-0.34, 1.365, 0.08, 1.39);
  roofCapShape.quadraticCurveTo(0.28, 1.38, 0.38, 1.31);
  roofCapShape.lineTo(0.32, 1.28);
  roofCapShape.quadraticCurveTo(0.06, 1.34, -0.34, 1.31);
  roofCapShape.quadraticCurveTo(-0.82, 1.25, -1.04, 1.2);
  roofCapShape.closePath();

  const roofGeo = tGeo(
    new THREE.ExtrudeGeometry(roofCapShape, {
      depth: 1.42,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.02,
      bevelSegments: 3,
      curveSegments: 16,
    }),
  );
  roofGeo.translate(0, 0, -0.71);
  roofGeo.rotateY(Math.PI / 2);
  const roofMesh = new THREE.Mesh(roofGeo, paintMat);
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;
  bodyPivot.add(roofMesh);

  // Signature Gloss-Black A-Pillars flanking the front windshield (exact GT-R signature!)
  const aPillarGeo = tGeo(new THREE.BoxGeometry(0.075, 0.075, 0.72));
  for (const sx of [-1, 1]) {
    const ap = new THREE.Mesh(aPillarGeo, glossBlackMat);
    ap.position.set(sx * 0.74, 1.135, -0.58);
    ap.rotation.set(-0.68, sx * 0.14, 0);
    bodyPivot.add(ap);

    // Side window upper painted roof arch rail + sharp angular rear C-pillar sail panel
    const cPillarShape = new THREE.Shape();
    cPillarShape.moveTo(-1.74, 0.94);
    cPillarShape.lineTo(-1.26, 0.97);
    cPillarShape.lineTo(-0.78, 1.25);
    cPillarShape.lineTo(-0.98, 1.28);
    cPillarShape.quadraticCurveTo(-1.38, 1.15, -1.74, 0.94);
    const cGeo = tGeo(
      new THREE.ExtrudeGeometry(cPillarShape, {
        depth: 0.065,
        bevelEnabled: true,
        bevelThickness: 0.022,
        bevelSize: 0.015,
        bevelSegments: 2,
        curveSegments: 12,
      }),
    );
    cGeo.translate(0, 0, -0.0325);
    cGeo.rotateY(Math.PI / 2);
    const cp = new THREE.Mesh(cGeo, paintMat);
    cp.position.set(sx * 0.755, 0.01, 0);
    cp.rotation.z = sx * 0.22;
    bodyPivot.add(cp);

    // Gloss-black B-pillar vertical divider inside side glass
    const bp = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.04, 0.34, 0.09)), glossBlackMat);
    bp.position.set(sx * 0.74, 1.12, 0.28);
    bp.rotation.z = sx * 0.3;
    bodyPivot.add(bp);
  }

  // Painted side upper cant rails wrapping from black A-pillar to C-pillar
  const railGeo = tGeo(new THREE.BoxGeometry(0.09, 0.055, 1.16));
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, paintMat);
    rail.position.set(sx * 0.72, 1.32, 0.16);
    rail.rotation.x = 0.06;
    bodyPivot.add(rail);
  }

  // === 3. FRONT FASCIA: R35 V-MOTION GRILLE, HONEYCOMB, GT-R BADGE, CHEEK DRIs & SPLITTER ===
  // Recessed trapezoidal main grille cavity
  const mainGrilleCavity = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.06, 0.44, 0.12)), grilleMat);
  mainGrilleCavity.position.set(0, 0.44, -2.35);
  bodyPivot.add(mainGrilleCavity);

  // Thick dark carbon / gunmetal V-motion horizontal split bar across grille
  const vBar = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.08, 0.095, 0.14)), carbonMat);
  vBar.position.set(0, 0.495, -2.375);
  bodyPivot.add(vBar);

  // Tapered angled outer surround cheeks framing the V-motion grille
  const vSideGeo = tGeo(new THREE.BoxGeometry(0.085, 0.46, 0.12));
  for (const sx of [-1, 1]) {
    const vs = new THREE.Mesh(vSideGeo, carbonMat);
    vs.position.set(sx * 0.54, 0.45, -2.36);
    vs.rotation.z = sx * 0.22;
    bodyPivot.add(vs);
  }

  // Crisp GT-R front grille badge centered inside the upper grille opening
  const badgeMat = tMat(
    new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true, depthWrite: false }),
  );
  const frontBadge = new THREE.Mesh(tGeo(new THREE.PlaneGeometry(0.16, 0.12)), badgeMat);
  frontBadge.position.set(0, 0.605, -2.425);
  frontBadge.rotation.y = Math.PI; // face forward (-Z)
  bodyPivot.add(frontBadge);

  // Deep vertical outer cheek brake ducts + crisp white horizontal LED DRLs
  const cheekVentGeo = tGeo(new THREE.BoxGeometry(0.24, 0.34, 0.12));
  const cheekBladeGeo = tGeo(new THREE.BoxGeometry(0.06, 0.36, 0.14));
  const cheekDrlGeo = tGeo(new THREE.BoxGeometry(0.2, 0.04, 0.05));
  for (const sx of [-1, 1]) {
    const vent = new THREE.Mesh(cheekVentGeo, grilleMat);
    vent.position.set(sx * 0.77, 0.41, -2.34);
    bodyPivot.add(vent);

    const blade = new THREE.Mesh(cheekBladeGeo, paintMat);
    blade.position.set(sx * 0.635, 0.41, -2.365);
    bodyPivot.add(blade);

    const cDrl = new THREE.Mesh(cheekDrlGeo, drlMat);
    cDrl.position.set(sx * 0.77, 0.515, -2.39);
    bodyPivot.add(cDrl);
  }

  // Aggressive exposed carbon-fiber front splitter lip + upturned corner aero winglets
  const splitter = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.96, 0.048, 0.46)), carbonMat);
  splitter.position.set(0, 0.155, -2.26);
  bodyPivot.add(splitter);

  const cornerWingletGeo = tGeo(new THREE.BoxGeometry(0.04, 0.16, 0.32));
  for (const sx of [-1, 1]) {
    const w = new THREE.Mesh(cornerWingletGeo, carbonMat);
    w.position.set(sx * 0.975, 0.22, -2.26);
    w.rotation.z = sx * -0.14;
    bodyPivot.add(w);
  }

  // Swept-back triangular GT-R headlights with triple white LED projectors + lightning DRL
  const hlHousingGeo = tGeo(new THREE.BoxGeometry(0.32, 0.095, 0.62));
  const projGeo = tGeo(new THREE.SphereGeometry(0.042, 12, 10));
  const drlStripGeo = tGeo(new THREE.BoxGeometry(0.036, 0.025, 0.54));
  for (const sx of [-1, 1]) {
    const hlGroup = new THREE.Group();
    hlGroup.position.set(sx * 0.74, 0.735, -2.02);
    hlGroup.rotation.set(0.28, sx * -0.22, sx * -0.1);

    const housing = new THREE.Mesh(hlHousingGeo, glossBlackMat);
    hlGroup.add(housing);

    // Triple LED projector pods inside smoked housing
    for (let p = 0; p < 3; p++) {
      const proj = new THREE.Mesh(projGeo, headlightLedMat);
      proj.position.set(sx * (-0.07 + p * 0.045), 0.015, -0.21 + p * 0.15);
      hlGroup.add(proj);
    }

    // Razor angular white LED DRL along outer headlamp edge
    const strip = new THREE.Mesh(drlStripGeo, drlMat);
    strip.position.set(sx * 0.135, 0.028, -0.02);
    hlGroup.add(strip);

    bodyPivot.add(hlGroup);
  }

  // === 4. SIDE PROFILE DETAILS: CARBON SKIRTS, FENDER VENTS, HANDLES, MIRRORS ===
  const sideSkirtGeo = tGeo(new THREE.BoxGeometry(0.14, 0.085, 1.9));
  const skirtFinGeo = tGeo(new THREE.BoxGeometry(0.06, 0.18, 0.24));
  const fenderVentGeo = tGeo(new THREE.BoxGeometry(0.04, 0.12, 0.34));
  const fenderTrimGeo = tGeo(new THREE.BoxGeometry(0.045, 0.036, 0.18));
  const handleGeo = tGeo(new THREE.BoxGeometry(0.036, 0.032, 0.18));
  const markerGeo = tGeo(new THREE.BoxGeometry(0.028, 0.032, 0.18));
  const amberMarkerMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6e9ef,
      emissive: 0xdce3ed,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    }),
  );

  for (const sx of [-1, 1]) {
    // Gloss carbon side skirt + rear upward aero fin
    const sk = new THREE.Mesh(sideSkirtGeo, carbonMat);
    sk.position.set(sx * 0.935, 0.185, 0.0);
    bodyPivot.add(sk);

    const sf = new THREE.Mesh(skirtFinGeo, carbonMat);
    sf.position.set(sx * 0.985, 0.245, 0.85);
    sf.rotation.x = 0.25;
    bodyPivot.add(sf);

    // Iconic vertical GT-R brushed silver fender extraction blade behind front wheel arch
    const fv = new THREE.Mesh(fenderVentGeo, trimDarkMat);
    fv.position.set(sx * 0.945, 0.72, -0.78);
    bodyPivot.add(fv);
    const ft = new THREE.Mesh(fenderTrimGeo, brushedSilverMat);
    ft.position.set(sx * 0.955, 0.75, -0.82);
    bodyPivot.add(ft);

    // Front fender side marker ahead of front wheel
    const mk = new THREE.Mesh(markerGeo, amberMarkerMat);
    mk.position.set(sx * 0.94, 0.62, -1.96);
    bodyPivot.add(mk);

    // Flush silver GT-R pop-out door handle
    const hd = new THREE.Mesh(handleGeo, brushedSilverMat);
    hd.position.set(sx * 0.935, 0.86, 0.28);
    bodyPivot.add(hd);

    // Blue aero wing mirrors on gloss-black A-pillar stalks
    const stalk = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.18, 0.045, 0.1)), glossBlackMat);
    stalk.position.set(sx * 0.92, 0.96, -0.52);
    stalk.rotation.z = sx * 0.36;
    bodyPivot.add(stalk);

    const cap = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.24, 0.11, 0.17)), paintMat);
    cap.position.set(sx * 1.045, 1.02, -0.5);
    cap.rotation.y = sx * -0.14;
    cap.castShadow = true;
    bodyPivot.add(cap);
  }

  // === 5. ICONIC R35 REAR WING SPOILER (PAINTED BLUE BLADE + SCULPTED UPRIGHTS & ENDPLATES) ===
  const wingShape = new THREE.Shape();
  wingShape.moveTo(-0.2, 0.02);
  wingShape.quadraticCurveTo(0, 0.075, 0.2, 0.0);
  wingShape.lineTo(0.2, -0.028);
  wingShape.quadraticCurveTo(0, 0.015, -0.2, -0.012);
  wingShape.closePath();
  const wingGeo = tGeo(
    new THREE.ExtrudeGeometry(wingShape, {
      depth: 1.76,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.012,
      bevelSegments: 2,
    }),
  );
  wingGeo.center();
  wingGeo.rotateY(-Math.PI / 2);
  const wingBlade = new THREE.Mesh(wingGeo, paintMat);
  wingBlade.position.set(0, 1.24, 2.08);
  wingBlade.rotation.x = -0.12;
  wingBlade.castShadow = true;
  bodyPivot.add(wingBlade);

  const endPlateShape = new THREE.Shape();
  endPlateShape.moveTo(-0.24, -0.06);
  endPlateShape.lineTo(0.24, -0.12);
  endPlateShape.lineTo(0.28, 0.11);
  endPlateShape.lineTo(-0.18, 0.09);
  endPlateShape.closePath();
  const epGeo = tGeo(
    new THREE.ExtrudeGeometry(endPlateShape, {
      depth: 0.042,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.008,
      bevelSegments: 2,
    }),
  );
  epGeo.center();
  epGeo.rotateY(Math.PI / 2);
  for (const sx of [-0.91, 0.91]) {
    const ep = new THREE.Mesh(epGeo, paintMat);
    ep.position.set(sx, 1.23, 2.08);
    ep.castShadow = true;
    bodyPivot.add(ep);
  }

  const uprightGeo = tGeo(new THREE.BoxGeometry(0.065, 0.34, 0.18));
  for (const sx of [-0.52, 0.52]) {
    const up = new THREE.Mesh(uprightGeo, paintMat);
    up.position.set(sx, 1.07, 2.02);
    up.rotation.x = -0.22;
    bodyPivot.add(up);
  }

  // === 6. REAR FASCIA: QUAD HOLLOW LED RINGS, LICENSE PLATE, CARBON DIFFUSER & QUAD EXHAUSTS ===
  // Recessed dark rear bumper lower diffuser
  const rearDiffuser = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.88, 0.32, 0.24)), carbonMat);
  rearDiffuser.position.set(0, 0.32, 2.28);
  bodyPivot.add(rearDiffuser);

  const strakeGeo = tGeo(new THREE.BoxGeometry(0.036, 0.26, 0.3));
  for (const sx of [-0.32, -0.1, 0.1, 0.32]) {
    const st = new THREE.Mesh(strakeGeo, carbonMat);
    st.position.set(sx, 0.29, 2.31);
    st.rotation.x = -0.18;
    bodyPivot.add(st);
  }

  // Outer lower bumper carbon corner spats framing the exhaust tips
  const spatGeo = tGeo(new THREE.BoxGeometry(0.18, 0.26, 0.28));
  for (const sx of [-0.9, 0.9]) {
    const sp = new THREE.Mesh(spatGeo, carbonMat);
    sp.position.set(sx, 0.31, 2.28);
    bodyPivot.add(sp);
  }

  // Rear license plate alcove + crisp GT-R plate graphic
  const plateFrame = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.46, 0.22, 0.05)), trimDarkMat);
  plateFrame.position.set(0, 0.58, 2.365);
  bodyPivot.add(plateFrame);
  const plateMesh = new THREE.Mesh(
    tGeo(new THREE.PlaneGeometry(0.4, 0.19)),
    tMat(new THREE.MeshBasicMaterial({ map: plateTex })),
  );
  plateMesh.position.set(0, 0.58, 2.393);
  bodyPivot.add(plateMesh);

  // Small center circular trunk emblem above plate
  const trunkEmblem = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.02, 16)), brushedSilverMat);
  trunkEmblem.rotation.x = Math.PI / 2;
  trunkEmblem.position.set(0, 0.85, 2.375);
  bodyPivot.add(trunkEmblem);

  // Signature R35 GT-R QUAD CIRCULAR RED LED HALO RINGS (larger outer, smaller inner!)
  const tailLightMats: THREE.MeshStandardMaterial[] = [];
  const tailGlowSprites: THREE.Sprite[] = [];

  const tailSpecs = [
    { x: -0.74, r: 0.118, tube: 0.022, bezelR: 0.15 }, // left outer (larger)
    { x: -0.44, r: 0.092, tube: 0.019, bezelR: 0.122 }, // left inner (smaller)
    { x: 0.44, r: 0.092, tube: 0.019, bezelR: 0.122 }, // right inner (smaller)
    { x: 0.74, r: 0.118, tube: 0.022, bezelR: 0.15 }, // right outer (larger)
  ];

  const innerDarkMat = tMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e0608,
      emissive: 0x5c090e,
      emissiveIntensity: 0.6,
      roughness: 0.25,
    }),
  );

  for (const spec of tailSpecs) {
    const bezelGeo = tGeo(new THREE.CylinderGeometry(spec.bezelR, spec.bezelR, 0.055, 28));
    bezelGeo.rotateX(Math.PI / 2);
    const bezel = new THREE.Mesh(bezelGeo, trimDarkMat);
    bezel.position.set(spec.x, 0.81, 2.36);
    bodyPivot.add(bezel);

    // Smoked dark inner core so the glowing red LED ring reads unmistakably as a hollow halo!
    const core = new THREE.Mesh(tGeo(new THREE.CircleGeometry(spec.r - spec.tube * 0.6, 24)), innerDarkMat);
    core.position.set(spec.x, 0.81, 2.388);
    bodyPivot.add(core);

    const ringMat = tMat(
      new THREE.MeshStandardMaterial({
        color: 0xd91d24,
        emissive: 0xf21e26,
        emissiveIntensity: 2.5,
        roughness: 0.14,
      }),
    );
    tailLightMats.push(ringMat);

    const ring = new THREE.Mesh(tGeo(new THREE.TorusGeometry(spec.r, spec.tube, 12, 32)), ringMat);
    ring.position.set(spec.x, 0.81, 2.398);
    bodyPivot.add(ring);

    const spriteMat = tMat(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xe62028,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const halo = new THREE.Sprite(spriteMat);
    halo.position.set(spec.x, 0.81, 2.46);
    const hs = spec.r * 4.4;
    halo.scale.set(hs, hs, 1);
    bodyPivot.add(halo);
    tailGlowSprites.push(halo);
  }

  // Subtle center third brake LED strip under rear spoiler
  const thirdBrake = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.42, 0.032, 0.04)), tailLightMats[1]);
  thirdBrake.position.set(0, 0.96, 2.33);
  bodyPivot.add(thirdBrake);

  // Quad large-bore round titanium exhaust tips (twin pairs at outer rear diffuser corners!)
  const exOuterGeo = tGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.24, 20, 1, true));
  exOuterGeo.rotateX(Math.PI / 2);
  const exInnerGeo = tGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.22, 18, 1, true));
  exInnerGeo.rotateX(Math.PI / 2);
  const exBackGeo = tGeo(new THREE.CircleGeometry(0.056, 16));

  const flameGeo = tGeo(new THREE.ConeGeometry(0.085, 0.95, 10));
  flameGeo.rotateX(Math.PI / 2);
  const flameMat = tMat(
    new THREE.MeshBasicMaterial({
      color: 0x6ba7ff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const nitroFlames: THREE.Mesh[] = [];

  for (const ex of [-0.74, -0.57, 0.57, 0.74]) {
    const outer = new THREE.Mesh(exOuterGeo, exhaustChromeMat);
    outer.position.set(ex, 0.32, 2.36);
    bodyPivot.add(outer);

    const inner = new THREE.Mesh(exInnerGeo, exhaustHeatMat);
    inner.position.set(ex, 0.32, 2.365);
    bodyPivot.add(inner);

    const backCap = new THREE.Mesh(exBackGeo, trimDarkMat);
    backCap.position.set(ex, 0.32, 2.26);
    bodyPivot.add(backCap);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(ex, 0.32, 2.86);
    flame.visible = false;
    bodyPivot.add(flame);
    nitroFlames.push(flame);
  }

  // Real directional SpotLights for front illumination
  const headlightLeft = new THREE.SpotLight(0xf3f7ff, 16, 68, Math.PI * 0.22, 0.7, 1.3);
  headlightLeft.position.set(-0.72, 0.72, -2.25);
  headlightLeft.target.position.set(-0.85, 0.1, -36);
  root.add(headlightLeft);
  root.add(headlightLeft.target);

  const headlightRight = new THREE.SpotLight(0xf3f7ff, 16, 68, Math.PI * 0.22, 0.7, 1.3);
  headlightRight.position.set(0.72, 0.72, -2.25);
  headlightRight.target.position.set(0.85, 0.1, -36);
  root.add(headlightRight);
  root.add(headlightRight.target);

  const rearRedLight = new THREE.PointLight(0xd91f2a, 4.0, 9.0, 2);
  rearRedLight.position.set(0, 0.82, 3.1);
  bodyPivot.add(rearRedLight);

  // === 7. 20" FORGED GLOSS-BLACK Y-SPOKE WHEELS, DRILLED ROTORS & RED BREMBO CALIPERS ===
  const tirePts = [
    new THREE.Vector2(0.265, -0.155),
    new THREE.Vector2(0.355, -0.155),
    new THREE.Vector2(0.382, -0.13),
    new THREE.Vector2(0.388, 0.0),
    new THREE.Vector2(0.382, 0.13),
    new THREE.Vector2(0.355, 0.155),
    new THREE.Vector2(0.265, 0.155),
  ];
  const tireGeo = tGeo(new THREE.LatheGeometry(tirePts, 32));
  tireGeo.rotateZ(Math.PI / 2);

  const rimBarrelGeo = tGeo(new THREE.CylinderGeometry(0.275, 0.275, 0.28, 28, 1, true));
  rimBarrelGeo.rotateZ(Math.PI / 2);

  const rimLipGeo = tGeo(new THREE.TorusGeometry(0.274, 0.013, 8, 32));
  rimLipGeo.rotateY(Math.PI / 2);

  const spokeGeo = tGeo(new THREE.BoxGeometry(0.022, 0.23, 0.024));
  const rotorGeo = tGeo(new THREE.CylinderGeometry(0.215, 0.215, 0.028, 24));
  rotorGeo.rotateZ(Math.PI / 2);

  // Curved multi-piece red 6-piston Brembo brake caliper
  const calGeo = tGeo(new THREE.BoxGeometry(0.072, 0.175, 0.088));
  const hubGeo = tGeo(new THREE.CylinderGeometry(0.062, 0.062, 0.065, 16));
  hubGeo.rotateZ(Math.PI / 2);

  const wheelPos: Array<{ x: number; z: number; front: boolean; left: boolean }> = [
    { x: -0.92, z: -frontAxleX, front: true, left: true },
    { x: 0.92, z: -frontAxleX, front: true, left: false },
    { x: -0.94, z: -rearAxleX, front: false, left: true },
    { x: 0.94, z: -rearAxleX, front: false, left: false },
  ];

  const frontWheels: THREE.Group[] = [];
  const spinGroups: THREE.Object3D[] = [];

  for (const wp of wheelPos) {
    const knuckle = new THREE.Group();
    knuckle.position.set(wp.x, archCenterY + 0.01, wp.z);
    const spin = new THREE.Group();
    knuckle.add(spin);
    const outSign = wp.left ? -1 : 1;

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    spin.add(tire);

    const barrel = new THREE.Mesh(rimBarrelGeo, wheelBlackMat);
    spin.add(barrel);

    const lip = new THREE.Mesh(rimLipGeo, wheelBlackMat);
    lip.position.x = outSign * 0.135;
    spin.add(lip);

    // 5 pairs of split forged Y-spokes matching the GT-R reference wheels!
    for (let i = 0; i < 5; i++) {
      const base = (i / 5) * Math.PI * 2;
      for (const splay of [-0.17, 0.17]) {
        const a = base + splay;
        const spoke = new THREE.Mesh(spokeGeo, wheelBlackMat);
        spoke.position.set(outSign * 0.112, Math.cos(a) * 0.145, Math.sin(a) * 0.145);
        spoke.rotation.x = a;
        spin.add(spoke);
      }
    }

    // Recessed center hub + metallic center ring
    const hub = new THREE.Mesh(hubGeo, wheelBlackMat);
    hub.position.x = outSign * 0.095;
    spin.add(hub);
    const hubRing = new THREE.Mesh(
      tGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.02, 16)),
      brushedSilverMat,
    );
    hubRing.rotation.z = Math.PI / 2;
    hubRing.position.x = outSign * 0.128;
    spin.add(hubRing);

    // Cross-drilled brake rotor clearly visible behind the thin black spokes
    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.x = -outSign * 0.015;
    spin.add(rotor);

    // Bold crimson-red Brembo 6-piston caliper bolted to knuckle (does NOT spin)
    const cal = new THREE.Mesh(calGeo, caliperMat);
    cal.position.set(outSign * 0.028, 0.055, wp.front ? 0.155 : -0.155);
    knuckle.add(cal);

    root.add(knuckle);
    spinGroups.push(spin);
    if (wp.front) frontWheels.push(knuckle);
  }

  let brakeGlowIntensity = 2.5;

  const setPaint = (paintId: PaintId) => {
    const finish: PaintFinish =
      PAINT_FINISHES.find((p) => p.id === paintId) ?? PAINT_FINISHES[0];
    paintMat.color.set(finish.body);
    paintMat.metalness = finish.metalness;
    paintMat.clearcoat = finish.clearcoat;
    caliperMat.color.set(paintId === 'red' ? 0xd9a11e : 0xc81c24);
  };

  const setBraking = (active: boolean) => {
    brakeGlowIntensity = active ? 4.8 : 2.5;
    for (const m of tailLightMats) m.emissiveIntensity = brakeGlowIntensity;
    innerDarkMat.emissiveIntensity = active ? 2.4 : 0.6;
    for (let i = 0; i < tailGlowSprites.length; i++) {
      const sp = tailGlowSprites[i];
      const mat = sp.material as THREE.SpriteMaterial;
      mat.opacity = active ? 0.72 : 0.36;
      const sc = tailSpecs[i].r * (active ? 6.2 : 4.4);
      sp.scale.set(sc, sc, 1);
    }
    rearRedLight.intensity = active ? 9.5 : 4.0;
    (roadTailPool.material as THREE.MeshBasicMaterial).opacity = active ? 0.48 : 0.22;
  };

  const setNitro = (active: boolean, timeSec: number) => {
    for (let i = 0; i < nitroFlames.length; i++) {
      const fl = nitroFlames[i];
      fl.visible = active;
      if (active) {
        const flicker = 0.8 + Math.sin(timeSec * 55 + i * 2.1) * 0.35;
        fl.scale.set(1, flicker, 1);
      }
    }
    (roadHeadPool.material as THREE.MeshBasicMaterial).opacity = active ? 0.4 : 0.24;
  };

  return {
    root,
    bodyPivot,
    paintMat,
    frontWheels,
    spinGroups,
    tailLightMats,
    tailGlowSprites,
    roadTailPool,
    roadHeadPool,
    nitroFlames,
    headlightLeft,
    headlightRight,
    brakeGlowIntensity,
    setPaint,
    setBraking,
    setNitro,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
