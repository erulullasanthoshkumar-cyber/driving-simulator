import * as THREE from 'three';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { TrackId } from '../shared/types.ts';

export type ColorGradePreset = 'circuit' | 'cinematic' | 'vivid' | 'noir';

export interface VisualSettings {
  dof: boolean;
  volumetricFog: boolean;
  planarReflection: boolean;
  ambientOcclusion: boolean;
  clearcoatIntensity: number;
  colorGrade: ColorGradePreset;
}

export const DEFAULT_VISUAL_SETTINGS: VisualSettings = {
  dof: true,
  volumetricFog: true,
  planarReflection: true,
  ambientOcclusion: true,
  clearcoatIntensity: 1.0,
  colorGrade: 'circuit',
};

// Custom Film Colour Grading Shader (lift/gamma/gain, temperature/tint, vibrance, vignette)
const ColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    saturation: { value: 1.08 },
    contrast: { value: 1.06 },
    exposure: { value: 1.02 },
    lift: { value: new THREE.Vector3(0.0, 0.01, 0.02) }, // shadow tint
    gain: { value: new THREE.Vector3(1.03, 1.0, 0.96) }, // highlight tint
    vignetteStrength: { value: 0.24 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float saturation;
    uniform float contrast;
    uniform float exposure;
    uniform vec3 lift;
    uniform vec3 gain;
    uniform float vignetteStrength;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb * exposure;

      // Lift / Gain shadow-highlight color balance
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = col + lift * (1.0 - smoothstep(0.0, 0.6, lum));
      col = col * mix(vec3(1.0), gain, smoothstep(0.35, 1.0, lum));

      // Gentle S-curve contrast around mid-gray
      col = max(vec3(0.0), (col - 0.18) * contrast + 0.18);

      // Saturation / vibrance
      float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l2), col, saturation);

      // Subtle optical lens vignette
      vec2 centered = vUv - 0.5;
      float vig = smoothstep(0.86, 0.28, length(centered));
      col *= mix(1.0 - vignetteStrength, 1.0, vig);

      gl_FragColor = vec4(max(vec3(0.0), col), texel.a);
    }
  `,
};

export interface PostFxPipeline {
  composer: EffectComposer;
  bokehPass: BokehPass;
  gradePass: ShaderPass;
  setSize: (width: number, height: number) => void;
  setFocus: (distance: number, aperture: number, maxblur: number) => void;
  applyGrade: (preset: ColorGradePreset, trackId: TrackId) => void;
  setDofEnabled: (enabled: boolean) => void;
  render: () => void;
  dispose: () => void;
}

export function createPostFxPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
): PostFxPipeline {
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bokehPass = new BokehPass(scene, camera, {
    focus: 14.0,
    aperture: 0.00018,
    maxblur: 0.0045,
  });
  composer.addPass(bokehPass);

  const gradePass = new ShaderPass(ColorGradingShader);
  composer.addPass(gradePass);

  // OutputPass performs ACESFilmic tone mapping + linear->sRGB encoding once at end of chain
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const applyGrade = (preset: ColorGradePreset, trackId: TrackId) => {
    const u = gradePass.uniforms;
    if (preset === 'noir') {
      u.saturation.value = 0.08;
      u.contrast.value = 1.24;
      u.exposure.value = 1.04;
      u.lift.value.set(0.0, 0.0, 0.01);
      u.gain.value.set(1.02, 1.02, 1.04);
      u.vignetteStrength.value = 0.42;
      return;
    }
    if (preset === 'vivid') {
      u.saturation.value = 1.32;
      u.contrast.value = 1.12;
      u.exposure.value = 1.04;
      u.lift.value.set(-0.01, 0.005, 0.02);
      u.gain.value.set(1.05, 1.02, 0.96);
      u.vignetteStrength.value = 0.18;
      return;
    }
    if (preset === 'cinematic') {
      // Classic teal shadows / warm golden highlights
      u.saturation.value = 1.04;
      u.contrast.value = 1.15;
      u.exposure.value = 1.0;
      u.lift.value.set(-0.015, 0.018, 0.038);
      u.gain.value.set(1.08, 0.99, 0.89);
      u.vignetteStrength.value = 0.34;
      return;
    }

    // Track-matched 'circuit' broadcast colour grade
    if (trackId === 'canyon') {
      u.saturation.value = 1.14;
      u.contrast.value = 1.08;
      u.exposure.value = 1.02;
      u.lift.value.set(0.012, 0.0, -0.01);
      u.gain.value.set(1.06, 0.99, 0.9);
      u.vignetteStrength.value = 0.24;
    } else if (trackId === 'alpine') {
      u.saturation.value = 1.06;
      u.contrast.value = 1.09;
      u.exposure.value = 1.02;
      u.lift.value.set(-0.01, 0.008, 0.028);
      u.gain.value.set(0.99, 1.01, 1.04);
      u.vignetteStrength.value = 0.24;
    } else {
      u.saturation.value = 1.1;
      u.contrast.value = 1.07;
      u.exposure.value = 1.03;
      u.lift.value.set(-0.008, 0.01, 0.024);
      u.gain.value.set(1.04, 1.01, 0.95);
      u.vignetteStrength.value = 0.22;
    }
  };

  composer.setSize(width, height);
  applyGrade('circuit', 'coastal');

  return {
    composer,
    bokehPass,
    gradePass,
    setSize: (w, h) => {
      composer.setSize(w, h);
    },
    setFocus: (distance, aperture, maxblur) => {
      const bu = bokehPass.uniforms as Record<string, { value: number }>;
      if (bu.focus) bu.focus.value = distance;
      if (bu.aperture) bu.aperture.value = aperture;
      if (bu.maxblur) bu.maxblur.value = maxblur;
    },
    applyGrade,
    setDofEnabled: (enabled) => {
      bokehPass.enabled = enabled;
    },
    render: () => {
      composer.render();
    },
    dispose: () => {
      bokehPass.dispose();
      gradePass.dispose();
      outputPass.dispose();
      composer.dispose();
    },
  };
}
