class SoundEffectsService {
  private ctx: AudioContext | null = null;
  private activeMasterGains: Set<GainNode> = new Set();
  private noiseBuffer: AudioBuffer | null = null;

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  }

  private getContext(): AudioContext | null {
    if (!this.isSupported()) return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Ignora erro caso ainda não haja gesto do usuário
      });
    }

    return this.ctx;
  }

  public unlock(): void {
    this.getContext();
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }

    // Buffer de 3 segundos com ruído rosa aproximado para som de estádio mais quente
    const length = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;

    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      data[i] = Math.max(-1, Math.min(1, pink));
    }

    this.noiseBuffer = buffer;
    return buffer;
  }

  public stopAll(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.activeMasterGains.forEach((gainNode) => {
      try {
        gainNode.gain.cancelScheduledValues(now);
        gainNode.gain.setValueAtTime(gainNode.gain.value, now);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
      } catch {
        // Ignora nós já encerrados
      }
    });
    this.activeMasterGains.clear();
  }

  private scheduleDrumHit(
    ctx: AudioContext,
    destination: AudioNode,
    time: number,
    intensity: number,
    isAccent = false
  ): void {
    // Corpo grave/médio do tambor (caixa / surdo)
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = isAccent ? 'triangle' : 'sine';

    const startFreq = isAccent ? 145 : 195 + Math.random() * 25;
    const endFreq = isAccent ? 52 : 95;
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(endFreq, time + (isAccent ? 0.22 : 0.08));

    oscGain.gain.setValueAtTime(0.0001, time);
    oscGain.gain.linearRampToValueAtTime(intensity * (isAccent ? 0.85 : 0.45), time + 0.005);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, time + (isAccent ? 0.28 : 0.11));

    osc.connect(oscGain);
    oscGain.connect(destination);
    osc.start(time);
    osc.stop(time + (isAccent ? 0.3 : 0.12));

    // Esteira da caixa (ruído filtrado curto)
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isAccent ? 1800 : 2400, time);
    filter.Q.setValueAtTime(1.1, time);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, time);
    noiseGain.gain.linearRampToValueAtTime(intensity * (isAccent ? 0.55 : 0.32), time + 0.003);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, time + (isAccent ? 0.22 : 0.075));

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(destination);
    noise.start(time, Math.random() * 1.5, isAccent ? 0.25 : 0.09);
  }

  private scheduleDrumRoll(ctx: AudioContext, destination: AudioNode, startTime: number): void {
    // Rufar crescente durante ~0.95s culminando em impacto forte
    let offset = 0;
    const totalRollDuration = 0.92;
    let step = 0.085;
    let index = 0;

    while (offset < totalRollDuration) {
      const progress = offset / totalRollDuration;
      const hitGain = 0.25 + progress * 0.65;
      this.scheduleDrumHit(ctx, destination, startTime + offset, hitGain, false);

      // Aceleração leve no rufar
      step = Math.max(0.042, 0.085 - progress * 0.038);
      offset += step + (index % 2 === 0 ? 0.004 : -0.003);
      index += 1;
    }

    // Batida final forte sincronizada com a explosão da torcida
    this.scheduleDrumHit(ctx, destination, startTime + totalRollDuration, 1.0, true);
  }

  private scheduleCrowdRoarAndApplause(
    ctx: AudioContext,
    destination: AudioNode,
    startTime: number
  ): void {
    const duration = 4.2;
    const buffer = this.getNoiseBuffer(ctx);

    // Camada 1: Rugido contínuo da arquibancada (grito de gol coletivo)
    const roarSrc = ctx.createBufferSource();
    roarSrc.buffer = buffer;
    roarSrc.loop = true;

    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'bandpass';
    roarFilter.frequency.setValueAtTime(620, startTime);
    roarFilter.frequency.linearRampToValueAtTime(1050, startTime + 0.8);
    roarFilter.frequency.linearRampToValueAtTime(720, startTime + duration);
    roarFilter.Q.setValueAtTime(0.65, startTime);

    const roarGain = ctx.createGain();
    roarGain.gain.setValueAtTime(0.0001, startTime);
    roarGain.gain.linearRampToValueAtTime(0.45, startTime + 0.35);
    roarGain.gain.setValueAtTime(0.42, startTime + 1.8);
    roarGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    roarSrc.connect(roarFilter);
    roarFilter.connect(roarGain);
    roarGain.connect(destination);
    roarSrc.start(startTime);
    roarSrc.stop(startTime + duration + 0.05);

    // Camada 2: Brilho agudo de palmas contínuas
    const clapBedSrc = ctx.createBufferSource();
    clapBedSrc.buffer = buffer;
    clapBedSrc.loop = true;

    const clapBedFilter = ctx.createBiquadFilter();
    clapBedFilter.type = 'highpass';
    clapBedFilter.frequency.setValueAtTime(1350, startTime);

    const clapBedGain = ctx.createGain();
    clapBedGain.gain.setValueAtTime(0.0001, startTime);
    clapBedGain.gain.linearRampToValueAtTime(0.24, startTime + 0.5);
    clapBedGain.gain.setValueAtTime(0.22, startTime + 2.1);
    clapBedGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    clapBedSrc.connect(clapBedFilter);
    clapBedFilter.connect(clapBedGain);
    clapBedGain.connect(destination);
    clapBedSrc.start(startTime + 0.1, 0.7);
    clapBedSrc.stop(startTime + duration + 0.05);

    // Camada 3: Micro-estalos individuais simulando milhares de aplausos
    const clapCount = 52;
    for (let i = 0; i < clapCount; i++) {
      const progress = i / clapCount;
      const clapTime = startTime + 0.18 + progress * 3.1 + (Math.random() * 0.08 - 0.04);
      const clapLen = 0.028 + Math.random() * 0.025;

      const clapSrc = ctx.createBufferSource();
      clapSrc.buffer = buffer;

      const clapFilter = ctx.createBiquadFilter();
      clapFilter.type = 'bandpass';
      clapFilter.frequency.setValueAtTime(1250 + Math.random() * 1400, clapTime);
      clapFilter.Q.setValueAtTime(1.5, clapTime);

      const envelope =
        progress < 0.2 ? progress / 0.2 : progress > 0.7 ? (1 - progress) / 0.3 : 1;
      const peak = (0.14 + Math.random() * 0.16) * Math.max(0.15, envelope);

      const clapGain = ctx.createGain();
      clapGain.gain.setValueAtTime(0.0001, clapTime);
      clapGain.gain.linearRampToValueAtTime(peak, clapTime + 0.004);
      clapGain.gain.exponentialRampToValueAtTime(0.0001, clapTime + clapLen);

      clapSrc.connect(clapFilter);
      clapFilter.connect(clapGain);

      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(Math.random() * 1.6 - 0.8, clapTime);
        clapGain.connect(panner);
        panner.connect(destination);
      } else {
        clapGain.connect(destination);
      }

      clapSrc.start(clapTime, Math.random() * 2.0, clapLen + 0.01);
    }
  }

  public playGoalCelebration(volume = 0.9): void {
    const ctx = this.getContext();
    if (!ctx || volume <= 0) return;

    const trigger = () => {
      if (ctx.state === 'closed') return;
      const now = ctx.currentTime + 0.02;
      const masterGain = ctx.createGain();
      // Nível equilibrado (~45% do volume principal) para não encobrir a voz do narrador
      const targetLevel = Math.min(0.65, Math.max(0.05, volume * 0.48));
      masterGain.gain.setValueAtTime(targetLevel, now);
      masterGain.connect(ctx.destination);

      this.activeMasterGains.add(masterGain);

      this.scheduleDrumRoll(ctx, masterGain, now);
      this.scheduleCrowdRoarAndApplause(ctx, masterGain, now + 0.25);

      window.setTimeout(() => {
        this.activeMasterGains.delete(masterGain);
      }, 4800);
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(trigger)
        .catch(() => {
          // Navegador bloqueou áudio até interação explícita
        });
      return;
    }

    trigger();
  }
}

export const soundEffectsService = new SoundEffectsService();
