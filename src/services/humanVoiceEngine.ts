import {
  ActiveVoiceEngineId,
  AssetCheckDetail,
  CommentaryFrequency,
  EngineGenerationState,
  EngineInitState,
  EnginePlaybackState,
  GeminiTtsModelId,
  GeminiVoiceName,
  KOKORO_MODEL_INFO,
  KokoroVoiceId,
  ModelDownloadProgress,
  NarrationEmotionProfile,
  NarratorSettings,
  PIPER_VOICES,
  PiperVoiceId,
  SpeechStatus,
  VoiceDiagnosticsSnapshot,
  VoiceEngineMode,
} from '../types/narragol';
import { kokoroWebEngine } from './kokoroWebEngine';
import { piperWebEngine } from './piperWebEngine';
import {
  buildGeminiStyleDirection,
  getSpeechPaceFactor,
  prepareTextForGeminiTts,
  prepareTextForSpeech,
  segmentNarrationBlocks,
} from './voiceDirection';

export type NarrationPriority = 0 | 1 | 2 | 3;

export interface VoiceSpeakRequest {
  text: string;
  emotionProfile: NarrationEmotionProfile;
  priority: NarrationPriority;
  settings: NarratorSettings;
  forceEngine?:
    | 'gemini-flash-tts'
    | 'gemini-flash-lite-tts'
    | 'kokoro-local'
    | 'piper-local'
    | 'android-offline-tts';
  forceGeminiVoiceName?: GeminiVoiceName;
  forceKokoroVoiceId?: KokoroVoiceId;
  forcePiperVoiceId?: PiperVoiceId;
  bypassCooldown?: boolean;
  onComplete?: (result: VoicePlaybackMetrics) => void;
}

export interface VoicePlaybackMetrics {
  engineUsed: ActiveVoiceEngineId;
  geminiModel?: GeminiTtsModelId;
  geminiVoiceName?: GeminiVoiceName;
  kokoroVoiceId?: KokoroVoiceId;
  piperVoiceId?: PiperVoiceId;
  latencyMs: number;
  audioDurationMs: number;
  streamed?: boolean;
  fromCache: boolean;
  fallbackNotice?: string;
}

interface QueuedNarration extends VoiceSpeakRequest {
  id: number;
  createdAt: number;
}

interface CachedAudioEntry {
  key: string;
  blocksWavBuffers: Array<{ wavBuffer: ArrayBuffer; pauseAfterMs: number; durationMs: number }>;
  totalDurationMs: number;
  engineUsed: Exclude<ActiveVoiceEngineId, 'idle' | 'android-offline-tts'>;
  geminiModel?: GeminiTtsModelId;
  geminiVoiceName?: GeminiVoiceName;
  kokoroVoiceId?: KokoroVoiceId;
  piperVoiceId?: PiperVoiceId;
}

interface TtsStatusResponse {
  configured: boolean;
  freeTierQuota?: {
    usedToday: number;
    softLimitPerDay: number;
    freeTierDailyPerModelLimit?: number;
    quotaExceeded: boolean;
    lastUpstreamError: string | null;
    models?: Partial<
      Record<
        GeminiTtsModelId,
        {
          usedToday: number;
          quotaExceeded: boolean;
          retryAfterSec?: number;
        }
      >
    >;
  };
}

type StatusListener = (status: SpeechStatus) => void;

const FREQUENCY_GAP_MS: Record<CommentaryFrequency, number> = {
  baixa: 5200,
  media: 2800,
  alta: 1100,
};

const MAX_CACHE_ITEMS = 40;

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function pcm16BytesToFloat32(bytes: Uint8Array): Float32Array<ArrayBuffer> {
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

function wrapPcm16BytesToWav(pcmBytes: Uint8Array, sampleRate: number): ArrayBuffer {
  const headerLength = 44;
  const totalLen = pcmBytes.byteLength + headerLength;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);

  view.setUint32(0, 0x46464952, true); // "RIFF"
  view.setUint32(4, totalLen - 8, true);
  view.setUint32(8, 0x45564157, true); // "WAVE"
  view.setUint32(12, 0x20746d66, true); // "fmt "
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x61746164, true); // "data"
  view.setUint32(40, pcmBytes.byteLength, true);
  out.set(pcmBytes, headerLength);

  return out.buffer;
}

class HumanVoiceEngine {
  private audioCtx: AudioContext | null = null;
  private compressorNode: DynamicsCompressorNode | null = null;
  private activeGainNode: GainNode | null = null;
  private activeSources: Set<AudioBufferSourceNode> = new Set();
  private activeAbortController: AbortController | null = null;

  private voices: SpeechSynthesisVoice[] = [];
  private geminiConfigured = false;
  private geminiQuotaExceeded = false;
  private geminiUsedToday = 0;
  private geminiSoftLimitPerDay = 250;
  private geminiFreeTierDailyPerModelLimit = 10;
  private geminiModelCooldownUntil: Record<GeminiTtsModelId, number> = {
    'gemini-3.8-flash-tts': 0,
    'gemini-3.8-flash-lite-tts': 0,
  };

  private kokoroModelCached = false;
  private downloadedKokoroVoices: KokoroVoiceId[] = [];
  private downloadedPiperVoices: PiperVoiceId[] = [];
  private runtimeCached = false;

  private downloadingTargetId: string | null = null;
  private downloadProgress: ModelDownloadProgress | null = null;

  private isMuted = false;
  private isSpeaking = false;
  private isGeneratingAudio = false;
  private activeEngine: ActiveVoiceEngineId = 'idle';
  private activeGeminiModel: GeminiTtsModelId | null = null;
  private activeGeminiVoiceName: GeminiVoiceName | null = null;
  private activeKokoroVoiceId: KokoroVoiceId | null = null;
  private activePiperVoiceId: PiperVoiceId | null = null;

  private lastLatencyMs: number | null = null;
  private lastAudioDurationMs: number | null = null;
  private lastNotice: string | null = null;
  private lastError: string | null = null;
  private lastErrorPhase: string | null = null;
  private lastTextSpoken: string | null = null;
  private lastGenerationMs: number | null = null;
  private lastSampleRateHz: number | null = null;

  private initState: EngineInitState = 'idle';
  private generationState: EngineGenerationState = 'idle';
  private playbackState: EnginePlaybackState = 'idle';
  private selectedModeSnapshot: VoiceEngineMode = 'auto';
  private selectedVoiceSnapshot = 'Charon / pm_alex';
  private loadedModelLabel = 'Nenhum modelo neural carregado na RAM';
  private kokoroIntegrityOk = false;
  private piperIntegrityOk = false;
  private kokoroAssets: AssetCheckDetail[] = [];
  private piperAssets: AssetCheckDetail[] = [];
  private backgroundAudioReady = false;

  private lastNarrationRequest: VoiceSpeakRequest | null = null;
  private currentHtmlAudio: HTMLAudioElement | null = null;
  private activePlaybackAborters: Set<() => void> = new Set();
  private statusInitializedPromise: Promise<void> | null = null;

  private queue: QueuedNarration[] = [];
  private isProcessingQueue = false;
  private currentItemPriority: NarrationPriority = 0;
  private currentPlaybackSession = 0;
  private nextRequestId = 1;
  private lastCompletedAt = 0;
  private recentTexts: string[] = [];

  private audioCache: Map<string, CachedAudioEntry> = new Map();
  private listeners: Set<StatusListener> = new Set();
  private initialized = false;

  constructor() {
    this.init();
  }

  private init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    if (this.isOfflineTtsSupported()) {
      const refreshVoices = () => {
        try {
          this.voices = window.speechSynthesis.getVoices() || [];
          this.notify();
        } catch {
          this.voices = [];
        }
      };
      refreshVoices();
      if ('onvoiceschanged' in window.speechSynthesis) {
        window.speechSynthesis.onvoiceschanged = refreshVoices;
      }
    }

