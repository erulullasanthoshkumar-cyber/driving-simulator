// Procedural Web Audio synthesizer for Apex Circuit (zero external audio files)
export class RaceAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private driftNoise: AudioBufferSourceNode | null = null;
  private driftFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private muted = false;
  private unlocked = false;

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;
    this.unlocked = true;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.42;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Continuous dual-oscillator engine synth
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;
    filter.Q.value = 2.5;

    const engGain = ctx.createGain();
    engGain.gain.value = 0;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 72;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 144;

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(engGain);
    engGain.connect(master);

    osc1.start();
    osc2.start();

    this.engineOsc = osc1;
    this.engineOsc2 = osc2;
    this.engineFilter = filter;
    this.engineGain = engGain;

    // White noise buffer for tire screech & nitro jet
    const bufLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const driftSrc = ctx.createBufferSource();
    driftSrc.buffer = noiseBuf;
    driftSrc.loop = true;
    const driftFilter = ctx.createBiquadFilter();
    driftFilter.type = 'bandpass';
    driftFilter.frequency.value = 1450;
    driftFilter.Q.value = 4.2;
    const driftGain = ctx.createGain();
    driftGain.gain.value = 0;
    driftSrc.connect(driftFilter);
    driftFilter.connect(driftGain);
    driftGain.connect(master);
    driftSrc.start();

    this.driftNoise = driftSrc;
    this.driftFilter = driftFilter;
    this.driftGain = driftGain;

    const nitroSrc = ctx.createBufferSource();
    nitroSrc.buffer = noiseBuf;
    nitroSrc.loop = true;
    const nitroFilter = ctx.createBiquadFilter();
    nitroFilter.type = 'bandpass';
    nitroFilter.frequency.value = 520;
    nitroFilter.Q.value = 0.9;
    const nitroGain = ctx.createGain();
    nitroGain.gain.value = 0;
    nitroSrc.connect(nitroFilter);
    nitroFilter.connect(nitroGain);
    nitroGain.connect(master);
    nitroSrc.start();

    this.nitroGain = nitroGain;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  updateContinuous(
    active: boolean,
    speedNorm: number, // 0..1.4
    drifting: boolean,
    nitroActive: boolean,
    offroad: boolean,
  ): void {
    if (!this.ctx || !this.engineOsc || !this.engineOsc2 || !this.engineGain || !this.engineFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.driftGain?.gain.setTargetAtTime(0, now, 0.06);
      this.nitroGain?.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    // Virtual 5-speed gear curve for satisfying RPM sweeps
    const clamped = Math.max(0, Math.min(1.4, speedNorm));
    const gear = Math.min(5, Math.floor(clamped * 4.2) + 1);
    const gearFloor = (gear - 1) / 4.2;
    const rpmFrac = Math.max(0, Math.min(1, (clamped - gearFloor) * 4.2));
    const baseFreq = 58 + rpmFrac * 96 + gear * 11 + (nitroActive ? 28 : 0);

    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.045);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.99, now, 0.045);
    this.engineFilter.frequency.setTargetAtTime(
      260 + rpmFrac * 620 + (nitroActive ? 450 : 0),
      now,
      0.05,
    );
    this.engineGain.gain.setTargetAtTime(0.085 + clamped * 0.09, now, 0.05);

    if (this.driftGain && this.driftFilter) {
      const screech = drifting ? 0.11 : offroad && clamped > 0.15 ? 0.06 : 0;
      this.driftFilter.frequency.setTargetAtTime(offroad ? 420 : 1480, now, 0.05);
      this.driftGain.gain.setTargetAtTime(screech, now, 0.04);
    }

    if (this.nitroGain) {
      this.nitroGain.gain.setTargetAtTime(nitroActive ? 0.18 : 0, now, 0.05);
    }
  }

  playCountdownBeep(go: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = go ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(go ? 880 : 440, now);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (go ? 0.42 : 0.2));
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (go ? 0.45 : 0.22));
  }

  playCollision(intensity: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    const power = Math.max(0.15, Math.min(1, intensity));
    osc.frequency.setValueAtTime(140 + power * 60, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    gain.gain.setValueAtTime(0.32 * power, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playBoostPad(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.26);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  playLapChime(isFinal: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = isFinal ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      const t = now + idx * 0.08;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.2, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.28);
    });
  }

  playFinishFanfare(won: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = won
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [440, 523.25, 659.25];
    chord.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      const t = now + idx * 0.095;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }

  dispose(): void {
    try {
      this.engineOsc?.stop();
      this.engineOsc2?.stop();
      this.driftNoise?.stop();
      this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
