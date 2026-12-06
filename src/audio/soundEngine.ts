/**
 * Synthesizes audio for the React village scene. The scene manager supplies engine, environment and interaction events.
 * Referenced by: App.tsx, sceneManager.ts.
 */
/**
 * Procedural Web Audio Synthesizer for Bangladesh Flood Rescue.
 * Generates gentle water ambience, speed-modulated boat engine hum,
 * rescue boarding chimes, shelter delivery fanfare, bump impacts, and UI feedback.
 * Starts strictly after user gesture and pauses cleanly on pause or hidden tab.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private sprayFilter: BiquadFilterNode | null = null;
  private exhaust: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private waterGain: GainNode | null = null;

  public muted = false;
  public volume = 0.7;
  private isPaused = true;

  public initOnUserGesture(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;
    this.masterGain.connect(this.ctx.destination);

    // 1. Continuous Outboard Boat Engine Oscillator (low-pass filtered sawtooth)
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    this.exhaust = filter;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.setPeriodicWave(
      this.ctx.createPeriodicWave(
        new Float32Array(9),
        new Float32Array([0, 1, 0.35, 0.19, 0.4, 0.13, 0.1, 0.16, 0.04]),
      ),
    );
    this.engineOsc.frequency.value = 48;

    this.engineOsc.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);
    this.engineOsc.start();

    // 2. Gentle River Water Ambience (filtered pink/white noise buffer)
    const bufferSize = this.ctx.sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    let b0 = 0,
      b1 = 0,
      b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      output[i] = (b0 + b1 + b2) * 0.25;
    }

    const noiseNode = this.ctx.createBufferSource();
    noiseNode.buffer = noiseBuffer;
    noiseNode.loop = true;

    const waterFilter = this.ctx.createBiquadFilter();
    waterFilter.type = 'bandpass';
    waterFilter.frequency.value = 420;
    waterFilter.Q.value = 0.7;
    this.sprayFilter = waterFilter;

    this.waterGain = this.ctx.createGain();
    this.waterGain.gain.value = 0;

    noiseNode.connect(waterFilter);
    waterFilter.connect(this.waterGain);
    this.waterGain.connect(this.masterGain);
    noiseNode.start();
  }

  public setSettings(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
  }

  public setGameplayActive(active: boolean): void {
    this.isPaused = !active;
    if (!this.ctx || !this.engineGain || !this.waterGain) return;

    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.05);
      this.waterGain.gain.setTargetAtTime(0, now, 0.08);
    } else {
      this.waterGain.gain.setTargetAtTime(0.08, now, 0.15);
    }
  }

  public updateEngineSound(speed: number, maxSpeed: number): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain || this.isPaused) return;
    const ratio = Math.min(1, Math.abs(speed) / Math.max(1, maxSpeed));
    const now = this.ctx.currentTime;
    this.engineOsc.frequency.setTargetAtTime(31 + ratio * 69 + Math.sin(now * 11) * 0.65, now, 0.12);
    this.exhaust?.frequency.setTargetAtTime(190 + ratio * 540, now, 0.15);
    this.sprayFilter?.frequency.setTargetAtTime(360 + ratio * 1500, now, 0.25);
    this.waterGain?.gain.setTargetAtTime(0.08 + ratio * 0.24, now, 0.2);
    this.engineGain.gain.setTargetAtTime(0.035 + ratio * 0.085, now, 0.06);
  }

  public playUiClick(): void {
    this.initOnUserGesture();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.05);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playRescueChime(): void {
    this.initOnUserGesture();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const notes = [523.25, 659.25, 783.99]; // C5 - E5 - G5 warm ascending triad
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = this.ctx.currentTime + idx * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.2, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  }

  public playDeliveryFanfare(): void {
    this.initOnUserGesture();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 - E5 - G5 - C6
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = this.ctx.currentTime + idx * 0.09;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.24, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.36);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.38);
    });
  }

  public playCollisionBump(): void {
    this.playCollisionEvent({
      category: 'solid',
      impactSpeed: 5.0,
      severity: 0.45,
      damageDealt: 6,
      targetId: 'default',
    });
  }

  public playCollisionEvent(event: {
    category: 'solid' | 'floating_debris' | 'soft_vegetation' | 'breakable_prop';
    severity: number;
    impactSpeed?: number;
    damageDealt?: number;
    targetId?: string;
    brokeProp?: boolean;
  }): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const sev = Math.max(0.08, Math.min(1.0, event.severity));

    if (event.category === 'soft_vegetation') {
      // Gentle water-hyacinth foliage rustle
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(150, now + 0.12);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.14);
      return;
    }

    if (event.category === 'breakable_prop' && event.brokeProp) {
      // Crisp double bamboo/wood snap sound
      [0, 0.045].forEach((offset, i) => {
        if (!this.ctx || !this.masterGain) return;
        const t0 = now + offset;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(i === 0 ? 310 : 230, t0);
        osc.frequency.exponentialRampToValueAtTime(68, t0 + 0.09);
        gain.gain.setValueAtTime(0.18, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.11);
      });
      return;
    }

    if (event.category === 'floating_debris') {
      // Hollow timber log / crate thud scaled by impact severity
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(145 + sev * 35, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.13);
      gain.gain.setValueAtTime(0.08 + sev * 0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.15);
      return;
    }

    // Solid structure impact: soft low thump for gentle docking vs heavy hull thud for hard hit
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = sev > 0.35 ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(95 + sev * 55, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.11 + sev * 0.08);
    gain.gain.setValueAtTime(0.07 + sev * 0.25, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12 + sev * 0.09);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14 + sev * 0.09);
  }
}

export const soundEngine = new SoundEngine();
