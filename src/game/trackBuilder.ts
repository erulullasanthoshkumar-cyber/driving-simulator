import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { sampleTrack, type TrackDefinition } from '../shared/tracks.ts';
import {
  createAsphaltAOMap,
  createAsphaltRoughnessMap,
  createAsphaltTexture,
  createBoostPadTexture,
  createCurbRoughnessMap,
  createCurbTexture,
  createGantryBannerTexture,
  createGroundRoughnessMap,
  createGroundTexture,
  createHdriSkyTexture,
  createStartFinishTexture,
  createTerrainDisplacementAndAO,
  createWaterRippleNormalMap,
} from './textures.ts';

export interface BuiltTrack {
  group: THREE.Group;
  hdriTexture: THREE.DataTexture;
  startLights: THREE.MeshStandardMaterial[];
  reflectorObjects: THREE.Object3D[];
  volumetricGroup: THREE.Group;
  updateVolumetrics: (
    timeSec: number,
    volumetricEnabled: boolean,
    planarEnabled: boolean,
    aoEnabled: boolean,
    clearcoatIntensity: number,
  ) => void;
  dispose: () => void;
}

function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildClosedRibbon(
  track: TrackDefinition,
  leftOffset: number,
  rightOffset: number,
  y: number,
  uvScaleV: number,
): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const normals = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const sm = samples[i % n];
    const v = i === n ? track.totalLength * uvScaleV : sm.s * uvScaleV;

    const lx = sm.x + sm.nx * leftOffset;
    const lz = sm.z + sm.nz * leftOffset;
    const rx = sm.x + sm.nx * rightOffset;
    const rz = sm.z + sm.nz * rightOffset;

    const base3 = i * 6;
    positions[base3] = lx;
    positions[base3 + 1] = y;
    positions[base3 + 2] = lz;
    positions[base3 + 3] = rx;
    positions[base3 + 4] = y;
    positions[base3 + 5] = rz;

    normals[base3] = 0;
    normals[base3 + 1] = 1;
    normals[base3 + 2] = 0;
    normals[base3 + 3] = 0;
    normals[base3 + 4] = 1;
    normals[base3 + 5] = 0;

    const base2 = i * 4;
    uvs[base2] = 0;
    uvs[base2 + 1] = v;
    uvs[base2 + 2] = 1;
    uvs[base2 + 3] = v;

    if (i < n) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  // Provide uv1/uv2 so aoMap samples across the full ribbon width cleanly
  geo.setAttribute('uv1', new THREE.BufferAttribute(uvs.slice(), 2));
  geo.setAttribute('uv2', new THREE.BufferAttribute(uvs.slice(), 2));
  geo.setIndex(indices);
  return geo;
}

function buildRailStrip(
  track: TrackDefinition,
  offset: number,
  yBottom: number,
  yTop: number,
): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const sm = samples[i % n];
    const x = sm.x + sm.nx * offset;
    const z = sm.z + sm.nz * offset;
    const base3 = i * 6;
    positions[base3] = x;
    positions[base3 + 1] = yBottom;
    positions[base3 + 2] = z;
    positions[base3 + 3] = x;
    positions[base3 + 4] = yTop;
    positions[base3 + 5] = z;

    const base2 = i * 4;
    uvs[base2] = 0;
    uvs[base2 + 1] = i * 0.25;
    uvs[base2 + 2] = 1;
    uvs[base2 + 3] = i * 0.25;

    if (i < n) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Custom volumetric sunbeam god-ray ShaderMaterial with smooth edge fade & dust drift
 */
function createSunbeamMaterial(sunColorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(sunColorHex) },
      uTime: { value: 0 },
      uOpacity: { value: 0.11 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vec3 viewDir = normalize(vViewPos);
        // Smooth cylindrical fade at edges so beams never look like hard cones
        float edge = pow(abs(dot(vNormalV, viewDir)), 1.9);
        float verticalFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.2, vUv.y);
        float shimmer = 0.78 + 0.22 * sin(vUv.y * 12.0 - uTime * 0.45 + vUv.x * 6.283);
        float alpha = edge * verticalFade * shimmer * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Soft drifting low-altitude volumetric mist sheet ShaderMaterial
 */