    this.setupMediaSession();
    this.statusInitializedPromise = this.refreshServerGeminiStatus();
    void this.refreshLocalModelsState();
  }

  private setupMediaSession(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      this.backgroundAudioReady = false;
      return;
    }
    this.backgroundAudioReady = true;
    try {
      navigator.mediaSession.setActionHandler('stop', () => {
        this.stopAll();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        this.stopAll();
      });
      navigator.mediaSession.setActionHandler('play', () => {
        this.unlockAudio();
        this.repeatLastNarration();
      });
    } catch {
      // Alguns navegadores restringem handlers específicos de MediaSession
    }
  }

  private updateMediaSessionMetadata(title: string, engineLabel: string, playing: boolean): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title,
          artist: 'NarraGol AI',
          album: engineLabel,
        });
      }
      navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
    } catch {
      // Ignora limitações de ambiente sem MediaMetadata
    }
  }

  private isGeminiModelLimited(model: GeminiTtsModelId): boolean {
    if (this.geminiUsedToday >= this.geminiSoftLimitPerDay) return true;
    return Date.now() < (this.geminiModelCooldownUntil[model] || 0);
  }

  private syncCombinedGeminiQuotaFlag(): void {
    this.geminiQuotaExceeded =
      this.isGeminiModelLimited('gemini-3.8-flash-tts') &&
      this.isGeminiModelLimited('gemini-3.8-flash-lite-tts');
  }

  public async refreshServerGeminiStatus(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      const resp = await fetch('/api/tts/status');
      if (!resp.ok) return;
      const data = (await resp.json()) as TtsStatusResponse;
      this.geminiConfigured = Boolean(data.configured);
      if (data.freeTierQuota) {
        this.geminiUsedToday = data.freeTierQuota.usedToday || 0;
        this.geminiSoftLimitPerDay = data.freeTierQuota.softLimitPerDay || 250;
        this.geminiFreeTierDailyPerModelLimit =
          data.freeTierQuota.freeTierDailyPerModelLimit || 10;
        const modelsQuota = data.freeTierQuota.models;
        if (modelsQuota) {
          const now = Date.now();
          (['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'] as GeminiTtsModelId[]).forEach(
            (m) => {
              const info = modelsQuota[m];
              if (info?.quotaExceeded) {
                const retryMs = Math.max(15, info.retryAfterSec || 60) * 1000;
                this.geminiModelCooldownUntil[m] = Math.max(
                  this.geminiModelCooldownUntil[m],
                  now + retryMs
                );
              } else if (info && !info.quotaExceeded) {
                this.geminiModelCooldownUntil[m] = 0;
              }
            }
          );
          this.syncCombinedGeminiQuotaFlag();
        } else {
          this.geminiQuotaExceeded = Boolean(data.freeTierQuota.quotaExceeded);
        }
      }
      this.notify();
    } catch {
      this.geminiConfigured = false;
      this.notify();
    }
  }

  public async refreshLocalModelsState(
    kokoroVoiceId: KokoroVoiceId = 'pm_alex',
    piperVoiceId: PiperVoiceId = 'pt_BR-cadu-medium'
  ): Promise<void> {
    try {
      const [kokoroInspect, piperInspect, kokoroVoices, piperVoices] = await Promise.all([
        kokoroWebEngine.inspectAssets(kokoroVoiceId),
        piperWebEngine.inspectAssets(piperVoiceId),
        kokoroWebEngine.getStoredVoiceIds(),
        piperWebEngine.getStoredVoiceIds(),
      ]);

      const kokoroModelAsset = kokoroInspect.assets.find((a) =>
        a.name.startsWith('model_quantized.onnx')
      );
      const kokoroTokAsset = kokoroInspect.assets.find((a) =>
        a.name.startsWith('tokenizer.json')
      );
      const wasmAsset = kokoroInspect.assets.find((a) =>
        a.name.startsWith('piper_phonemize.wasm')
      );
      const dataAsset = kokoroInspect.assets.find((a) =>
        a.name.startsWith('piper_phonemize.data')
      );

      this.kokoroAssets = kokoroInspect.assets;
      this.piperAssets = piperInspect.assets;
      this.kokoroIntegrityOk = kokoroInspect.allValid;
      this.piperIntegrityOk = piperInspect.allValid;
      this.kokoroModelCached = Boolean(
        kokoroModelAsset?.valid && kokoroTokAsset?.valid
      );
      this.runtimeCached = Boolean(wasmAsset?.valid && dataAsset?.valid);
      this.downloadedKokoroVoices = kokoroVoices;
      this.downloadedPiperVoices = piperVoices;
      this.notify();
    } catch (err) {
      this.kokoroModelCached = false;
      this.kokoroIntegrityOk = false;
      this.piperIntegrityOk = false;
      this.downloadedKokoroVoices = [];
      this.downloadedPiperVoices = [];
      this.runtimeCached = false;
      this.lastError =
        err instanceof Error
          ? `Falha ao inspecionar modelos locais: ${err.message}`
          : 'Falha ao inspecionar modelos locais.';
      this.lastErrorPhase = 'integrity';
      this.notify();
    }
  }

  private describeSelectedVoice(settings: NarratorSettings): string {
    switch (settings.voiceEngineMode) {
      case 'kokoro_local':
        return `${settings.kokoroVoiceId} (Kokoro-82M · 24 kHz)`;
      case 'piper_local':
        return `${settings.piperVoiceId} (Piper VITS · 22,05 kHz)`;
      case 'gemini_flash':
        return `${settings.geminiVoiceName} (Gemini 3.8 Flash TTS)`;
      case 'gemini_flash_lite':
        return `${settings.geminiVoiceName} (Gemini 3.8 Flash-Lite TTS)`;
      case 'offline_tts':
        return settings.voiceURI ? `Sistema (${settings.voiceURI})` : 'Sistema Android/Navegador (pt-BR)';
      case 'auto':
      default:
        return `Auto: Gemini ${settings.geminiVoiceName} → Kokoro ${settings.kokoroVoiceId} → Piper ${settings.piperVoiceId}`;
    }
  }

  public async refreshAssetsDiagnostics(settings: NarratorSettings): Promise<void> {
    this.selectedModeSnapshot = settings.voiceEngineMode;
    this.selectedVoiceSnapshot = this.describeSelectedVoice(settings);
    await Promise.all([
      this.refreshServerGeminiStatus(),
      this.refreshLocalModelsState(settings.kokoroVoiceId, settings.piperVoiceId),
    ]);
  }

  public async runDiagnosticPreflight(settings: NarratorSettings): Promise<{
    ok: boolean;
    error?: string;
    initMs: number;
  }> {
    this.selectedModeSnapshot = settings.voiceEngineMode;
    this.selectedVoiceSnapshot = this.describeSelectedVoice(settings);
    this.initState = 'checking';
    this.lastError = null;
    this.lastErrorPhase = null;
    this.lastNotice = 'Verificando integridade e inicialização do motor selecionado...';
    this.notify();

    await this.refreshAssetsDiagnostics(settings);

    if (settings.voiceEngineMode === 'kokoro_local') {
      this.initState = 'loading_model';
      this.notify();
      const res = await kokoroWebEngine.verifyAndPreload(settings.kokoroVoiceId);
      if (!res.ok) {
        this.initState = 'error';
        this.lastError = res.error || 'Falha ao carregar Kokoro-82M.';
        this.lastErrorPhase = 'init';
        this.lastNotice = null;
        this.notify();
        return res;
      }
      this.initState = 'ready';
      this.loadedModelLabel = `${KOKORO_MODEL_INFO.modelId} (${KOKORO_MODEL_INFO.quantization})`;
      this.lastSampleRateHz = KOKORO_MODEL_INFO.sampleRate;
      this.lastNotice = `Kokoro-82M (${settings.kokoroVoiceId}) inicializado em ${res.initMs} ms e pronto offline.`;
      this.notify();
      return res;
    }

    if (settings.voiceEngineMode === 'piper_local') {
      this.initState = 'loading_model';
      this.notify();
      const res = await piperWebEngine.verifyAndPreload(settings.piperVoiceId);
      if (!res.ok) {
        this.initState = 'error';
        this.lastError = res.error || 'Falha ao carregar Piper.';
        this.lastErrorPhase = 'init';
        this.lastNotice = null;
        this.notify();
        return res;
      }
      const meta = PIPER_VOICES.find((v) => v.id === settings.piperVoiceId);
      this.initState = 'ready';
      this.loadedModelLabel = `Piper VITS (${settings.piperVoiceId})`;
      this.lastSampleRateHz = meta?.sampleRate || 22050;
      this.lastNotice = `Piper (${settings.piperVoiceId}) inicializado em ${res.initMs} ms e pronto offline.`;
      this.notify();
      return res;
    }

    if (settings.voiceEngineMode === 'offline_tts') {
      if (!this.isOfflineTtsSupported()) {
        this.initState = 'error';
        this.lastError = 'Web Speech API (speechSynthesis) não disponível neste navegador.';
        this.lastErrorPhase = 'init';
        this.notify();
        return { ok: false, error: this.lastError, initMs: 0 };
      }
      this.initState = 'ready';
      this.loadedModelLabel = 'TTS Nativo do Sistema / Android';
      this.lastNotice = 'Motor nativo do dispositivo verificado.';
      this.notify();
      return { ok: true, initMs: 1 };
    }

    // auto, gemini_flash, gemini_flash_lite
    const started = performance.now();
    const online = typeof navigator === 'undefined' || navigator.onLine;
    const flashBlocked = this.isGeminiModelLimited('gemini-3.8-flash-tts');
    const liteBlocked = this.isGeminiModelLimited('gemini-3.8-flash-lite-tts');
    const geminiUsable =
      online &&
      settings.allowExternalTts &&
      this.geminiConfigured &&
      (settings.voiceEngineMode === 'gemini_flash_lite' ? !liteBlocked : !flashBlocked || !liteBlocked);

    if (geminiUsable) {
      this.initState = 'ready';
      this.loadedModelLabel = !flashBlocked ? 'Gemini 3.8 Flash TTS (Nuvem)' : 'Gemini 3.8 Flash-Lite TTS (Nuvem)';
      this.lastSampleRateHz = 24000;
      this.lastNotice = 'Conexão e cota Gemini verificadas.';
      this.notify();
      return { ok: true, initMs: Math.round(performance.now() - started) };
    }

    if (settings.voiceEngineMode === 'auto') {
      if (this.isKokoroVoiceReady(settings.kokoroVoiceId)) {
        this.initState = 'loading_model';
        this.notify();
        const res = await kokoroWebEngine.verifyAndPreload(settings.kokoroVoiceId);
        if (res.ok) {
          this.initState = 'ready';
          this.loadedModelLabel = `${KOKORO_MODEL_INFO.modelId} (${KOKORO_MODEL_INFO.quantization})`;
          this.lastSampleRateHz = 24000;
          this.lastNotice = `Gemini indisponível; Kokoro-82M (${settings.kokoroVoiceId}) pronto em ${res.initMs} ms.`;
          this.notify();
          return res;
        }
      }
      if (this.isPiperVoiceReady(settings.piperVoiceId)) {
        this.initState = 'loading_model';
        this.notify();
        const res = await piperWebEngine.verifyAndPreload(settings.piperVoiceId);
        if (res.ok) {
          this.initState = 'ready';
          this.loadedModelLabel = `Piper VITS (${settings.piperVoiceId})`;
          this.lastSampleRateHz = 22050;
          this.lastNotice = `Gemini indisponível; Piper (${settings.piperVoiceId}) pronto em ${res.initMs} ms.`;
          this.notify();
          return res;
        }
      }
    }

    this.initState = 'error';
    this.lastErrorPhase = this.geminiQuotaExceeded ? 'quota' : !online ? 'network' : 'init';
    this.lastError = this.buildExactUnavailableReason(settings, online);
    this.lastNotice = null;
    this.notify();
    return {
      ok: false,
      error: this.lastError,
      initMs: Math.round(performance.now() - started),
    };
  }

  public releaseNeuralMemory(): void {
    kokoroWebEngine.releaseMemory();
    piperWebEngine.releaseMemory();
    this.audioCache.clear();
    this.loadedModelLabel = 'Nenhum modelo neural carregado na RAM (memória liberada)';
    this.initState = 'idle';
    this.lastNotice = 'Sessões ONNX e cache de áudio liberados da memória.';
    this.notify();
  }

  public async downloadKokoroBundle(voices: KokoroVoiceId[]): Promise<boolean> {
    if (!kokoroWebEngine.isBrowserSupported()) {
      this.lastError = 'WebAssembly ou armazenamento local indisponível neste navegador.';
      this.notify();
      return false;
    }

    const label = voices.length === 1 ? voices[0] : 'Kokoro-82M pt-BR';
    this.downloadingTargetId = label;
    this.downloadProgress = {
      targetId: label,
      phase: 'runtime',
      loadedBytes: 0,
      totalBytes: 92_361_116,
      percent: 0,
    };
    this.lastError = null;
    this.lastNotice = `Baixando ${label} para alternativa offline...`;
    this.notify();

    try {
      await kokoroWebEngine.downloadKokoroBundleWithConsent(voices, (progress) => {
        this.downloadProgress = progress;
        this.notify();
      });
      await this.refreshLocalModelsState();
      this.lastNotice = 'Kokoro-82M pt-BR salvo localmente como opção offline.';
      return true;
    } catch (err) {
      this.lastError =
        err instanceof Error
          ? `Falha ao baixar Kokoro-82M: ${err.message}`
          : 'Não foi possível baixar o modelo Kokoro-82M.';
      return false;
    } finally {
      this.downloadingTargetId = null;
      this.downloadProgress = null;
      this.notify();
    }
  }

  public async removeKokoroModels(): Promise<void> {
    await kokoroWebEngine.removeAllKokoroModels();
    for (const [key, entry] of this.audioCache.entries()) {
      if (entry.engineUsed === 'kokoro-local') {
        this.audioCache.delete(key);
      }
    }
    await this.refreshLocalModelsState();
    this.lastNotice = 'Modelos Kokoro-82M removidos do armazenamento local.';
    this.notify();
  }

  public async downloadPiperVoice(voiceId: PiperVoiceId): Promise<boolean> {
    if (!piperWebEngine.isBrowserSupported()) {
      this.lastError = 'WebAssembly ou armazenamento local indisponível neste navegador.';
      this.notify();
      return false;
    }

    this.downloadingTargetId = voiceId;
    this.downloadProgress = {
      targetId: voiceId,
      phase: 'runtime',
      loadedBytes: 0,
      totalBytes: 63_221_984,
      percent: 0,
    };
    this.lastError = null;
    this.lastNotice = `Baixando modelo alternativo Piper ${voiceId}...`;
    this.notify();

    try {
      await piperWebEngine.downloadVoiceWithConsent(voiceId, (progress) => {
        this.downloadProgress = progress;
        this.notify();
      });
      await this.refreshLocalModelsState();
      this.lastNotice = `Piper ${voiceId} salvo localmente como alternativa offline.`;
      return true;
    } catch (err) {
      this.lastError =
        err instanceof Error
          ? `Falha ao baixar Piper ${voiceId}: ${err.message}`
          : `Não foi possível baixar Piper ${voiceId}.`;
      return false;
    } finally {
      this.downloadingTargetId = null;
      this.downloadProgress = null;
      this.notify();
    }
  }

  public async removePiperVoice(voiceId: PiperVoiceId): Promise<void> {
    await piperWebEngine.removeVoice(voiceId);
    for (const [key, entry] of this.audioCache.entries()) {
      if (entry.engineUsed === 'piper-local' && entry.piperVoiceId === voiceId) {
        this.audioCache.delete(key);
      }
    }
    await this.refreshLocalModelsState();
    this.lastNotice = `Modelo Piper ${voiceId} removido do armazenamento local.`;
    this.notify();
  }

  public isKokoroVoiceReady(voiceId: KokoroVoiceId): boolean {
    return (
      this.kokoroModelCached &&
      this.runtimeCached &&
      this.downloadedKokoroVoices.includes(voiceId)
    );
  }

  public isPiperVoiceReady(voiceId: PiperVoiceId): boolean {
    return this.runtimeCached && this.downloadedPiperVoices.includes(voiceId);
  }

  public isOfflineTtsSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      'SpeechSynthesisUtterance' in window
    );
  }

  public isStreamingSupported(): boolean {
    return typeof window !== 'undefined' && typeof ReadableStream !== 'undefined';
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      this.audioCtx = new AudioCtx();
      this.compressorNode = this.audioCtx.createDynamicsCompressor();
      this.compressorNode.threshold.setValueAtTime(-16, this.audioCtx.currentTime);
      this.compressorNode.knee.setValueAtTime(16, this.audioCtx.currentTime);
      this.compressorNode.ratio.setValueAtTime(3.2, this.audioCtx.currentTime);
      this.compressorNode.attack.setValueAtTime(0.005, this.audioCtx.currentTime);
      this.compressorNode.release.setValueAtTime(0.18, this.audioCtx.currentTime);
      this.compressorNode.connect(this.audioCtx.destination);
    }

    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {
        // Aguardando interação do usuário
      });
    }

    return this.audioCtx;
  }

  private async ensureRunningAudioContext(): Promise<AudioContext | null> {
    const ctx = this.ensureAudioContext();
    if (!ctx) return null;
    if (ctx.state === 'running') return ctx;

    try {
      await Promise.race([
        ctx.resume().catch(() => undefined),
        new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
      ]);
    } catch {
      // Ignora
    }

    const postState = ctx.state as AudioContextState;
    return postState === 'running' ? ctx : null;
  }

  public unlockAudio(): void {
    this.ensureAudioContext();
  }

  public getVoices(): SpeechSynthesisVoice[] {
    if (this.isOfflineTtsSupported() && this.voices.length === 0) {
      this.voices = window.speechSynthesis.getVoices() || [];
    }
    return this.voices;
  }

  public getPtBrVoices(): SpeechSynthesisVoice[] {
    const all = this.getVoices();
    const ptBr = all.filter((v) => v.lang.toLowerCase().startsWith('pt-br'));
    if (ptBr.length > 0) return ptBr;
    return all.filter((v) => v.lang.toLowerCase().startsWith('pt'));
  }

  public getStatus(): SpeechStatus {
    const all = this.getVoices();
    const ptBr = this.getPtBrVoices();
    const kokoroReady =
      this.kokoroModelCached && this.runtimeCached && this.downloadedKokoroVoices.length > 0;
    const piperReady = this.downloadedPiperVoices.length > 0 && this.runtimeCached;

    const perfMem =
      typeof performance !== 'undefined'
        ? (
            performance as unknown as {
              memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
            }
          ).memory
        : undefined;

    const memoryUsedMb = perfMem ? Math.round(perfMem.usedJSHeapSize / 1_048_576) : null;
    const memoryLimitMb = perfMem ? Math.round(perfMem.jsHeapSizeLimit / 1_048_576) : null;

    const estimatedModelRamNote = kokoroWebEngine.isSessionLoaded()
      ? KOKORO_MODEL_INFO.estimatedRamMb
      : this.loadedModelLabel.includes('Piper')
        ? '~160–240 MB em inferência VITS ONNX'
        : '~5–20 MB (sem sessão ONNX residente)';

    const diagnostics: VoiceDiagnosticsSnapshot = {
      selectedMode: this.selectedModeSnapshot,
      selectedVoiceLabel: this.selectedVoiceSnapshot,
      loadedModelLabel: this.loadedModelLabel,
      sampleRateHz: this.lastSampleRateHz,
      initState: this.initState,
      generationState: this.generationState,
      playbackState: this.playbackState,
      lastGenerationMs: this.lastGenerationMs,
      lastPlaybackDurationMs: this.lastAudioDurationMs,
      lastError: this.lastError,
      lastErrorPhase: this.lastErrorPhase,
      lastTextSpoken: this.lastTextSpoken,
      memoryUsedMb,
      memoryLimitMb,
      estimatedModelRamNote,
      backgroundAudioReady: this.backgroundAudioReady,
      kokoroIntegrityOk: this.kokoroIntegrityOk,
      piperIntegrityOk: this.piperIntegrityOk,
      kokoroAssets: this.kokoroAssets,
      piperAssets: this.piperAssets,
    };

    return {
      supported:
        this.geminiConfigured ||
        this.isOfflineTtsSupported() ||
        kokoroReady ||
        piperReady ||
        kokoroWebEngine.isBrowserSupported(),
      geminiConfigured: this.geminiConfigured,
      geminiQuotaExceeded: this.geminiQuotaExceeded,
      geminiFlashQuotaExceeded: this.isGeminiModelLimited('gemini-3.8-flash-tts'),
      geminiFlashLiteQuotaExceeded: this.isGeminiModelLimited('gemini-3.8-flash-lite-tts'),
      geminiFreeTierDailyPerModelLimit: this.geminiFreeTierDailyPerModelLimit,
      geminiUsedToday: this.geminiUsedToday,
      geminiSoftLimitPerDay: this.geminiSoftLimitPerDay,
      streamingSupported: this.isStreamingSupported(),
      kokoroSupported: kokoroWebEngine.isBrowserSupported(),
      piperSupported: piperWebEngine.isBrowserSupported(),
      availableVoicesCount: all.length,
      ptBrVoicesCount: ptBr.length,
      isSpeaking: this.isSpeaking,
      isGeneratingAudio: this.isGeneratingAudio,
      activeEngine: this.activeEngine,
      activeGeminiModel: this.activeGeminiModel,
      activeGeminiVoiceName: this.activeGeminiVoiceName,
      activeKokoroVoiceId: this.activeKokoroVoiceId,
      activePiperVoiceId: this.activePiperVoiceId,
      kokoroModelCached: this.kokoroModelCached,
      downloadedKokoroVoices: [...this.downloadedKokoroVoices],
      downloadedPiperVoices: [...this.downloadedPiperVoices],
      runtimeCached: this.runtimeCached,
      downloadingTargetId: this.downloadingTargetId,
      downloadProgress: this.downloadProgress,
      isMuted: this.isMuted,
      queueSize: this.queue.length,
      cacheSize: this.audioCache.size,
      lastLatencyMs: this.lastLatencyMs,
      lastAudioDurationMs: this.lastAudioDurationMs,
      lastNotice: this.lastNotice,
      lastError: this.lastError,
      hasLastNarration: Boolean(this.lastNarrationRequest),
      diagnostics,
    };
  }

  public subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const status = this.getStatus();
    this.listeners.forEach((cb) => cb(status));
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (muted) {
      this.stopAll();
    }
    this.notify();
  }

  public updateLiveVolume(volume: number): void {
    const clamped = Math.min(1, Math.max(0, volume));
    if (clamped <= 0) {
      this.stopAll();
      return;
    }
    if (this.audioCtx && this.activeGainNode) {
      try {
        this.activeGainNode.gain.setTargetAtTime(
          Math.max(0.05, clamped),
          this.audioCtx.currentTime,
          0.02
        );
      } catch {
        // Ignora caso o AudioContext tenha sido suspenso
      }
    }
    if (this.currentHtmlAudio) {
      this.currentHtmlAudio.volume = clamped;
    }
  }

  public repeatLastNarration(overrideSettings?: NarratorSettings): boolean {
    if (!this.lastNarrationRequest) return false;
    this.setMuted(false);
    this.unlockAudio();
    this.enqueue({
      ...this.lastNarrationRequest,
      settings: overrideSettings || this.lastNarrationRequest.settings,
      priority: 3,
      bypassCooldown: true,
    });
    return true;
  }

  private stopCurrentPlaybackOnly(): void {
    this.currentPlaybackSession += 1;

    if (this.activeAbortController) {
      try {
        this.activeAbortController.abort();
      } catch {
        // Ignora
      }
      this.activeAbortController = null;
    }

    const aborters = Array.from(this.activePlaybackAborters);
    this.activePlaybackAborters.clear();
    aborters.forEach((abortFn) => {
      try {
        abortFn();
      } catch {
        // Ignora
      }
    });

    if (this.audioCtx && this.activeGainNode) {
      try {
        const now = this.audioCtx.currentTime;
        this.activeGainNode.gain.cancelScheduledValues(now);
        this.activeGainNode.gain.setValueAtTime(
          Math.max(0.0001, this.activeGainNode.gain.value),
          now
        );
        this.activeGainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
      } catch {
        // Ignora
      }
    }

    this.activeSources.forEach((src) => {
      try {
        src.stop(this.audioCtx ? this.audioCtx.currentTime + 0.05 : 0);
      } catch {
        // Já encerrado
      }
    });
    this.activeSources.clear();

    if (this.currentHtmlAudio) {
      try {
        this.currentHtmlAudio.pause();
        this.currentHtmlAudio.src = '';
      } catch {
        // Ignora
      }
      this.currentHtmlAudio = null;
    }

    if (this.isOfflineTtsSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignora
      }
    }

    this.isSpeaking = false;
    this.isGeneratingAudio = false;
    this.playbackState = 'idle';
    this.updateMediaSessionMetadata('Narração em espera', 'NarraGol AI', false);
    this.notify();
  }

  public stopAll(): void {
    this.queue = [];
    this.stopCurrentPlaybackOnly();
  }

  public clearCache(): void {
    this.audioCache.clear();
    this.notify();
  }

  public enqueue(request: VoiceSpeakRequest): void {
    const trimmed = request.text.trim();
    if (!trimmed || this.isMuted || request.settings.volume <= 0) {
      return;
    }

    this.selectedModeSnapshot = request.settings.voiceEngineMode;
    this.selectedVoiceSnapshot = this.describeSelectedVoice(request.settings);
    this.lastNarrationRequest = { ...request, text: trimmed };

    if (
      !request.bypassCooldown &&
      request.priority <= 1 &&
      this.recentTexts.includes(trimmed)
    ) {
      return;
    }

    const item: QueuedNarration = {
      ...request,
      text: trimmed,
      id: this.nextRequestId++,
      createdAt: Date.now(),
    };

    if (item.priority >= 2) {
      this.queue = this.queue.filter((q) => q.priority >= item.priority);
      if (this.isSpeaking && this.currentItemPriority < item.priority) {
        this.stopCurrentPlaybackOnly();
      }
    } else {
      if (this.queue.length >= 2) {
        this.queue = this.queue.filter((q) => q.priority >= 2);
      }
      const minGap = FREQUENCY_GAP_MS[request.settings.commentaryFrequency];
      if (
        !request.bypassCooldown &&
        Date.now() - this.lastCompletedAt < minGap &&
        (this.isSpeaking || this.queue.length > 0)
      ) {
        return;
      }
    }

    this.recentTexts.push(trimmed);
    if (this.recentTexts.length > 14) {
      this.recentTexts.shift();
    }

    this.queue.push(item);
    this.queue.sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt);
    this.notify();

    if (!this.isProcessingQueue) {
      void this.processQueue();
    }
  }

  /**
   * Pré-aquece frases previsíveis (ex.: intervalo) no motor principal ativo.
   */
  public async prewarmPhrase(
    text: string,
    emotionProfile: NarrationEmotionProfile,
    settings: NarratorSettings
  ): Promise<void> {
    if (!text.trim() || settings.voiceEngineMode === 'offline_tts') {
      return;
    }

    // Não consome cota gratuita da API Gemini (10 req/dia/modelo) em pré-aquecimento silencioso;
    // pré-aquece apenas motores locais offline se já estiverem em cache.
    const useKokoro =
      settings.voiceEngineMode !== 'piper_local' &&
      this.isKokoroVoiceReady(settings.kokoroVoiceId);
    const usePiper = !useKokoro && this.isPiperVoiceReady(settings.piperVoiceId);
    if (!useKokoro && !usePiper) return;

    const prepared = prepareTextForSpeech(
      text,
      emotionProfile,
      settings.pronunciationDictionary
    );
    const blocks = segmentNarrationBlocks(
      prepared,
      emotionProfile,
      settings.goalCelebrationDuration
    );
    if (blocks.length === 0) return;

    const engineId: 'kokoro-local' | 'piper-local' = useKokoro ? 'kokoro-local' : 'piper-local';
    const voiceKey = useKokoro ? settings.kokoroVoiceId : settings.piperVoiceId;
    const speedMultiplier =
      settings.rate * getSpeechPaceFactor(emotionProfile, settings.intensity, engineId);
    const cacheKey = this.buildOfflineCacheKey(
      engineId,
      voiceKey,
      emotionProfile,
      speedMultiplier,
      prepared
    );
    if (this.audioCache.has(cacheKey)) return;

    try {
      const blocksWavBuffers: Array<{
        wavBuffer: ArrayBuffer;
        pauseAfterMs: number;
        durationMs: number;
      }> = [];
      let totalDurationMs = 0;

      for (const block of blocks) {
        const res = useKokoro
          ? await kokoroWebEngine.synthesizeWav({
              voiceId: settings.kokoroVoiceId,
              text: block.text,
              speed: speedMultiplier,
            })
          : await piperWebEngine.synthesizeWav({
              voiceId: settings.piperVoiceId,
              text: block.text,
              speedMultiplier,
            });
        blocksWavBuffers.push({
          wavBuffer: res.wavBuffer,
          pauseAfterMs: block.pauseAfterMs,
          durationMs: res.durationMs,
        });
        totalDurationMs += res.durationMs + block.pauseAfterMs;
      }

      if (blocksWavBuffers.length > 0) {
        this.storeInCache(cacheKey, {
          key: cacheKey,
          blocksWavBuffers,
          totalDurationMs,
          engineUsed: engineId,
          kokoroVoiceId: useKokoro ? settings.kokoroVoiceId : undefined,
          piperVoiceId: usePiper ? settings.piperVoiceId : undefined,
        });
      }
    } catch {
      // Silencioso
    }
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessingQueue) return;
    this.isProcessingQueue = true;

    try {
      while (this.queue.length > 0 && !this.isMuted) {
        const nextItem = this.queue.shift();
        if (!nextItem) break;

        if (nextItem.priority <= 1 && Date.now() - nextItem.createdAt > 6500) {
          continue;
        }

        this.currentItemPriority = nextItem.priority;
        const sessionId = ++this.currentPlaybackSession;
        const metrics = await this.playItem(nextItem, sessionId);

        if (metrics) {
          this.lastCompletedAt = Date.now();
          nextItem.onComplete?.(metrics);
        }
      }
    } finally {
      this.isProcessingQueue = false;
      this.currentItemPriority = 0;
      this.isSpeaking = false;
      this.isGeneratingAudio = false;
      this.notify();
    }
  }

  private buildGeminiCacheKey(
    model: GeminiTtsModelId,
    voiceName: GeminiVoiceName,
    profile: NarrationEmotionProfile,
    style: string,
    intensity: string,
    spokenText: string
  ): string {
    return `${model}::${voiceName}::${profile}::${style}::${intensity}::${spokenText}`;
  }

  private buildOfflineCacheKey(
    engine: 'kokoro-local' | 'piper-local',
    voiceId: string,
    profile: NarrationEmotionProfile,
    speedMultiplier: number,
    preparedText: string
  ): string {
    return `${engine}::${voiceId}::${profile}::${speedMultiplier.toFixed(2)}::${preparedText}`;
  }

  private storeInCache(key: string, entry: CachedAudioEntry): void {
    if (this.audioCache.size >= MAX_CACHE_ITEMS) {
      const oldestKey = this.audioCache.keys().next().value;
      if (oldestKey) this.audioCache.delete(oldestKey);
    }
    this.audioCache.set(key, entry);
    this.notify();
  }

  private async playItem(
    item: QueuedNarration,
    sessionId: number
  ): Promise<VoicePlaybackMetrics | null> {
    const {
      settings,
      emotionProfile,
      text,
      forceEngine,
      forceGeminiVoiceName,
      forceKokoroVoiceId,
      forcePiperVoiceId,
    } = item;

    this.selectedModeSnapshot = settings.voiceEngineMode;
    this.selectedVoiceSnapshot = this.describeSelectedVoice(settings);
    this.lastTextSpoken = text;
    this.lastError = null;
    this.lastErrorPhase = null;

    if (this.statusInitializedPromise) {
      await Promise.race([
        this.statusInitializedPromise,
        new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
      ]);
    }

    const online = typeof navigator === 'undefined' || navigator.onLine;
    const geminiAllowed = Boolean(forceEngine?.startsWith('gemini')) || settings.allowExternalTts;
    const canTryGemini = geminiAllowed && online;
    const preparedOffline = prepareTextForSpeech(
      text,
      emotionProfile,
      settings.pronunciationDictionary
    );

    // 1) Motor explicitamente configurado para voz nativa do dispositivo
    if (
      forceEngine === 'android-offline-tts' ||
      (!forceEngine && settings.voiceEngineMode === 'offline_tts')
    ) {
      this.initState = 'ready';
      this.loadedModelLabel = 'TTS Nativo do Sistema / Android';
      return this.playOfflineSystemTts(preparedOffline, emotionProfile, settings, sessionId);
    }

    // 2) Modo explícito Kokoro-82M Offline (sem fallback silencioso para robótica)
    if (forceEngine === 'kokoro-local' || (!forceEngine && settings.voiceEngineMode === 'kokoro_local')) {
      const kokoroVoiceId = forceKokoroVoiceId || settings.kokoroVoiceId;
      this.initState = 'checking';
      this.notify();
      const inspection = await kokoroWebEngine.inspectAssets(kokoroVoiceId);
      this.kokoroAssets = inspection.assets;
      this.kokoroIntegrityOk = inspection.allValid;

      if (!inspection.allValid) {
        const failed = inspection.assets.filter((a) => !a.present || !a.valid);
        this.initState = 'error';
        this.generationState = 'error';
        this.playbackState = 'idle';
        this.activeEngine = 'idle';
        this.lastErrorPhase = 'integrity';
        this.lastNotice = null;
        this.lastError = `Kokoro-82M (${kokoroVoiceId}) indisponível: ${failed
          .map((f) => `${f.name} — ${f.detail}`)
          .join('; ')}. Baixe os arquivos em Diagnóstico/Narrador ou escolha Piper/Sistema manualmente.`;
        this.notify();
        return null;
      }

      return this.playWithOfflineNeuralEngine({
        engine: 'kokoro-local',
        voiceId: kokoroVoiceId,
        preparedText: preparedOffline,
        profile: emotionProfile,
        settings,
        sessionId,
      });
    }

    // 3) Modo explícito Piper Offline (sem fallback silencioso para robótica)
    if (forceEngine === 'piper-local' || (!forceEngine && settings.voiceEngineMode === 'piper_local')) {
      const piperVoiceId = forcePiperVoiceId || settings.piperVoiceId;
      this.initState = 'checking';
      this.notify();
      const inspection = await piperWebEngine.inspectAssets(piperVoiceId);
      this.piperAssets = inspection.assets;
      this.piperIntegrityOk = inspection.allValid;

      if (!inspection.allValid) {
        const failed = inspection.assets.filter((a) => !a.present || !a.valid);
        this.initState = 'error';
        this.generationState = 'error';
        this.playbackState = 'idle';
        this.activeEngine = 'idle';
        this.lastErrorPhase = 'integrity';
        this.lastNotice = null;
        this.lastError = `Piper (${piperVoiceId}) indisponível: ${failed
          .map((f) => `${f.name} — ${f.detail}`)
          .join('; ')}. Baixe o modelo ou escolha outro motor manualmente.`;
        this.notify();
        return null;
      }

      return this.playWithOfflineNeuralEngine({
        engine: 'piper-local',
        voiceId: piperVoiceId,
        preparedText: preparedOffline,
        profile: emotionProfile,
        settings,
        sessionId,
      });
    }

    // 4) Gemini 3.8 Flash TTS
    const wantsFlash =
      forceEngine === 'gemini-flash-tts' ||
      (!forceEngine &&
        (settings.voiceEngineMode === 'auto' || settings.voiceEngineMode === 'gemini_flash'));

    if (wantsFlash && canTryGemini && !this.isGeminiModelLimited('gemini-3.8-flash-tts')) {
      const res = await this.playWithGeminiTts({
        model: 'gemini-3.8-flash-tts',
        voiceName: forceGeminiVoiceName || settings.geminiVoiceName,
        rawText: text,
        profile: emotionProfile,
        settings,
        sessionId,
      });
      if (res) return res;
      if (sessionId !== this.currentPlaybackSession || this.isMuted) return null;
      if (forceEngine === 'gemini-flash-tts') {
        this.activeEngine = 'idle';
        this.initState = 'error';
        this.generationState = 'error';
        this.lastError =
          this.lastError ||
          'Gemini 3.8 Flash TTS não respondeu (cota diária gratuita ou erro de rede). Teste o Flash-Lite ou selecione Kokoro-82M.';
        this.lastErrorPhase = this.lastErrorPhase || 'quota';
        this.notify();
        return null;
      }
    } else if (forceEngine === 'gemini-flash-tts') {
      this.activeEngine = 'idle';
      this.initState = 'error';
      this.generationState = 'error';
      this.lastErrorPhase = this.isGeminiModelLimited('gemini-3.8-flash-tts') ? 'quota' : 'config';
      this.lastError = this.buildExactUnavailableReason(settings, online, 'gemini-flash-tts');
      this.notify();
      return null;
    }

    // 5) Gemini 3.8 Flash-Lite TTS
    const wantsLite =
      forceEngine === 'gemini-flash-lite-tts' ||
      (!forceEngine &&
        (settings.voiceEngineMode === 'auto' ||
          settings.voiceEngineMode === 'gemini_flash' ||
          settings.voiceEngineMode === 'gemini_flash_lite'));

    if (wantsLite && canTryGemini && !this.isGeminiModelLimited('gemini-3.8-flash-lite-tts')) {
      const fallbackNotice = wantsFlash
        ? this.isGeminiModelLimited('gemini-3.8-flash-tts')
          ? 'Cota gratuita do Gemini 3.8 Flash TTS atingida; usando Gemini 3.8 Flash-Lite TTS.'
          : 'Gemini 3.8 Flash TTS falhou neste lance; usando Gemini 3.8 Flash-Lite TTS.'
        : undefined;
      const res = await this.playWithGeminiTts({
        model: 'gemini-3.8-flash-lite-tts',
        voiceName: forceGeminiVoiceName || settings.geminiVoiceName,
        rawText: text,
        profile: emotionProfile,
        settings,
        sessionId,
        fallbackNotice,
      });
      if (res) return res;
      if (sessionId !== this.currentPlaybackSession || this.isMuted) return null;
      if (forceEngine === 'gemini-flash-lite-tts') {
        this.activeEngine = 'idle';
        this.initState = 'error';
        this.generationState = 'error';
        this.lastError =
          this.lastError ||
          'Gemini 3.8 Flash-Lite TTS indisponível (cota gratuita ou rede). Selecione Kokoro-82M ou Piper na aba Diagnóstico.';
        this.lastErrorPhase = this.lastErrorPhase || 'quota';
        this.notify();
        return null;
      }
    } else if (forceEngine === 'gemini-flash-lite-tts') {
      this.activeEngine = 'idle';
      this.initState = 'error';
      this.generationState = 'error';
      this.lastErrorPhase = this.isGeminiModelLimited('gemini-3.8-flash-lite-tts')
        ? 'quota'
        : 'config';
      this.lastError = this.buildExactUnavailableReason(
        settings,
        online,
        'gemini-flash-lite-tts'
      );
      this.notify();
      return null;
    }

    // 6) Modo Automático: tenta motores neurais offline reais (Kokoro-82M -> Piper) se íntegros
    let localNeuralAttemptedAndFailed = false;
    if (!forceEngine && settings.voiceEngineMode === 'auto') {
      const kokoroInspect = await kokoroWebEngine.inspectAssets(settings.kokoroVoiceId);
      this.kokoroAssets = kokoroInspect.assets;
      this.kokoroIntegrityOk = kokoroInspect.allValid;

      if (kokoroInspect.allValid) {
        const res = await this.playWithOfflineNeuralEngine({
          engine: 'kokoro-local',
          voiceId: settings.kokoroVoiceId,
          preparedText: preparedOffline,
          profile: emotionProfile,
          settings,
          sessionId,
          fallbackNotice: this.buildExactUnavailableReason(settings, online),
        });
        if (res) return res;
        if (sessionId !== this.currentPlaybackSession || this.isMuted) return null;
        localNeuralAttemptedAndFailed = true;
      }

      const piperInspect = await piperWebEngine.inspectAssets(settings.piperVoiceId);
      this.piperAssets = piperInspect.assets;
      this.piperIntegrityOk = piperInspect.allValid;

      if (piperInspect.allValid) {
        const res = await this.playWithOfflineNeuralEngine({
          engine: 'piper-local',
          voiceId: settings.piperVoiceId,
          preparedText: preparedOffline,
          profile: emotionProfile,
          settings,
          sessionId,
          fallbackNotice:
            this.lastError || this.buildExactUnavailableReason(settings, online),
        });
        if (res) return res;
        if (sessionId !== this.currentPlaybackSession || this.isMuted) return null;
        localNeuralAttemptedAndFailed = true;
      }
    }

    // 7) Preserva resposta audível no modo Automático quando Gemini estiver indisponível/esgotado
    // e nenhum modelo neural offline tiver sido baixado ainda (com aviso transparente).
    // Se Kokoro/Piper baixado falhar de fato, só usa fallback do sistema se autorizado manualmente.
    const autoSafeFallback =
      !forceEngine &&
      settings.voiceEngineMode === 'auto' &&
      !localNeuralAttemptedAndFailed &&
      this.isOfflineTtsSupported();

    if ((settings.allowRoboticFallback || autoSafeFallback) && !forceEngine) {
      const reason = this.lastError || this.buildExactUnavailableReason(settings, online);
      return this.playOfflineSystemTts(
        preparedOffline,
        emotionProfile,
        settings,
        sessionId,
        autoSafeFallback && !settings.allowRoboticFallback
          ? `${reason} Narrando com a voz padrão do dispositivo. Baixe o Kokoro-82M em Diagnóstico para voz neural offline.`
          : `${reason} Usando voz padrão do sistema (autorizado manualmente).`
      );
    }

    this.activeEngine = 'idle';
    this.initState = 'error';
    this.generationState = 'error';
    this.playbackState = 'idle';
    this.lastError =
      this.lastError ||
      `${this.buildExactUnavailableReason(settings, online, forceEngine)} Fallback robótico silencioso desativado: baixe o Kokoro-82M / Piper ou escolha outro motor manualmente.`;
    this.lastErrorPhase = this.lastErrorPhase || (this.geminiQuotaExceeded ? 'quota' : 'init');
    this.lastNotice = null;
    this.notify();
    return null;
  }

  private buildExactUnavailableReason(
    settings: NarratorSettings,
    online: boolean,
    forceEngine?: VoiceSpeakRequest['forceEngine']
  ): string {
    if (forceEngine === 'kokoro-local' || forceEngine === 'piper-local') {
      return `Arquivos locais de ${forceEngine} ausentes ou incompletos.`;
    }
    if (!settings.allowExternalTts) {
      return 'Serviço neural Gemini desativado pelo usuário em Configurações e nenhum modelo neural local válido está pronto.';
    }
    if (!online) {
      return 'Dispositivo sem internet e nenhum modelo neural offline (Kokoro-82M/Piper) baixado localmente.';
    }
    if (this.geminiQuotaExceeded) {
      return 'Cota gratuita diária da API Gemini esgotada (429 RESOURCE_EXHAUSTED) e nenhum modelo neural offline (Kokoro-82M/Piper) baixado localmente.';
    }
    if (!this.geminiConfigured) {
      return 'GEMINI_API_KEY ausente no servidor e nenhum modelo neural offline (Kokoro-82M/Piper) baixado localmente.';
    }
    return 'Falha na síntese neural solicitada; verifique o diagnóstico.';
  }

  private async playWithGeminiTts(params: {
    model: GeminiTtsModelId;
    voiceName: GeminiVoiceName;
    rawText: string;
    profile: NarrationEmotionProfile;
    settings: NarratorSettings;
    sessionId: number;
    fallbackNotice?: string;
  }): Promise<VoicePlaybackMetrics | null> {
    const { model, voiceName, rawText, profile, settings, sessionId, fallbackNotice } = params;
    const engineId: ActiveVoiceEngineId =
      model === 'gemini-3.8-flash-tts' ? 'gemini-flash-tts' : 'gemini-flash-lite-tts';
    const supportsVocalBursts = model === 'gemini-3.8-flash-tts';

    const spokenText = prepareTextForGeminiTts(
      rawText,
      profile,
      settings.pronunciationDictionary,
      supportsVocalBursts,
      settings.goalCelebrationDuration
    );
    const styleDirection = buildGeminiStyleDirection(
      profile,
      settings.style,
      settings.intensity
    );
    const cacheKey = this.buildGeminiCacheKey(
      model,
      voiceName,
      profile,
      settings.style,
      settings.intensity,
      spokenText
    );

    const started = performance.now();

    // Cache instantâneo (evita chamadas repetidas à API e economiza cota gratuita)
    const cached = this.audioCache.get(cacheKey);
    if (cached) {
      this.activeEngine = engineId;
      this.activeGeminiModel = model;
      this.activeGeminiVoiceName = voiceName;
      this.activeKokoroVoiceId = null;
      this.activePiperVoiceId = null;
      this.lastError = null;
      this.lastAudioDurationMs = cached.totalDurationMs;
      this.lastNotice = fallbackNotice || `${model} (${voiceName}) via cache imediato.`;
      this.notify();

      const ok = await this.playWavBuffer(
        cached.blocksWavBuffers[0].wavBuffer,
        settings,
        sessionId
      );
      if (!ok) return null;

      const latencyMs = Math.round(performance.now() - started);
      this.lastLatencyMs = latencyMs;
      this.notify();
      return {
        engineUsed: engineId,
        geminiModel: model,
        geminiVoiceName: voiceName,
        latencyMs,
        audioDurationMs: cached.totalDurationMs,
        streamed: false,
        fromCache: true,
        fallbackNotice,
      };
    }

    // Tenta streaming progressivo primeiro quando suportado
    if (this.isStreamingSupported()) {
      const streamedResult = await this.streamGeminiPcm({
        model,
        engineId,
        voiceName,
        spokenText,
        styleDirection,
        cacheKey,
        settings,
        sessionId,
        started,
        fallbackNotice,
      });
      if (streamedResult) {
        return streamedResult;
      }
      if (
        sessionId !== this.currentPlaybackSession ||
        this.isMuted ||
        !this.geminiConfigured ||
        this.isGeminiModelLimited(model)
      ) {
        return null;
      }
    }

    // Fallback unário (WAV completo 24 kHz)
    return this.synthesizeGeminiUnary({
      model,
      engineId,
      voiceName,
      spokenText,
      styleDirection,
      cacheKey,
      settings,
      sessionId,
      started,
      fallbackNotice,
    });
  }

  private async streamGeminiPcm(params: {
    model: GeminiTtsModelId;
    engineId: 'gemini-flash-tts' | 'gemini-flash-lite-tts';
    voiceName: GeminiVoiceName;
    spokenText: string;
    styleDirection: string;
    cacheKey: string;
    settings: NarratorSettings;
    sessionId: number;
    started: number;
    fallbackNotice?: string;
  }): Promise<VoicePlaybackMetrics | null> {
    const {
      model,
      engineId,
      voiceName,
      spokenText,
      styleDirection,
      cacheKey,
      settings,
      sessionId,
      started,
      fallbackNotice,
    } = params;

    const controller = new AbortController();
    this.activeAbortController = controller;
    this.isGeneratingAudio = true;
    this.lastError = null;
    this.notify();

    let timedOut = false;
    let requestTimeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 13_000);

    try {
      const resp = await fetch('/api/tts/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: spokenText,
          styleDirection,
          model,
          voiceName,
        }),
        signal: controller.signal,
      });

      window.clearTimeout(requestTimeoutId);

      if (!resp.ok || !resp.body) {
        await this.handleGeminiHttpFailure(resp, model);
        return null;
      }

      const ctx = await this.ensureRunningAudioContext();
      if (!ctx || !this.compressorNode) {
        // Sem AudioContext ativo ainda: aborta stream limpo e tenta modo unário/HTMLAudio
        controller.abort();
        return null;
      }

      const gain = ctx.createGain();
      const targetVol = Math.min(1, Math.max(0.05, settings.volume));
      gain.gain.setValueAtTime(targetVol, ctx.currentTime);
      gain.connect(this.compressorNode);
      this.activeGainNode = gain;

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let bufferText = '';
      let nextPlayTime = ctx.currentTime + 0.025;
      let firstAudioLatency: number | null = null;
      let lastScheduledSource: AudioBufferSourceNode | null = null;
      const pcmChunkList: Uint8Array[] = [];
      let totalPcmBytes = 0;

      const playbackRate = Math.min(1.2, Math.max(0.85, settings.rate));

      while (true) {
        if (sessionId !== this.currentPlaybackSession || this.isMuted) {
          controller.abort();
          return null;
        }

        requestTimeoutId = window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, 15_000);
        const { value, done } = await reader.read();
        window.clearTimeout(requestTimeoutId);

        if (done) break;
        if (!value) continue;

        bufferText += decoder.decode(value, { stream: true });
        const lines = bufferText.split('\n');
        bufferText = lines.pop() || '';

        for (const line of lines) {
          const trimmedLine = line.trim();
          if (!trimmedLine) continue;

          const event = JSON.parse(trimmedLine) as {
            type: 'chunk' | 'done' | 'error';
            pcmBase64?: string;
            sampleRate?: number;
            errorCode?: string;
            model?: GeminiTtsModelId;
            retryAfterSec?: number;
            message?: string;
            usedToday?: number;
            softLimitPerDay?: number;
          };

          if (event.type === 'error') {
            this.handleGeminiErrorCode(
              event.errorCode,
              event.message,
              undefined,
              event.model || model,
              event.retryAfterSec
            );
            if (firstAudioLatency === null) {
              return null;
            }
            break;
          }

          if (event.type === 'done') {
            if (typeof event.usedToday === 'number') this.geminiUsedToday = event.usedToday;
            if (typeof event.softLimitPerDay === 'number') {
              this.geminiSoftLimitPerDay = event.softLimitPerDay;
            }
            continue;
          }

          if (event.type === 'chunk' && event.pcmBase64) {
            const rawBytes = base64ToUint8Array(event.pcmBase64);
            if (rawBytes.byteLength < 2) continue;

            pcmChunkList.push(rawBytes);
            totalPcmBytes += rawBytes.byteLength;

            const floatSamples = pcm16BytesToFloat32(rawBytes);
            const sampleRate = event.sampleRate || 24000;
            const audioBuffer = ctx.createBuffer(1, floatSamples.length, sampleRate);
            audioBuffer.copyToChannel(floatSamples, 0);

            const src = ctx.createBufferSource();
            src.buffer = audioBuffer;
            src.playbackRate.value = playbackRate;
            src.connect(gain);
            this.activeSources.add(src);
            src.onended = () => {
              this.activeSources.delete(src);
            };

            const startAt = Math.max(ctx.currentTime + 0.015, nextPlayTime);
            src.start(startAt);
            nextPlayTime = startAt + audioBuffer.duration / playbackRate;
            lastScheduledSource = src;

            if (firstAudioLatency === null) {
              firstAudioLatency = Math.round(performance.now() - started);
              this.lastLatencyMs = firstAudioLatency;
              this.lastGenerationMs = firstAudioLatency;
              this.lastSampleRateHz = sampleRate;
              this.loadedModelLabel = `${model} (Streaming PCM)`;
              this.initState = 'ready';
              this.generationState = 'streaming';
              this.playbackState = 'playing';
              this.isGeneratingAudio = false;
              this.isSpeaking = true;
              this.activeEngine = engineId;
              this.activeGeminiModel = model;
              this.activeGeminiVoiceName = voiceName;
              this.activeKokoroVoiceId = null;
              this.activePiperVoiceId = null;
              this.geminiConfigured = true;
              this.lastError = null;
              this.lastErrorPhase = null;
              this.lastNotice =
                fallbackNotice || `${model} (${voiceName}) · Streaming neural ativo`;
              this.updateMediaSessionMetadata(
                'Transmissão ao Vivo · NarraGol AI',
                `${model} (${voiceName})`,
                true
              );
              this.notify();
            }
          }
        }
      }

      if (pcmChunkList.length === 0 || !lastScheduledSource) {
        return null;
      }

      // Aguarda término real do último chunk agendado (interrompível imediatamente)
      await new Promise<void>((resolve) => {
        let finished = false;
        const remainingMs = Math.min(
          60_000,
          Math.max(0, (nextPlayTime - ctx.currentTime) * 1000 + 35)
        );
        const doneWait = () => {
          if (finished) return;
          finished = true;
          this.activePlaybackAborters.delete(doneWait);
          window.clearTimeout(timer);
          resolve();
        };
        const timer = window.setTimeout(doneWait, remainingMs);
        this.activePlaybackAborters.add(doneWait);
      });

      if (sessionId !== this.currentPlaybackSession || this.isMuted) {
        return null;
      }

      this.isSpeaking = false;
      this.generationState = 'completed';
      this.playbackState = 'idle';
      this.updateMediaSessionMetadata('Narração em espera', 'NarraGol AI', false);

      // Salva WAV completo em cache para replay instantâneo sem gastar nova chamada API
      const mergedPcm = new Uint8Array(totalPcmBytes);
      let offset = 0;
      for (const chunk of pcmChunkList) {
        mergedPcm.set(chunk, offset);
        offset += chunk.byteLength;
      }
      const wavBuffer = wrapPcm16BytesToWav(mergedPcm, 24000);
      const totalDurationMs = Math.round(((totalPcmBytes / (24000 * 2)) * 1000) / playbackRate);
      this.lastAudioDurationMs = totalDurationMs;

      this.storeInCache(cacheKey, {
        key: cacheKey,
        blocksWavBuffers: [{ wavBuffer, pauseAfterMs: 0, durationMs: totalDurationMs }],
        totalDurationMs,
        engineUsed: engineId,
        geminiModel: model,
        geminiVoiceName: voiceName,
      });

      this.notify();
      return {
        engineUsed: engineId,
        geminiModel: model,
        geminiVoiceName: voiceName,
        latencyMs: firstAudioLatency ?? Math.round(performance.now() - started),
        audioDurationMs: totalDurationMs,
        streamed: true,
        fromCache: false,
        fallbackNotice,
      };
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        if (timedOut) {
          this.generationState = 'error';
          this.lastErrorPhase = 'network';
          this.lastError = `Tempo limite no streaming ${model} (servidor demorou para responder).`;
        }
        return null;
      }
      this.generationState = 'error';
      this.playbackState = 'error';
      this.lastErrorPhase = 'network';
      this.lastError =
        err instanceof Error
          ? `Falha no streaming Gemini (${model}): ${err.message}`
          : `Falha no streaming Gemini (${model}).`;
      return null;
    } finally {
      window.clearTimeout(requestTimeoutId);
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
      this.isGeneratingAudio = false;
      this.notify();
    }
  }

  private async synthesizeGeminiUnary(params: {
    model: GeminiTtsModelId;
    engineId: 'gemini-flash-tts' | 'gemini-flash-lite-tts';
    voiceName: GeminiVoiceName;
    spokenText: string;
    styleDirection: string;
    cacheKey: string;
    settings: NarratorSettings;
    sessionId: number;
    started: number;
    fallbackNotice?: string;
  }): Promise<VoicePlaybackMetrics | null> {
    const {
      model,
      engineId,
      voiceName,
      spokenText,
      styleDirection,
      cacheKey,
      settings,
      sessionId,
      started,
      fallbackNotice,
    } = params;

    const controller = new AbortController();
    this.activeAbortController = controller;
    this.isGeneratingAudio = true;
    this.lastError = null;
    this.notify();

    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 18_000);

    try {
      const resp = await fetch('/api/tts/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: spokenText,
          styleDirection,
          model,
          voiceName,
        }),
        signal: controller.signal,
      });

      if (!resp.ok) {
        await this.handleGeminiHttpFailure(resp, model);
        return null;
      }

      const data = (await resp.json()) as {
        audioBase64?: string;
        sampleRate?: number;
        usedToday?: number;
        softLimitPerDay?: number;
      };

      if (typeof data.usedToday === 'number') this.geminiUsedToday = data.usedToday;
      if (typeof data.softLimitPerDay === 'number') {
        this.geminiSoftLimitPerDay = data.softLimitPerDay;
      }

      if (!data.audioBase64 || sessionId !== this.currentPlaybackSession || this.isMuted) {
        return null;
      }

      const wavBytes = base64ToUint8Array(data.audioBase64);
      const sampleRate = data.sampleRate || 24000;
      const durationMs = Math.max(
        200,
        Math.round(((wavBytes.byteLength - 44) / (sampleRate * 2)) * 1000)
      );

      const latencyMs = Math.round(performance.now() - started);
      this.lastLatencyMs = latencyMs;
      this.lastGenerationMs = latencyMs;
      this.lastAudioDurationMs = durationMs;
      this.lastSampleRateHz = sampleRate;
      this.loadedModelLabel = `${model} (24 kHz PCM)`;
      this.initState = 'ready';
      this.generationState = 'completed';
      this.isGeneratingAudio = false;
      this.activeEngine = engineId;
      this.activeGeminiModel = model;
      this.activeGeminiVoiceName = voiceName;
      this.activeKokoroVoiceId = null;
      this.activePiperVoiceId = null;
      this.geminiConfigured = true;
      this.lastError = null;
      this.lastErrorPhase = null;
      this.lastNotice = fallbackNotice || `${model} (${voiceName}) ativo.`;
      this.updateMediaSessionMetadata(
        'Transmissão ao Vivo · NarraGol AI',
        `${model} (${voiceName})`,
        true
      );
      this.notify();

      this.storeInCache(cacheKey, {
        key: cacheKey,
        blocksWavBuffers: [{ wavBuffer: wavBytes.buffer, pauseAfterMs: 0, durationMs }],
        totalDurationMs: durationMs,
        engineUsed: engineId,
        geminiModel: model,
        geminiVoiceName: voiceName,
      });

      const ok = await this.playWavBuffer(wavBytes.buffer, settings, sessionId);
      if (!ok) return null;

      return {
        engineUsed: engineId,
        geminiModel: model,
        geminiVoiceName: voiceName,
        latencyMs,
        audioDurationMs: durationMs,
        streamed: false,
        fromCache: false,
        fallbackNotice,
      };
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        if (timedOut) {
          this.generationState = 'error';
          this.lastErrorPhase = 'network';
          this.lastError = `Tempo limite na resposta ${model}.`;
        }
      } else {
        this.generationState = 'error';
        this.playbackState = 'error';
        this.lastErrorPhase = 'network';
        this.lastError =
          err instanceof Error
            ? `Erro na chamada ${model}: ${err.message}`
            : `Erro na chamada ${model}.`;
      }
      return null;
    } finally {
      window.clearTimeout(timeoutId);
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
      this.isGeneratingAudio = false;
      this.notify();
    }
  }

  private async handleGeminiHttpFailure(
    resp: Response,
    model: GeminiTtsModelId
  ): Promise<void> {
    try {
      const payload = (await resp.json()) as {
        errorCode?: string;
        message?: string;
        model?: GeminiTtsModelId;
        retryAfterSec?: number;
      };
      this.handleGeminiErrorCode(
        payload.errorCode,
        payload.message,
        resp.status,
        payload.model || model,
        payload.retryAfterSec
      );
    } catch {
      this.handleGeminiErrorCode(undefined, undefined, resp.status, model);
    }
  }

  private handleGeminiErrorCode(
    errorCode?: string,
    message?: string,
    httpStatus?: number,
    model?: GeminiTtsModelId,
    retryAfterSec?: number
  ): void {
    if (errorCode === 'NOT_CONFIGURED' || httpStatus === 503) {
      this.geminiConfigured = false;
      this.lastErrorPhase = 'config';
      this.lastError =
        message || 'GEMINI_API_KEY não configurada no servidor.';
      this.lastNotice = this.lastError;
    } else if (errorCode === 'QUOTA_EXCEEDED' || httpStatus === 429) {
      const cooldownMs = Math.max(15, retryAfterSec || 60) * 1000;
      if (model) {
        this.geminiModelCooldownUntil[model] = Date.now() + cooldownMs;
      } else {
        this.geminiModelCooldownUntil['gemini-3.8-flash-tts'] = Date.now() + cooldownMs;
        this.geminiModelCooldownUntil['gemini-3.8-flash-lite-tts'] = Date.now() + cooldownMs;
      }
      this.syncCombinedGeminiQuotaFlag();
      this.lastErrorPhase = 'quota';
      this.lastError =
        message ||
        `Cota gratuita da API Gemini atingida (429 RESOURCE_EXHAUSTED${model ? ` em ${model}` : ''}).`;
      this.lastNotice = this.lastError;
    } else if (errorCode === 'INVALID_API_KEY' || httpStatus === 403) {
      this.lastErrorPhase = 'config';
      this.lastError =
        message || 'Chave GEMINI_API_KEY recusada pelo servidor.';
    } else if (message) {
      this.lastErrorPhase = 'api';
      this.lastError = message;
      this.lastNotice = message;
    }
    this.notify();
  }

  private async playWithOfflineNeuralEngine(params: {
    engine: 'kokoro-local' | 'piper-local';
    voiceId: KokoroVoiceId | PiperVoiceId;
    preparedText: string;
    profile: NarrationEmotionProfile;
    settings: NarratorSettings;
    sessionId: number;
    fallbackNotice?: string;
  }): Promise<VoicePlaybackMetrics | null> {
    const { engine, voiceId, preparedText, profile, settings, sessionId, fallbackNotice } = params;
    const started = performance.now();
    const speedMultiplier =
      settings.rate * getSpeechPaceFactor(profile, settings.intensity, engine);
    const cacheKey = this.buildOfflineCacheKey(
      engine,
      voiceId,
      profile,
      speedMultiplier,
      preparedText
    );

    const cached = this.audioCache.get(cacheKey);
    if (cached) {
      this.initState = 'ready';
      this.generationState = 'completed';
      this.activeEngine = engine;
      this.activeGeminiModel = null;
      this.activeGeminiVoiceName = null;
      this.activeKokoroVoiceId = engine === 'kokoro-local' ? (voiceId as KokoroVoiceId) : null;
      this.activePiperVoiceId = engine === 'piper-local' ? (voiceId as PiperVoiceId) : null;
      this.loadedModelLabel =
        engine === 'kokoro-local'
          ? `${KOKORO_MODEL_INFO.modelId} (${KOKORO_MODEL_INFO.quantization})`
          : `Piper VITS (${voiceId})`;
      this.lastSampleRateHz = engine === 'kokoro-local' ? 24000 : 22050;
      this.lastError = null;
      this.lastErrorPhase = null;
      this.lastAudioDurationMs = cached.totalDurationMs;
      this.lastGenerationMs = 1;
      this.lastNotice =
        fallbackNotice ||
        `${engine === 'kokoro-local' ? 'Kokoro-82M' : 'Piper'} (${voiceId}) offline · cache imediato.`;
      this.updateMediaSessionMetadata(
        'Transmissão ao Vivo · NarraGol AI',
        `${engine === 'kokoro-local' ? 'Kokoro-82M' : 'Piper'} (${voiceId})`,
        true
      );
      this.notify();

      for (const block of cached.blocksWavBuffers) {
        if (sessionId !== this.currentPlaybackSession || this.isMuted) return null;
        const ok = await this.playWavBuffer(block.wavBuffer, settings, sessionId);
        if (!ok) return null;
        if (block.pauseAfterMs > 0) {
          await this.waitPause(block.pauseAfterMs, sessionId);
        }
      }

      const latencyMs = Math.round(performance.now() - started);
      this.lastLatencyMs = latencyMs;
      this.updateMediaSessionMetadata('Narração em espera', 'NarraGol AI', false);
      this.notify();
      return {
        engineUsed: engine,
        kokoroVoiceId: engine === 'kokoro-local' ? (voiceId as KokoroVoiceId) : undefined,
        piperVoiceId: engine === 'piper-local' ? (voiceId as PiperVoiceId) : undefined,
        latencyMs,
        audioDurationMs: cached.totalDurationMs,
        fromCache: true,
        fallbackNotice,
      };
    }

    const blocks = segmentNarrationBlocks(
      preparedText,
      profile,
      settings.goalCelebrationDuration
    );
    if (blocks.length === 0) return null;

    const needsSessionLoad =
      engine === 'kokoro-local'
        ? !kokoroWebEngine.isSessionLoaded()
        : !piperWebEngine.isSessionLoaded(voiceId as PiperVoiceId);

    this.initState = needsSessionLoad ? 'loading_model' : 'ready';
    this.generationState = 'phonemizing';
    this.isGeneratingAudio = true;
    this.lastError = null;
    this.lastErrorPhase = null;
    this.notify();

    const generatedBlocks: Array<{
      wavBuffer: ArrayBuffer;
      pauseAfterMs: number;
      durationMs: number;
    }> = [];
    let firstAudioLatency: number | null = null;
    let totalDurationMs = 0;
    let totalSynthesisMs = 0;

    try {
      for (let i = 0; i < blocks.length; i++) {
        if (sessionId !== this.currentPlaybackSession || this.isMuted) {
          return null;
        }

        const block = blocks[i];
        this.generationState = 'synthesizing';
        this.notify();

        const synth =
          engine === 'kokoro-local'
            ? await kokoroWebEngine.synthesizeWav({
                voiceId: voiceId as KokoroVoiceId,
                text: block.text,
                speed: speedMultiplier,
              })
            : await piperWebEngine.synthesizeWav({
                voiceId: voiceId as PiperVoiceId,
                text: block.text,
                speedMultiplier,
              });

        const blockGenMs =
          'generationMs' in synth && typeof synth.generationMs === 'number'
            ? synth.generationMs
            : Math.round(performance.now() - started);
        totalSynthesisMs += blockGenMs;

        if (sessionId !== this.currentPlaybackSession || this.isMuted) {
          return null;
        }

        generatedBlocks.push({
          wavBuffer: synth.wavBuffer,
          pauseAfterMs: block.pauseAfterMs,
          durationMs: synth.durationMs,
        });
        totalDurationMs += synth.durationMs + block.pauseAfterMs;

        if (firstAudioLatency === null) {
          firstAudioLatency = Math.round(performance.now() - started);
          this.initState = 'ready';
          this.lastLatencyMs = firstAudioLatency;
          this.lastGenerationMs = totalSynthesisMs;
          this.lastSampleRateHz = synth.sampleRate;
          this.loadedModelLabel =
            engine === 'kokoro-local'
              ? `${KOKORO_MODEL_INFO.modelId} (${KOKORO_MODEL_INFO.quantization})`
              : `Piper VITS (${voiceId})`;
          this.isGeneratingAudio = false;
          this.activeEngine = engine;
          this.activeGeminiModel = null;
          this.activeGeminiVoiceName = null;
          this.activeKokoroVoiceId = engine === 'kokoro-local' ? (voiceId as KokoroVoiceId) : null;
          this.activePiperVoiceId = engine === 'piper-local' ? (voiceId as PiperVoiceId) : null;
          this.lastNotice =
            fallbackNotice ||
            (engine === 'kokoro-local'
              ? `Kokoro-82M offline (${voiceId}) ativo · ${synth.sampleRate} Hz`
              : `Piper offline (${voiceId}) ativo · ${synth.sampleRate} Hz`);
          this.updateMediaSessionMetadata(
            'Transmissão ao Vivo · NarraGol AI',
            `${engine === 'kokoro-local' ? 'Kokoro-82M' : 'Piper'} (${voiceId})`,
            true
          );
          this.notify();
        }

        const played = await this.playWavBuffer(synth.wavBuffer, settings, sessionId);
        if (!played) return null;

        if (block.pauseAfterMs > 0) {
          await this.waitPause(block.pauseAfterMs, sessionId);
        }
      }

      this.generationState = 'completed';
      this.lastGenerationMs = totalSynthesisMs;
      this.lastAudioDurationMs = totalDurationMs;
      this.updateMediaSessionMetadata('Narração em espera', 'NarraGol AI', false);
      this.storeInCache(cacheKey, {
        key: cacheKey,
        blocksWavBuffers: generatedBlocks,
        totalDurationMs,
        engineUsed: engine,
        kokoroVoiceId: engine === 'kokoro-local' ? (voiceId as KokoroVoiceId) : undefined,
        piperVoiceId: engine === 'piper-local' ? (voiceId as PiperVoiceId) : undefined,
      });

      return {
        engineUsed: engine,
        kokoroVoiceId: engine === 'kokoro-local' ? (voiceId as KokoroVoiceId) : undefined,
        piperVoiceId: engine === 'piper-local' ? (voiceId as PiperVoiceId) : undefined,
        latencyMs: firstAudioLatency ?? Math.round(performance.now() - started),
        audioDurationMs: totalDurationMs,
        fromCache: false,
        fallbackNotice,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      let phase = 'inference';
      if (/fonem|espeak|WASM|Dicionário/i.test(msg)) phase = 'phonemizer';
      else if (/ausente|incompleto|inválido|corrompido|Embedding|Tokenizer/i.test(msg)) phase = 'integrity';
      else if (/memory|OOM|allocation|RangeError/i.test(msg)) phase = 'memory';

      this.activeEngine = 'idle';
      this.initState = phase === 'integrity' ? 'error' : this.initState === 'loading_model' ? 'error' : this.initState;
      this.generationState = 'error';
      this.playbackState = 'error';
      this.lastErrorPhase = phase;
      this.lastNotice = null;
      this.lastError = `Erro real em ${engine === 'kokoro-local' ? 'Kokoro-82M' : 'Piper'} (${phase}): ${msg}`;
      return null;
    } finally {
      this.isGeneratingAudio = false;
      this.notify();
    }
  }

  private async waitPause(ms: number, sessionId: number): Promise<void> {
    if (ms <= 0 || sessionId !== this.currentPlaybackSession || this.isMuted) return;
    await new Promise<void>((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        this.activePlaybackAborters.delete(done);
        window.clearTimeout(timer);
        resolve();
      };
      const timer = window.setTimeout(done, ms);
      this.activePlaybackAborters.add(done);
    });
  }

  private async playWavBuffer(
    wavBuffer: ArrayBuffer,
    settings: NarratorSettings,
    sessionId: number
  ): Promise<boolean> {
    const ctx = await this.ensureRunningAudioContext();
    if (!ctx || !this.compressorNode) {
      return this.playWavWithHtmlAudio(wavBuffer, settings, sessionId);
    }

    try {
      this.playbackState = 'decoding';
      this.notify();

      const bufferCopy = wavBuffer.slice(0);
      const decoded = await ctx.decodeAudioData(bufferCopy);
      if (sessionId !== this.currentPlaybackSession || this.isMuted) {
        this.playbackState = 'idle';
        return false;
      }

      const gain = ctx.createGain();
      const now = ctx.currentTime;
      const targetVol = Math.min(1, Math.max(0.05, settings.volume));
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(targetVol, now + 0.015);
      gain.connect(this.compressorNode);
      this.activeGainNode = gain;

      const source = ctx.createBufferSource();
      source.buffer = decoded;
      const playbackRate = Math.min(1.22, Math.max(0.85, settings.rate));
      source.playbackRate.value = playbackRate;
      source.connect(gain);
      this.activeSources.add(source);

      this.isSpeaking = true;
      this.playbackState = 'playing';
      this.notify();

      return await new Promise<boolean>((resolve) => {
        let settled = false;
        const maxDurationMs = Math.max(
          5000,
          Math.round((decoded.duration / playbackRate) * 1000) + 2500
        );

        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          this.activePlaybackAborters.delete(abortHandler);
          window.clearTimeout(safetyTimer);
          this.activeSources.delete(source);
          try {
            source.disconnect();
            source.buffer = null;
            gain.disconnect();
          } catch {
            // Já desconectado
          }
          if (this.activeGainNode === gain) {
            this.activeGainNode = null;
          }
          if (sessionId === this.currentPlaybackSession) {
            this.isSpeaking = false;
            this.playbackState = 'idle';
            this.notify();
          }
          resolve(ok && sessionId === this.currentPlaybackSession);
        };

        const abortHandler = () => finish(false);
        const safetyTimer = window.setTimeout(() => finish(true), maxDurationMs);
        this.activePlaybackAborters.add(abortHandler);

        source.onended = () => finish(true);
        source.start(now);
      });
    } catch {
      return this.playWavWithHtmlAudio(wavBuffer, settings, sessionId);
    }
  }

  private async playWavWithHtmlAudio(
    wavBuffer: ArrayBuffer,
    settings: NarratorSettings,
    sessionId: number
  ): Promise<boolean> {
    const blob = new Blob([wavBuffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = Math.min(1, Math.max(0, settings.volume));
    audio.playbackRate = Math.min(1.22, Math.max(0.85, settings.rate));
    this.currentHtmlAudio = audio;

    this.isSpeaking = true;
    this.playbackState = 'playing';
    this.notify();

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const cleanup = (ok: boolean, errorMsg?: string) => {
        if (settled) return;
        settled = true;
        this.activePlaybackAborters.delete(abortHandler);
        window.clearTimeout(safetyTimer);
        URL.revokeObjectURL(url);
        if (this.currentHtmlAudio === audio) {
          this.currentHtmlAudio = null;
        }
        if (sessionId === this.currentPlaybackSession) {
          this.isSpeaking = false;
          this.playbackState = ok ? 'idle' : 'error';
          if (errorMsg) {
            this.lastErrorPhase = 'playback';
            this.lastError = errorMsg;
          }
          this.notify();
        }
        resolve(ok && sessionId === this.currentPlaybackSession);
      };

      const abortHandler = () => cleanup(false);
      const safetyTimer = window.setTimeout(() => cleanup(true), 45_000);
      this.activePlaybackAborters.add(abortHandler);

      audio.onended = () => cleanup(true);
      audio.onerror = () => cleanup(false, 'Erro do elemento HTMLAudio ao decodificar/reproduzir WAV.');
      audio.play().catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        cleanup(false, `Reprodução de áudio bloqueada ou falhou (${msg}). Toque na tela para liberar.`);
      });
    });
  }

  private async playOfflineSystemTts(
    preparedText: string,
    profile: NarrationEmotionProfile,
    settings: NarratorSettings,
    sessionId: number,
    fallbackNotice?: string
  ): Promise<VoicePlaybackMetrics | null> {
    if (!this.isOfflineTtsSupported()) {
      this.initState = 'error';
      this.generationState = 'error';
      this.playbackState = 'error';
      this.lastErrorPhase = 'init';
      this.lastError = 'Nenhum motor de voz disponível neste dispositivo.';
      this.notify();
      return null;
    }

    const started = performance.now();
    this.activeEngine = 'android-offline-tts';
    this.activeGeminiModel = null;
    this.activeGeminiVoiceName = null;
    this.activeKokoroVoiceId = null;
    this.activePiperVoiceId = null;
    this.initState = 'ready';
    this.generationState = 'synthesizing';
    this.lastNotice = fallbackNotice || 'Voz padrão offline do sistema / Android ativa.';
    this.notify();

    // Evita bug conhecido do Chromium onde cancel() + speak() síncronos descartam a fala seguinte
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignora
      }
      await this.waitPause(45, sessionId);
      if (sessionId !== this.currentPlaybackSession || this.isMuted) {
        return null;
      }
    }

    if (window.speechSynthesis.paused) {
      try {
        window.speechSynthesis.resume();
      } catch {
        // Ignora
      }
    }

    return await new Promise<VoicePlaybackMetrics | null>((resolve) => {
      let settled = false;
      let startTimer = 0;
      let safetyTimer = 0;

      const cleanupTimers = () => {
        window.clearTimeout(startTimer);
        window.clearTimeout(safetyTimer);
        this.activePlaybackAborters.delete(abortHandler);
      };

      const finish = (metrics: VoicePlaybackMetrics | null) => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        if (sessionId === this.currentPlaybackSession) {
          this.isSpeaking = false;
          if (metrics) {
            this.playbackState = 'idle';
            this.generationState = 'completed';
          }
          this.notify();
        }
        resolve(metrics);
      };

      const abortHandler = () => finish(null);
      this.activePlaybackAborters.add(abortHandler);

      try {
        const utterance = new SpeechSynthesisUtterance(preparedText);
        utterance.lang = 'pt-BR';
        utterance.volume = Math.min(1, Math.max(0, settings.volume));

        const paceFactor = getSpeechPaceFactor(profile, settings.intensity, 'android-offline-tts');
        utterance.rate = Math.min(1.4, Math.max(0.75, settings.rate * paceFactor));
        utterance.pitch = Math.min(1.25, Math.max(0.8, settings.pitch));

        const available = this.getVoices();
        const selectedVoice = settings.voiceURI
          ? available.find((v) => v.voiceURI === settings.voiceURI)
          : this.getPtBrVoices()[0] || available[0];

        if (selectedVoice) {
          utterance.voice = selectedVoice;
          utterance.lang = selectedVoice.lang || 'pt-BR';
        }

        let startedSpeaking = false;
        const maxDurationMs = Math.min(45_000, Math.max(9_000, preparedText.length * 165));

        utterance.onstart = () => {
          if (settled || sessionId !== this.currentPlaybackSession) return;
          startedSpeaking = true;
          window.clearTimeout(startTimer);
          this.isSpeaking = true;
          this.generationState = 'completed';
          this.playbackState = 'playing';
          const lat = Math.round(performance.now() - started);
          this.lastLatencyMs = lat;
          this.lastGenerationMs = lat;
          this.lastError = null;
          this.lastErrorPhase = null;
          this.notify();
        };

        utterance.onend = () => {
          const totalMs = Math.round(performance.now() - started);
          if (sessionId === this.currentPlaybackSession) {
            this.lastAudioDurationMs = totalMs;
          }
          finish(
            sessionId === this.currentPlaybackSession
              ? {
                  engineUsed: 'android-offline-tts',
                  latencyMs: this.lastLatencyMs ?? totalMs,
                  audioDurationMs: totalMs,
                  fromCache: false,
                  fallbackNotice,
                }
              : null
          );
        };

        utterance.onerror = (event) => {
          this.playbackState = 'error';
          if (event.error !== 'interrupted' && event.error !== 'canceled') {
            this.lastErrorPhase = 'playback';
            this.lastError =
              event.error === 'not-allowed'
                ? 'Áudio bloqueado pelo navegador. Clique em Iniciar ou Testar Voz.'
                : `Falha na síntese do sistema (${event.error}). Baixe o Kokoro-82M em Diagnóstico para narração local garantida.`;
          }
          finish(null);
        };

        // Se o navegador não iniciar fala em 2.8s (ex.: ambiente sem sintetizador nativo instalado)
        startTimer = window.setTimeout(() => {
          if (settled || startedSpeaking) return;
          if (!window.speechSynthesis.speaking) {
            try {
              window.speechSynthesis.cancel();
            } catch {
              // Ignora
            }
            this.playbackState = 'error';
            this.lastErrorPhase = 'playback';
            this.lastError =
              available.length === 0
                ? 'Nenhuma voz offline instalada no sistema/navegador para SpeechSynthesis. Baixe o Kokoro-82M na aba Diagnóstico para narração neural local.'
                : 'O sintetizador nativo do navegador não respondeu ao comando de fala. Tente clicar novamente ou use o Kokoro-82M offline.';
            finish(null);
          }
        }, 2800);

        // Proteção contra navegador que não dispara onend ao terminar
        safetyTimer = window.setTimeout(() => {
          const totalMs = Math.round(performance.now() - started);
          finish({
            engineUsed: 'android-offline-tts',
            latencyMs: this.lastLatencyMs ?? Math.min(250, totalMs),
            audioDurationMs: totalMs,
            fromCache: false,
            fallbackNotice,
          });
        }, maxDurationMs);

        window.speechSynthesis.speak(utterance);
      } catch (err) {
        this.playbackState = 'error';
        this.lastErrorPhase = 'playback';
        this.lastError =
          err instanceof Error
            ? `Erro no TTS do sistema: ${err.message}`
            : 'Não foi possível reproduzir o áudio offline neste navegador.';
        finish(null);
      }
    });
  }
}

export const humanVoiceEngine = new HumanVoiceEngine();
