/**
 * 零外部音频文件的 Web Audio 轻量合成引擎：
 * - 柔和呼噜声（摸头）
 * - 轻脆冒泡/吃小鱼干音效
 * - 清脆风铃（番茄钟完成、喝水提醒、里程碑解锁）
 * - 极简雨声/暖白噪音（配合番茄钟专注模式）
 */

export class PetSoundEngine {
  private ctx: AudioContext | null = null;
  private sfxEnabled = true;
  private noiseEnabled = false;
  private noiseNode: AudioBufferSourceNode | null = null;
  private noiseGain: GainNode | null = null;
  private lastKeySfxAt = 0;

  public setSfxEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
  }

  public isSfxEnabled(): boolean {
    return this.sfxEnabled;
  }

  public isNoiseEnabled(): boolean {
    return this.noiseEnabled;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** 摸头时的轻柔呼噜 + 暖音 */
  public playPurr(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(142, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(106, now + 0.42);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(24, now);
    lfoGain.gain.setValueAtTime(0.025, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);

    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);
    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.48);
    lfo.stop(now + 0.48);
  }

  /** 戳身体/轻互动啵一声 */
  public playPop(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.07);

    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** 吃小鱼干时的两声软萌吧唧 */
  public playEat(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    [0, 0.16, 0.32].forEach((offset, idx) => {
      const now = ctx.currentTime + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340 + idx * 70, now);
      osc.frequency.exponentialRampToValueAtTime(520 + idx * 60, now + 0.08);

      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    });
  }

  /** 清脆风铃（番茄钟结束、喝水提醒、里程碑） */
  public playChime(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = [659.25, 880, 1046.5];

    notes.forEach((freq, i) => {
      const now = ctx.currentTime + i * 0.11;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.065, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.48);
    });
  }

  /** 极轻微的敲击机械轴反馈（限频避免刺耳） */
  public playSoftKey(): void {
    if (!this.sfxEnabled) return;
    const ts = performance.now();
    if (ts - this.lastKeySfxAt < 65) return;
    this.lastKeySfxAt = ts;

    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220 + Math.random() * 80, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.025);

    gain.gain.setValueAtTime(0.018, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.03);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  /** 切换暖雨白噪音（棕色滤波噪声，听感柔和不刺耳） */
  public toggleWhiteNoise(force?: boolean): boolean {
    const next = force ?? !this.noiseEnabled;
    if (next === this.noiseEnabled) return this.noiseEnabled;

    if (next) {
      const ctx = this.ensureContext();
      if (!ctx) return false;

      const sampleRate = ctx.sampleRate;
      const bufferSize = sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
      const data = buffer.getChannelData(0);

      // 柔化粉/棕噪声，模拟轻柔细雨声
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.035 * white) / 1.035;
        data[i] = lastOut * 2.4;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 680;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.08, ctx.currentTime + 0.6);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start();

      this.noiseNode = source;
      this.noiseGain = gain;
      this.noiseEnabled = true;
    } else {
      this.stopWhiteNoise();
    }

    return this.noiseEnabled;
  }

  public stopWhiteNoise(): void {
    if (this.noiseGain && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        this.noiseGain.gain.cancelScheduledValues(now);
        this.noiseGain.gain.linearRampToValueAtTime(0.0001, now + 0.25);
      } catch {
        // ignore
      }
    }
    const node = this.noiseNode;
    this.noiseNode = null;
    this.noiseGain = null;
    this.noiseEnabled = false;
    if (node) {
      window.setTimeout(() => {
        try {
          node.stop();
          node.disconnect();
        } catch {
          // ignore
        }
      }, 280);
    }
  }
}