function createVolumetricMistMaterial(fogColorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(fogColorHex) },
      uTime: { value: 0 },
      uOpacity: { value: 0.16 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      void main() {
        vec2 uv1 = vUv * 4.5 + vec2(uTime * 0.014, uTime * 0.006);
        vec2 uv2 = vUv * 8.2 - vec2(uTime * 0.01, -uTime * 0.008);
        float n = noise(uv1) * 0.65 + noise(uv2) * 0.35;
        float radial = 1.0 - smoothstep(0.18, 0.5, length(vUv - 0.5));
        float alpha = smoothstep(0.32, 0.85, n) * radial * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export function buildTrackScene(
  track: TrackDefinition,
  anisotropy: number,
  isSoftwareGl: boolean,
): BuiltTrack {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];
  const reflectorObjects: THREE.Object3D[] = [];
  const aoMaterials: Array<THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    texs.push(t);
    return t;
  };

  const p = track.palette;
  const halfRoad = track.roadWidth * 0.5;
  const halfShoulder = halfRoad + track.shoulderWidth;

  // 1. Procedural HDRI Sky Texture (used both as Sky Dome & PMREM environment reflections)
  const hdriTexture = trackTex(createHdriSkyTexture(p));
  const skyDome = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(1150, 40, 24)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: hdriTexture,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    ),
  );
  group.add(skyDome);

  // 2. Subdivided rolling outdoor terrain with linear Displacement Map, Roughness Map & AO Map
  const worldSize = 1100;
  const groundTex = trackTex(createGroundTexture(p, anisotropy));
  const groundRoughMap = trackTex(createGroundRoughnessMap(anisotropy));
  const { displacementMap: groundDisp, aoMap: groundAo } = createTerrainDisplacementAndAO(
    track,
    worldSize,
    anisotropy,
  );
  trackTex(groundDisp);
  trackTex(groundAo);

  const terrainGeo = trackGeo(new THREE.PlaneGeometry(worldSize, worldSize, 96, 96));
  terrainGeo.rotateX(-Math.PI / 2);
  // Map uv1/uv2 to full 0..1 terrain space for displacement/AO while base color tiles via repeat
  const baseUv = terrainGeo.attributes.uv;
  terrainGeo.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(baseUv.array), 2));
  terrainGeo.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(baseUv.array), 2));

  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 1.0,
      roughnessMap: groundRoughMap,
      metalness: 0.0,
      displacementMap: groundDisp,
      displacementScale: track.id === 'alpine' ? 38 : track.id === 'canyon' ? 34 : 26,
      displacementBias: -0.09,
      aoMap: groundAo,
      aoMapIntensity: 0.85,
    }),
  );
  aoMaterials.push(groundMat);

  const ground = new THREE.Mesh(terrainGeo, groundMat);
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  group.add(ground);

  // 3. Planar Reflection Water Body (real-time Reflector + animated rippled clearcoat tint layer)
  const waterNormalMap = trackTex(createWaterRippleNormalMap());
  const waterTintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(p.waterColor),
      roughness: 0.14,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      normalMap: waterNormalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      transparent: true,
      opacity: isSoftwareGl ? 0.92 : 0.44,
      envMapIntensity: 1.35,
    }),
  );

  // Every circuit showcases a crisp planar reflection body (ocean bay / alpine lake / canyon oasis)
  const waterSpec =
    track.id === 'coastal'
      ? { x: 460, y: -1.8, z: 120, w: 620, h: 900, circle: false }
      : track.id === 'alpine'
        ? { x: -38, y: 0.06, z: -26, w: 72, h: 52, circle: true }
        : { x: 18, y: 0.06, z: -40, w: 66, h: 48, circle: true };

  const waterGeo = waterSpec.circle
    ? trackGeo(new THREE.CircleGeometry(waterSpec.w * 0.5, 40))
    : trackGeo(new THREE.PlaneGeometry(waterSpec.w, waterSpec.h));

  if (!isSoftwareGl) {
    const reflector = new Reflector(waterGeo, {
      clipBias: 0.004,
      textureWidth: 512,
      textureHeight: 512,
      color: track.id === 'coastal' ? 0x8fbcd4 : 0x9ab8c6,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(waterSpec.x, waterSpec.y - 0.05, waterSpec.z);
    group.add(reflector);
    reflectorObjects.push(reflector);
  }

  const waterOverlay = new THREE.Mesh(waterGeo, waterTintMat);
  waterOverlay.rotation.x = -Math.PI / 2;
  waterOverlay.position.set(waterSpec.x, waterSpec.y, waterSpec.z);
  group.add(waterOverlay);

  // Stone rim / sandy bank around infield alpine lake / canyon oasis
  if (waterSpec.circle) {
    const rim = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(waterSpec.w * 0.47, waterSpec.w * 0.56, 40)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(p.shoulderColor),
          roughness: 0.94,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        }),
      ),
    );
    rim.rotation.x = -Math.PI / 2;
    rim.position.set(waterSpec.x, 0.04, waterSpec.z);
    rim.receiveShadow = true;
    group.add(rim);
  } else {
    // Coastal sandy headland edge drop-off
    const cliff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(245, 290, 6, 36)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(p.shoulderColor),
          roughness: 0.95,
        }),
      ),
    );
    cliff.position.set(-4, -3.15, 0);
    cliff.receiveShadow = true;
    group.add(cliff);
  }

  // 4. Gravel / Sand shoulder ribbon
  const shoulderGeo = trackGeo(
    buildClosedRibbon(track, -halfShoulder, halfShoulder, -0.02, 0.05),
  );
  const shoulderMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(p.shoulderColor),
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  const shoulderMesh = new THREE.Mesh(shoulderGeo, shoulderMat);
  shoulderMesh.receiveShadow = true;
  group.add(shoulderMesh);

  // 5. Asphalt track ribbon with Roughness Map, AO Map, and subtle clearcoat sheen on racing groove
  const asphaltTex = trackTex(createAsphaltTexture(p.asphaltBase, anisotropy));
  const asphaltRough = trackTex(createAsphaltRoughnessMap(anisotropy));
  const asphaltAo = trackTex(createAsphaltAOMap(anisotropy));
  const roadGeo = trackGeo(buildClosedRibbon(track, -halfRoad, halfRoad, 0.02, 0.065));
  const roadMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: asphaltTex,
      roughness: 1.0,
      roughnessMap: asphaltRough,
      aoMap: asphaltAo,
      aoMapIntensity: 0.85,
      metalness: 0.05,
      clearcoat: 0.16,
      clearcoatRoughness: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  aoMaterials.push(roadMat);
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // 6. Alternating apex curbs with painted roughness map
  const curbTex = trackTex(createCurbTexture(p.curbA, p.curbB, anisotropy));
  const curbRough = trackTex(createCurbRoughnessMap(anisotropy));
  const curbMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: curbTex,
      roughness: 1.0,
      roughnessMap: curbRough,
      clearcoat: 0.25,
      clearcoatRoughness: 0.38,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const leftCurb = new THREE.Mesh(
    trackGeo(buildClosedRibbon(track, -halfRoad - 0.95, -halfRoad + 0.15, 0.055, 0.16)),
    curbMat,
  );
  leftCurb.receiveShadow = true;
  group.add(leftCurb);

  const rightCurb = new THREE.Mesh(
    trackGeo(buildClosedRibbon(track, halfRoad - 0.15, halfRoad + 0.95, 0.055, 0.16)),
    curbMat,
  );
  rightCurb.receiveShadow = true;
  group.add(rightCurb);

  // 7. Elevated metallic guardrails & instanced steel posts
  const railMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9dde3,
      roughness: 0.34,
      metalness: 0.72,
      side: THREE.DoubleSide,
    }),
  );
  const leftRail = new THREE.Mesh(
    trackGeo(buildRailStrip(track, -track.barrierOffset, 0.38, 0.95)),
    railMat,
  );
  leftRail.receiveShadow = true;
  group.add(leftRail);

  const rightRail = new THREE.Mesh(
    trackGeo(buildRailStrip(track, track.barrierOffset, 0.38, 0.95)),
    railMat,
  );
  rightRail.receiveShadow = true;
  group.add(rightRail);

  const postStep = 3;
  const postCount = Math.ceil(track.samples.length / postStep) * 2;
  const postGeo = trackGeo(new THREE.BoxGeometry(0.18, 1.05, 0.18));
  const postMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      roughness: 0.56,
      metalness: 0.62,
    }),
  );
  const posts = new THREE.InstancedMesh(postGeo, postMat, postCount);
  const dummy = new THREE.Object3D();
  let pi = 0;
  for (let i = 0; i < track.samples.length; i += postStep) {
    const sm = track.samples[i];
    const yaw = Math.atan2(sm.tx, sm.tz);
    for (const side of [-1, 1]) {
      dummy.position.set(
        sm.x + sm.nx * side * (track.barrierOffset + 0.08),
        0.52,
        sm.z + sm.nz * side * (track.barrierOffset + 0.08),
      );
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(pi++, dummy.matrix);
    }
  }
  posts.count = pi;
  posts.instanceMatrix.needsUpdate = true;
  posts.computeBoundingSphere();
  group.add(posts);

  // 8. Start / Finish checkered strip & overhead gantry with 5 live starting lights
  const s0 = sampleTrack(track, 0);
  const startHeading = Math.atan2(s0.tx, s0.tz);
  const startTex = trackTex(createStartFinishTexture(anisotropy));
  const startLineGeo = trackGeo(new THREE.PlaneGeometry(track.roadWidth - 0.6, 3.6));
  startLineGeo.rotateX(-Math.PI / 2);
  const startLine = new THREE.Mesh(
    startLineGeo,
    trackMat(
      new THREE.MeshStandardMaterial({
        map: startTex,
        roughness: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
    ),
  );
  startLine.rotation.y = startHeading;
  startLine.position.set(s0.x, 0.045, s0.z);
  startLine.receiveShadow = true;
  group.add(startLine);

  const gantry = new THREE.Group();
  gantry.position.set(s0.x, 0, s0.z);
  gantry.rotation.y = startHeading;

  const steelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x20252e,
      metalness: 0.78,
      roughness: 0.3,
    }),
  );
  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb7bcc2,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );
  const pressGlassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1a2a38,
      roughness: 0.06,
      metalness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    }),
  );

  const pillarSpan = track.roadWidth * 0.5 + 3.2;
  const chordGeo = trackGeo(new THREE.BoxGeometry(0.24, 7.6, 0.24));
  const braceGeo = trackGeo(new THREE.BoxGeometry(0.14, 1.55, 0.14));
  const plinthGeo = trackGeo(new THREE.BoxGeometry(1.75, 0.65, 1.85));

  // Bolted steel truss towers with concrete plinth footings & diagonal cross-bracing
  for (const sx of [-pillarSpan, pillarSpan]) {
    const plinth = new THREE.Mesh(plinthGeo, concreteMat);
    plinth.position.set(sx, 0.32, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    gantry.add(plinth);

    for (const dx of [-0.46, 0.46]) {
      for (const dz of [-0.46, 0.46]) {
        const chord = new THREE.Mesh(chordGeo, steelMat);
        chord.position.set(sx + dx, 4.15, dz);
        chord.castShadow = true;
        gantry.add(chord);
      }
    }
    for (let lvl = 0; lvl < 5; lvl++) {
      const y = 1.2 + lvl * 1.45;
      const strut = new THREE.Mesh(braceGeo, steelMat);
      strut.position.set(sx, y, 0.46);
      strut.rotation.z = lvl % 2 === 0 ? 0.62 : -0.62;
      gantry.add(strut);
      const strutB = new THREE.Mesh(braceGeo, steelMat);
      strutB.position.set(sx, y, -0.46);
      strutB.rotation.z = lvl % 2 === 0 ? -0.62 : 0.62;
      gantry.add(strutB);
    }
  }

  // Horizontal box-truss gantry beam
  const crossBeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(pillarSpan * 2 + 2.0, 2.15, 0.96)),
    steelMat,
  );
  crossBeam.position.set(0, 7.25, 0);
  crossBeam.castShadow = true;
  gantry.add(crossBeam);

  // Twin side timing caps on outer gantry ends
  const endCapGeo = trackGeo(new THREE.BoxGeometry(0.42, 2.45, 1.18));
  for (const sx of [-pillarSpan - 1.05, pillarSpan + 1.05]) {
    const cap = new THREE.Mesh(endCapGeo, concreteMat);
    cap.position.set(sx, 7.25, 0);
    gantry.add(cap);
  }

  const bannerTex = trackTex(createGantryBannerTexture(track.summary.name, anisotropy));
  const bannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.42,
      metalness: 0.1,
    }),
  );
  const bannerGeo = trackGeo(new THREE.PlaneGeometry(pillarSpan * 2 - 1.2, 1.85));
  const bannerFront = new THREE.Mesh(bannerGeo, bannerMat);
  bannerFront.position.set(0, 7.25, 0.49);
  gantry.add(bannerFront);
  const bannerBack = new THREE.Mesh(bannerGeo, bannerMat);
  bannerBack.position.set(0, 7.25, -0.49);
  bannerBack.rotation.y = Math.PI;
  gantry.add(bannerBack);

  // 5-light LED starting pod with individual machined sun hoods/visors
  const startLights: THREE.MeshStandardMaterial[] = [];
  const lightBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.9, 1.15, 0.52)), steelMat);
  lightBox.position.set(0, 5.7, -0.26);
  gantry.add(lightBox);

  const visorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x20252e,
      metalness: 0.78,
      roughness: 0.3,
      side: THREE.DoubleSide,
    }),
  );
  const bulbGeo = trackGeo(new THREE.CircleGeometry(0.31, 18));
  const hoodGeo = trackGeo(
    new THREE.CylinderGeometry(0.36, 0.36, 0.32, 16, 1, true, 0, Math.PI),
  );
  hoodGeo.rotateZ(Math.PI / 2);
  hoodGeo.rotateY(Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const lm = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2a1414,
        emissive: 0xef4444,
        emissiveIntensity: 0.08,
        roughness: 0.22,
      }),
    );
    startLights.push(lm);
    const bulb = new THREE.Mesh(bulbGeo, lm);
    bulb.position.set(-2.2 + i * 1.1, 5.7, -0.53);
    bulb.rotation.y = Math.PI;
    gantry.add(bulb);

    const visor = new THREE.Mesh(hoodGeo, visorMat);
    visor.position.set(-2.2 + i * 1.1, 5.7, -0.66);
    gantry.add(visor);
  }
  group.add(gantry);

  // 9. Spectator Grandstands with cantilevered steel roof trusses & glass VIP press box
  const standMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.72, metalness: 0.05 }),
  );
  const roofMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(track.summary.accentHex),
      roughness: 0.34,
      metalness: 0.28,
      clearcoat: 0.7,
      clearcoatRoughness: 0.2,
    }),
  );
  for (const offsetDist of [-28, 14]) {
    const gs = sampleTrack(track, (offsetDist + track.totalLength) % track.totalLength);
    const stand = new THREE.Group();
    stand.position.set(gs.x - gs.nx * 22, 0, gs.z - gs.nz * 22);
    stand.rotation.y = Math.atan2(gs.tx, gs.tz) + Math.PI / 2;

    for (let step = 0; step < 4; step++) {
      const tier = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(24, 1.1, 2.2)),
        standMat,
      );
      tier.position.set(0, 0.55 + step * 1.1, -step * 1.8);
      tier.castShadow = true;
      tier.receiveShadow = true;
      stand.add(tier);
    }

    // End retaining walls
    for (const ex of [-12.1, 12.1]) {
      const wall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 5.2, 8.2)), concreteMat);
      wall.position.set(ex, 2.6, -2.8);
      wall.castShadow = true;
      stand.add(wall);
    }

    // Glass VIP press box band tucked beneath roof
    const pressBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(23.6, 1.65, 2.0)), pressGlassMat);
    pressBox.position.set(0, 5.65, -5.8);
    stand.add(pressBox);

    // Cantilevered steel roof trusses visible from track level
    for (const tx of [-10.5, -5.25, 0, 5.25, 10.5]) {
      const col = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 7.6, 0.36)), steelMat);
      col.position.set(tx, 3.8, -6.7);
      col.castShadow = true;
      stand.add(col);
      const rib = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.36, 9.6)), steelMat);
      rib.position.set(tx, 7.35, -2.5);
      rib.rotation.x = 0.14;
      stand.add(rib);
    }

    const canopy = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(25.2, 0.32, 9.6)), roofMat);
    canopy.position.set(0, 7.68, -2.5);
    canopy.rotation.x = 0.14;
    canopy.castShadow = true;
    stand.add(canopy);
    group.add(stand);
  }

  // Hard-surface corner tire-barrier stacks on the outside of sharp corners
  const tireStackGeo = trackGeo(new THREE.CylinderGeometry(0.55, 0.55, 0.36, 12));
  const tireStackMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.94, metalness: 0.05 }),
  );
  const stackCoords: Array<{ x: number; z: number; h: number }> = [];
  for (let i = 0; i < track.samples.length; i += 2) {
    const sm = track.samples[i];
    if (Math.abs(sm.curvature) > 0.022) {
      const outSign = sm.curvature > 0 ? -1 : 1;
      for (let tier = 0; tier < 3; tier++) {
        stackCoords.push({
          x: sm.x + sm.nx * outSign * (track.barrierOffset - 0.85),
          z: sm.z + sm.nz * outSign * (track.barrierOffset - 0.85),
          h: 0.18 + tier * 0.37,
        });
      }
    }
  }
  if (stackCoords.length > 0) {
    const stacks = new THREE.InstancedMesh(tireStackGeo, tireStackMat, stackCoords.length);
    stackCoords.forEach((sc, idx) => {
      dummy.position.set(sc.x, sc.h, sc.z);
      dummy.rotation.set(0, idx * 0.4, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stacks.setMatrixAt(idx, dummy.matrix);
    });
    stacks.instanceMatrix.needsUpdate = true;
    stacks.computeBoundingSphere();
    group.add(stacks);
  }

  // 10. Boost pad chevrons
  const boostTex = trackTex(createBoostPadTexture(anisotropy));
  const boostMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: boostTex,
      emissive: 0x38bdf8,
      emissiveMap: boostTex,
      emissiveIntensity: 0.45,
      roughness: 0.28,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  const boostGeo = trackGeo(new THREE.PlaneGeometry(3.6, 6.2));
  boostGeo.rotateX(-Math.PI / 2);
  for (const pad of track.boostPads) {
    const m = new THREE.Mesh(boostGeo, boostMat);
    m.rotation.y = pad.heading + Math.PI;
    m.position.set(pad.x, 0.055, pad.z);
    group.add(m);
  }

  // 11. Instanced trees / cypresses / boulders (avoiding water & track corridor)
  const rand = seededRandom(track.id === 'coastal' ? 101 : track.id === 'alpine' ? 202 : 303);
  const treePositions: Array<{ x: number; z: number; scale: number; tint: number }> = [];
  const rockPositions: Array<{ x: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];

  const minClearanceSq = (track.barrierOffset + 6.5) ** 2;
  const isClear = (x: number, z: number): boolean => {
    if (waterSpec.circle) {
      const dxw = x - waterSpec.x;
      const dzw = z - waterSpec.z;
      if (dxw * dxw + dzw * dzw < (waterSpec.w * 0.58) ** 2) return false;
    } else if (x > 195) {
      return false;
    }
    for (let i = 0; i < track.samples.length; i += 2) {
      const sm = track.samples[i];
      const dx = x - sm.x;
      const dz = z - sm.z;
      if (dx * dx + dz * dz < minClearanceSq) return false;
    }
    return true;
  };

  for (let i = 0; i < 420; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = 32 + rand() * 320;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    if (!isClear(x, z)) continue;
    treePositions.push({
      x,
      z,
      scale: 0.8 + rand() * 0.72,
      tint: 0.86 + rand() * 0.28,
    });
  }

  for (let i = 0; i < 95; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = 48 + rand() * 310;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    if (!isClear(x, z)) continue;
    const big = track.id === 'canyon' && dist > 155 ? 2.4 + rand() * 3.5 : 0.7 + rand() * 1.4;
    rockPositions.push({
      x,
      z,
      sx: big * (0.9 + rand() * 0.6),
      sy: big * (track.id === 'canyon' ? 1.3 + rand() * 0.9 : 0.65 + rand() * 0.5),
      sz: big * (0.9 + rand() * 0.6),
      ry: rand() * Math.PI * 2,
    });
  }

  if (treePositions.length > 0) {
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.42, 3.2, 8));
    const trunkMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x5c4636, roughness: 0.94 }),
    );
    const crownGeo =
      p.treeStyle === 'cypress'
        ? trackGeo(new THREE.ConeGeometry(1.55, 8.6, 8))
        : p.treeStyle === 'pine'
          ? trackGeo(new THREE.ConeGeometry(2.8, 7.6, 8))
          : trackGeo(new THREE.DodecahedronGeometry(1.85, 0));
    const crownMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0 }),
    );

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treePositions.length);
    const baseCol = new THREE.Color(p.treePrimary);
    const altCol = new THREE.Color(p.treeSecondary);
    const workCol = new THREE.Color();

    treePositions.forEach((tp, idx) => {
      dummy.position.set(tp.x, 1.55 * tp.scale, tp.z);
      dummy.rotation.set(0, idx * 0.7, 0);
      dummy.scale.set(tp.scale, tp.scale, tp.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      const crownY =
        p.treeStyle === 'cypress'
          ? 5.6 * tp.scale
          : p.treeStyle === 'pine'
            ? 5.2 * tp.scale
            : 2.3 * tp.scale;
      dummy.position.set(tp.x, crownY, tp.z);
      dummy.scale.set(
        tp.scale * (p.treeStyle === 'scrub' ? 1.25 : 1),
        tp.scale,
        tp.scale,
      );
      dummy.updateMatrix();
      crowns.setMatrixAt(idx, dummy.matrix);

      workCol.copy(idx % 3 === 0 ? altCol : baseCol).multiplyScalar(tp.tint);
      crowns.setColorAt(idx, workCol);
    });

    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    group.add(trunks);
    group.add(crowns);
  }

  if (rockPositions.length > 0) {
    const rockGeo = trackGeo(new THREE.DodecahedronGeometry(3.2, 0));
    const rockMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.04,
        flatShading: true,
      }),
    );
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockPositions.length);
    const rBase = new THREE.Color(p.rockColor);
    const workCol = new THREE.Color();

    rockPositions.forEach((rp, idx) => {
      dummy.position.set(rp.x, rp.sy * 1.35, rp.z);
      dummy.rotation.set(0.1, rp.ry, 0.05);
      dummy.scale.set(rp.sx, rp.sy, rp.sz);
      dummy.updateMatrix();
      rocks.setMatrixAt(idx, dummy.matrix);
      workCol.copy(rBase).multiplyScalar(0.84 + (idx % 5) * 0.07);
      rocks.setColorAt(idx, workCol);
    });
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    rocks.computeBoundingSphere();
    group.add(rocks);
  }

  // Distant horizon mountains / mesas
  const hillGeo = trackGeo(new THREE.ConeGeometry(120, 78, 7));
  const hillMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(
        track.id === 'canyon' ? '#9e5332' : track.id === 'alpine' ? '#586b78' : '#5f7e69',
      ),
      roughness: 0.95,
      flatShading: true,
    }),
  );
  const hillCount = 22;
  const hills = new THREE.InstancedMesh(hillGeo, hillMat, hillCount);
  for (let i = 0; i < hillCount; i++) {
    const a = (i / hillCount) * Math.PI * 2;
    if (p.hasWater && Math.cos(a) > 0.35) {
      dummy.position.set(0, -100, 0);
      dummy.scale.set(0.01, 0.01, 0.01);
    } else {
      const dist = 485 + (i % 3) * 65;
      dummy.position.set(Math.cos(a) * dist, 18 + (i % 4) * 9, Math.sin(a) * dist);
      dummy.rotation.set(0, i * 1.1, 0);
      const sx = 1.0 + (i % 4) * 0.32;
      const sy = (track.id === 'alpine' ? 1.6 : 1.0) + (i % 3) * 0.45;
      dummy.scale.set(sx, sy, sx);
    }
    dummy.updateMatrix();
    hills.setMatrixAt(i, dummy.matrix);
  }
  hills.instanceMatrix.needsUpdate = true;
  hills.computeBoundingSphere();
  group.add(hills);

  // 12. Volumetric Fog: Layered Valley Mist Planes + Diagonal Sunbeam God-Ray Shafts
  const volumetricGroup = new THREE.Group();
  const sunbeamMat = trackMat(createSunbeamMaterial(p.sunColor));
  const mistMat = trackMat(createVolumetricMistMaterial(p.fogColor));

  const beamGeo = trackGeo(new THREE.ConeGeometry(28, 185, 16, 1, true));
  const sunDir = new THREE.Vector3(p.sunPos[0], p.sunPos[1], p.sunPos[2]).normalize();
  const beamPositions = [
    [s0.x + 12, 42, s0.z - 8],
    [s0.x - 45, 48, s0.z + 55],
    [95, 52, -45],
    [-85, 46, -15],
    [15, 50, 108],
  ];
  const upVec = new THREE.Vector3(0, 1, 0);
  const beamQuat = new THREE.Quaternion().setFromUnitVectors(upVec, sunDir);
  for (const [bx, by, bz] of beamPositions) {
    const beam = new THREE.Mesh(beamGeo, sunbeamMat);
    beam.position.set(bx, by, bz);
    beam.quaternion.copy(beamQuat);
    volumetricGroup.add(beam);
  }

  // Drifting low-altitude volumetric mist layers hugging valleys and horizon
  const mistGeo = trackGeo(new THREE.PlaneGeometry(520, 520));
  mistGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const mist = new THREE.Mesh(mistGeo, mistMat);
    mist.position.set((i - 1) * 95, 3.8 + i * 2.8, (i === 1 ? -40 : 40));
    volumetricGroup.add(mist);
  }
  group.add(volumetricGroup);

  const updateVolumetrics = (
    timeSec: number,
    volumetricEnabled: boolean,
    planarEnabled: boolean,
    aoEnabled: boolean,
    clearcoatIntensity: number,
  ) => {
    volumetricGroup.visible = volumetricEnabled;
    if (volumetricEnabled) {
      sunbeamMat.uniforms.uTime.value = timeSec;
      mistMat.uniforms.uTime.value = timeSec;
    }

    // Gentle animated water ripples
    waterNormalMap.offset.set(timeSec * 0.018, timeSec * 0.012);

    // Toggle real-time planar reflector visibility & water tint opacity
    for (const r of reflectorObjects) {
      r.visible = planarEnabled;
    }
    waterTintMat.opacity = !isSoftwareGl && planarEnabled ? 0.44 : 0.92;

    // Toggle ambient occlusion map intensity live
    const aoAmt = aoEnabled ? 0.85 : 0.0;
    for (const m of aoMaterials) {
      m.aoMapIntensity = aoAmt;
    }

    // Scale clearcoat finish live across glossy track surfaces
    const cc = Math.max(0, Math.min(1, clearcoatIntensity));
    roadMat.clearcoat = 0.22 * cc;
    curbMat.clearcoat = 0.34 * cc;
    roofMat.clearcoat = 0.82 * cc;
    pressGlassMat.clearcoat = THREE.MathUtils.lerp(0.25, 1.0, cc);
  };

  return {
    group,
    hdriTexture,
    startLights,
    reflectorObjects,
    volumetricGroup,
    updateVolumetrics,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
