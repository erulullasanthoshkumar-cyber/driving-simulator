export class NeonAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private roadGain: GainNode | null = null;
  private roadFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private cityGain: GainNode | null = null;

  private muted = false;
  private masterVol = 0.8;
  private engineVol = 0.7;
  private ambienceVol = 0.65;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.masterVol;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Engine synth (dual detuned oscillators through resonant lowpass)
      const engGain = ctx.createGain();
      engGain.gain.value = 0.0;
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 340;
      engFilter.Q.value = 2.4;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 65;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 130;

      osc1.connect(engFilter);
      osc2.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(master);
      osc1.start();
      osc2.start();

      this.engineGain = engGain;
      this.engineFilter = engFilter;
      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;

      // Shared white noise buffer for rain, wet tire spray & nitro jet
      const bufLen = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Wet tire / road hiss
      const roadSrc = ctx.createBufferSource();
      roadSrc.buffer = noiseBuf;
      roadSrc.loop = true;
      const roadFilter = ctx.createBiquadFilter();
      roadFilter.type = 'bandpass';
      roadFilter.frequency.value = 620;
      roadFilter.Q.value = 0.6;
      const roadGain = ctx.createGain();
      roadGain.gain.value = 0;
      roadSrc.connect(roadFilter);
      roadFilter.connect(roadGain);
      roadGain.connect(master);
      roadSrc.start();
      this.roadFilter = roadFilter;
      this.roadGain = roadGain;

      // Continuous rain ambience
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'highpass';
      rainFilter.frequency.value = 1850;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0.045 * this.ambienceVol;
      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(master);
      rainSrc.start();
      this.rainGain = rainGain;

      // Subtle night city low hum drone
      const cityOsc = ctx.createOscillator();
      cityOsc.type = 'sine';
      cityOsc.frequency.value = 58;
      const cityGain = ctx.createGain();
      cityGain.gain.value = 0.03 * this.ambienceVol;
      cityOsc.connect(cityGain);
      cityGain.connect(master);
      cityOsc.start();
      this.cityGain = cityGain;

      // Nitro jet surge
      const nitroSrc = ctx.createBufferSource();
      nitroSrc.buffer = noiseBuf;
      nitroSrc.loop = true;
      const nitroFilter = ctx.createBiquadFilter();
      nitroFilter.type = 'bandpass';
      nitroFilter.frequency.value = 1200;
      nitroFilter.Q.value = 1.4;
      const nitroGain = ctx.createGain();
      nitroGain.gain.value = 0;
      nitroSrc.connect(nitroFilter);
      nitroFilter.connect(nitroGain);
      nitroGain.connect(master);
      nitroSrc.start();
      this.nitroGain = nitroGain;
    } catch {
      // AudioContext blocked or unsupported
    }
  }

  setVolumes(muted: boolean, master: number, engine: number, ambience: number): void {
    this.muted = muted;
    this.masterVol = master;
    this.engineVol = engine;
    this.ambienceVol = ambience;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(muted ? 0 : master, now, 0.04);
    if (this.rainGain) this.rainGain.gain.setTargetAtTime(0.055 * ambience, now, 0.06);
    if (this.cityGain) this.cityGain.gain.setTargetAtTime(0.032 * ambience, now, 0.06);
  }

  update(params: {
    active: boolean;
    speedKmh: number;
    rpmRatio: number;
    nitroActive: boolean;
  }): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    const speedNorm = Math.min(1, params.speedKmh / 210);

    if (!params.active) {
      this.engineGain.gain.setTargetAtTime(0.015 * this.engineVol, now, 0.12);
      this.engineOsc1.frequency.setTargetAtTime(52, now, 0.12);
      this.engineOsc2.frequency.setTargetAtTime(104, now, 0.12);
      this.roadGain?.gain.setTargetAtTime(0.008 * this.ambienceVol, now, 0.15);
      this.nitroGain?.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const baseFreq = 58 + params.rpmRatio * 145 + (params.nitroActive ? 28 : 0);
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.045);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.045);
    this.engineFilter.frequency.setTargetAtTime(
      280 + params.rpmRatio * 980 + (params.nitroActive ? 450 : 0),
      now,
      0.05,
    );
    this.engineGain.gain.setTargetAtTime(
      (0.075 + speedNorm * 0.065) * this.engineVol,
      now,
      0.06,
    );

    if (this.roadGain && this.roadFilter) {
      this.roadGain.gain.setTargetAtTime((0.02 + speedNorm * 0.095) * this.ambienceVol, now, 0.08);
      this.roadFilter.frequency.setTargetAtTime(420 + speedNorm * 1100, now, 0.08);
    }

    if (this.nitroGain) {
      this.nitroGain.gain.setTargetAtTime(
        params.nitroActive ? 0.14 * this.engineVol : 0,
        now,
        0.05,
      );
    }
  }

  playImpact(major: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Low thud punch
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(major ? 140 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(major ? 28 : 55, now + (major ? 0.42 : 0.16));
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(major ? 0.42 : 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (major ? 0.48 : 0.18));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (major ? 0.5 : 0.2));

    // Metallic crunch burst
    const len = Math.floor(this.ctx.sampleRate * (major ? 0.5 : 0.18));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, major ? 1.4 : 2.2);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = major ? 950 : 1650;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(major ? 0.36 : 0.14, now);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(this.masterGain);
    noise.start(now);
  }

  playNitroIgnite(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16 * this.engineVol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
