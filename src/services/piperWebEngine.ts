import * as ort from 'onnxruntime-web/wasm';
import {
  AssetCheckDetail,
  ModelDownloadProgress,
  PIPER_RUNTIME_INFO,
  PIPER_VOICES,
  PiperVoiceCatalogEntry,
  PiperVoiceId,
} from '../types/narragol';

interface PiperModelConfig {
  audio: {
    sample_rate: number;
  };
  espeak: {
    voice: string;
  };
  inference: {
    noise_scale: number;
    length_scale: number;
    noise_w: number;
  };
  speaker_id_map?: Record<string, number>;
}

interface PhonemizerModule {
  callMain: (args: string[]) => void;
}

type CreatePiperPhonemizeFn = (moduleArg: Record<string, unknown>) => Promise<PhonemizerModule>;

const CACHE_NAME = 'narragol-piper-offline-v1';
const OPFS_DIR = 'narragol-piper';

function encodePcmToWavBuffer(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numChannels = 1;
  const headerLength = 44;
  const view = new DataView(new ArrayBuffer(samples.length * 2 + headerLength));

  // RIFF header
  view.setUint32(0, 0x46464952, true); // "RIFF"
  view.setUint32(4, view.buffer.byteLength - 8, true);
  view.setUint32(8, 0x45564157, true); // "WAVE"
  view.setUint32(12, 0x20746d66, true); // "fmt "
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x61746164, true); // "data"
  view.setUint32(40, samples.length * 2, true);

  let offset = headerLength;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    if (v >= 1) {
      view.setInt16(offset, 32767, true);
    } else if (v <= -1) {
      view.setInt16(offset, -32768, true);
    } else {
      view.setInt16(offset, (v * 32767) | 0, true);
    }
    offset += 2;
  }

  return view.buffer;
}

class PiperWebEngine {
  private ortConfigured = false;
  private phonemizerFactory: CreatePiperPhonemizeFn | null = null;
  private phonemizerWasmBuffer: ArrayBuffer | null = null;
  private phonemizerDataBuffer: ArrayBuffer | null = null;

  private loadedSessions: Map<PiperVoiceId, ort.InferenceSession> = new Map();
  private loadedConfigs: Map<PiperVoiceId, PiperModelConfig> = new Map();
  private activeDownloads: Map<PiperVoiceId, Promise<void>> = new Map();

  public isBrowserSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const hasWasm = typeof WebAssembly === 'object';
    const hasCacheOrOpfs =
      'caches' in window ||
      (typeof navigator !== 'undefined' &&
        'storage' in navigator &&
        typeof navigator.storage.getDirectory === 'function');
    return hasWasm && hasCacheOrOpfs;
  }

  private getCatalogEntry(voiceId: PiperVoiceId): PiperVoiceCatalogEntry {
    const entry = PIPER_VOICES.find((v) => v.id === voiceId);
    if (!entry) {
      throw new Error(`Modelo Piper desconhecido: ${voiceId}`);
    }
    return entry;
  }

  private configureOrt(): void {
    if (this.ortConfigured) return;
    this.ortConfigured = true;
    if (ort.env) {
      if ('allowLocalModels' in ort.env) {
        (ort.env as unknown as { allowLocalModels: boolean }).allowLocalModels = false;
      }
      if (ort.env.wasm) {
        // Evita erro de SharedArrayBuffer em iframes sem COOP/COEP
        ort.env.wasm.numThreads =
          typeof self !== 'undefined' && self.crossOriginIsolated
            ? Math.min(2, navigator.hardwareConcurrency || 2)
            : 1;
        ort.env.wasm.proxy = false;
        ort.env.wasm.wasmPaths = '/vendor/ort/';
      }
    }
  }

  private async openCache(): Promise<Cache | null> {
    if (typeof window === 'undefined' || !('caches' in window)) return null;
    try {
      return await window.caches.open(CACHE_NAME);
    } catch {
      return null;
    }
  }

  private async readOpfsFile(filename: string): Promise<ArrayBuffer | null> {
    try {
      if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
        return null;
      }
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(OPFS_DIR);
      const handle = await dir.getFileHandle(filename);
      const file = await handle.getFile();
      return await file.arrayBuffer();
    } catch {
      return null;
    }
  }

  private async writeOpfsFile(filename: string, buffer: ArrayBuffer): Promise<void> {
    try {
      if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
        return;
      }
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(OPFS_DIR, { create: true });
      const handle = await dir.getFileHandle(filename, { create: true });
      const writable = await handle.createWritable();
      await writable.write(buffer);
      await writable.close();
    } catch {
      // OPFS opcional; CacheStorage já garante persistência offline
    }
  }

  private async removeOpfsFile(filename: string): Promise<void> {
    try {
      if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
        return;
      }
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(OPFS_DIR);
      await dir.removeEntry(filename);
    } catch {
      // Arquivo pode não existir no OPFS
    }
  }

  private async readStoredBytes(url: string, opfsName: string): Promise<ArrayBuffer | null> {
    const cache = await this.openCache();
    if (cache) {
      const match = await cache.match(url);
      if (match) {
        return await match.arrayBuffer();
      }
    }
    return this.readOpfsFile(opfsName);
  }

  private async writeStoredBytes(
    url: string,
    opfsName: string,
    buffer: ArrayBuffer,
    contentType: string
  ): Promise<void> {
    const cache = await this.openCache();
    if (cache) {
      try {
        await cache.put(
          url,
          new Response(buffer.slice(0), {
            headers: { 'Content-Type': contentType },
          })
        );
      } catch {
        // Segue para OPFS
      }
    }
    await this.writeOpfsFile(opfsName, buffer.slice(0));
  }

  private async deleteStoredBytes(url: string, opfsName: string): Promise<void> {
    const cache = await this.openCache();
    if (cache) {
      try {
        await cache.delete(url);
      } catch {
        // Ignora
      }
    }
    await this.removeOpfsFile(opfsName);
  }

  public async inspectAssets(voiceId: PiperVoiceId): Promise<{
    allValid: boolean;
    assets: AssetCheckDetail[];
  }> {
    const entry = this.getCatalogEntry(voiceId);
    const [onnxBuf, jsonBuf, wasmBuf, dataBuf] = await Promise.all([
      this.readStoredBytes(entry.onnxUrl, `${entry.id}.onnx`),
      this.readStoredBytes(entry.jsonUrl, `${entry.id}.onnx.json`),
      this.readStoredBytes(PIPER_RUNTIME_INFO.phonemizeWasmUrl, 'piper_phonemize.wasm'),
      this.readStoredBytes(PIPER_RUNTIME_INFO.phonemizeDataUrl, 'piper_phonemize.data'),
    ]);

    const onnxCheck: AssetCheckDetail = !onnxBuf
      ? {
          name: `${entry.id}.onnx`,
          present: false,
          valid: false,
          actualBytes: 0,
          expectedBytes: entry.onnxBytes,
          detail: 'Não baixado localmente.',
        }
      : {
          name: `${entry.id}.onnx`,
          present: true,
          valid: onnxBuf.byteLength >= 40_000_000,
          actualBytes: onnxBuf.byteLength,
          expectedBytes: entry.onnxBytes,
          detail:
            onnxBuf.byteLength >= 40_000_000
              ? `Íntegro (${(onnxBuf.byteLength / 1_048_576).toFixed(1)} MB).`
              : `Arquivo incompleto (${(onnxBuf.byteLength / 1_048_576).toFixed(1)} MB).`,
        };

    let jsonValid = false;
    let jsonDetail = 'Não baixado localmente.';
    if (jsonBuf) {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(jsonBuf)) as PiperModelConfig;
        jsonValid = Boolean(parsed.audio?.sample_rate && parsed.espeak?.voice);
        jsonDetail = jsonValid
          ? `Configuração válida (${parsed.audio.sample_rate} Hz · ${parsed.espeak.voice}).`
          : 'JSON sem campos audio/espeak.';
      } catch {
        jsonDetail = 'Arquivo .onnx.json corrompido.';
      }
    }

    const jsonCheck: AssetCheckDetail = {
      name: `${entry.id}.onnx.json`,
      present: Boolean(jsonBuf),
      valid: jsonValid,
      actualBytes: jsonBuf?.byteLength || 0,
      expectedBytes: entry.jsonBytes,
      detail: jsonDetail,
    };

    const wasmBytes = wasmBuf ? new Uint8Array(wasmBuf.slice(0, 4)) : null;
    const wasmValid = Boolean(
      wasmBuf &&
        wasmBuf.byteLength >= 400_000 &&
        wasmBytes &&
        wasmBytes[0] === 0x00 &&
        wasmBytes[1] === 0x61 &&
        wasmBytes[2] === 0x73 &&
        wasmBytes[3] === 0x6d
    );
    const wasmCheck: AssetCheckDetail = {
      name: 'piper_phonemize.wasm',
      present: Boolean(wasmBuf),
      valid: wasmValid,
      actualBytes: wasmBuf?.byteLength || 0,
      expectedBytes: 635_212,
      detail: !wasmBuf
        ? 'Não baixado localmente.'
        : wasmValid
          ? `Binário WASM válido (${(wasmBuf.byteLength / 1024).toFixed(0)} KB).`
          : 'WASM inválido ou corrompido.',
    };

    const dataCheck: AssetCheckDetail = {
      name: 'piper_phonemize.data',
      present: Boolean(dataBuf),
      valid: Boolean(dataBuf && dataBuf.byteLength >= 10_000_000),
      actualBytes: dataBuf?.byteLength || 0,
      expectedBytes: 18_077_249,
      detail: !dataBuf
        ? 'Não baixado localmente.'
        : dataBuf.byteLength >= 10_000_000
          ? `Íntegro (${(dataBuf.byteLength / 1_048_576).toFixed(1)} MB).`
          : `Incompleto (${(dataBuf.byteLength / 1_048_576).toFixed(1)} MB).`,
    };

    const assets = [onnxCheck, jsonCheck, wasmCheck, dataCheck];
    return { allValid: assets.every((a) => a.present && a.valid), assets };
  }

  public isSessionLoaded(voiceId: PiperVoiceId): boolean {
    return this.loadedSessions.has(voiceId) && this.loadedConfigs.has(voiceId);
  }

  public releaseMemory(): void {
    this.loadedSessions.forEach((session) => {
      const s = session as unknown as { release?: () => Promise<void> };
      void s.release?.();
    });
    this.loadedSessions.clear();
  }

  public async verifyAndPreload(voiceId: PiperVoiceId): Promise<{
    ok: boolean;
    error?: string;
    initMs: number;
  }> {
    const started = performance.now();
    try {
      const inspection = await this.inspectAssets(voiceId);
      const invalid = inspection.assets.filter((a) => !a.present || !a.valid);
      if (invalid.length > 0) {
        return {
          ok: false,
          error: `Arquivos pendentes ou inválidos no Piper (${voiceId}): ${invalid
            .map((i) => `${i.name} (${i.detail})`)
            .join('; ')}`,
          initMs: Math.round(performance.now() - started),
        };
      }
      await this.ensurePhonemizerLoaded();
      await this.ensureModelSession(voiceId);
      return { ok: true, initMs: Math.round(performance.now() - started) };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        initMs: Math.round(performance.now() - started),
      };
    }
  }

  public async getStoredVoiceIds(): Promise<PiperVoiceId[]> {
    const found: PiperVoiceId[] = [];
    for (const voice of PIPER_VOICES) {
      const [onnxBuf, jsonBuf] = await Promise.all([
        this.readStoredBytes(voice.onnxUrl, `${voice.id}.onnx`),
        this.readStoredBytes(voice.jsonUrl, `${voice.id}.onnx.json`),
      ]);
      if (onnxBuf && onnxBuf.byteLength >= 40_000_000 && jsonBuf && jsonBuf.byteLength >= 500) {
        found.push(voice.id);
      }
    }
    return found;
  }

  public async isRuntimeCached(): Promise<boolean> {
    const [wasmBuf, dataBuf] = await Promise.all([
      this.readStoredBytes(PIPER_RUNTIME_INFO.phonemizeWasmUrl, 'piper_phonemize.wasm'),
      this.readStoredBytes(PIPER_RUNTIME_INFO.phonemizeDataUrl, 'piper_phonemize.data'),
    ]);
    if (!wasmBuf || wasmBuf.byteLength < 400_000) return false;
    if (!dataBuf || dataBuf.byteLength < 10_000_000) return false;
    const h = new Uint8Array(wasmBuf.slice(0, 4));
    return h[0] === 0x00 && h[1] === 0x61 && h[2] === 0x73 && h[3] === 0x6d;
  }

  private async isAssetPresent(url: string, opfsName: string): Promise<boolean> {
    const cache = await this.openCache();
    if (cache) {
      try {
        const match = await cache.match(url);
        if (match) return true;
      } catch {
        // fallback para OPFS
      }
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(OPFS_DIR);
        await dir.getFileHandle(opfsName);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  private async fetchWithProgress(
    url: string,
    expectedBytes: number,
    onProgress?: (loaded: number, total: number) => void
  ): Promise<ArrayBuffer> {
    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`Falha ao baixar arquivo (${resp.status}): ${url}`);
    }

    const total = Number(resp.headers.get('Content-Length') || 0) || expectedBytes;
    if (!resp.body) {
      const buf = await resp.arrayBuffer();
      onProgress?.(buf.byteLength, buf.byteLength);
      return buf;
    }

    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.length;
        onProgress?.(loaded, total);
      }
    }

    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    return merged.buffer;
  }

  /**
   * Baixa o modelo Piper somente após autorização explícita do usuário na interface.
   * Salva em CacheStorage + OPFS para narração 100% offline nas próximas execuções.
   */
  public async downloadVoiceWithConsent(
    voiceId: PiperVoiceId,
    onProgress?: (progress: ModelDownloadProgress) => void
  ): Promise<void> {
    const existing = this.activeDownloads.get(voiceId);
    if (existing) return existing;

    const task = (async () => {
      const entry = this.getCatalogEntry(voiceId);

      // 1) Runtime fonético piper_phonemize (baixado uma única vez)
      const hasWasm = await this.isAssetPresent(
        PIPER_RUNTIME_INFO.phonemizeWasmUrl,
        'piper_phonemize.wasm'
      );
      if (!hasWasm) {
        const wasmBuf = await this.fetchWithProgress(
          PIPER_RUNTIME_INFO.phonemizeWasmUrl,
          635_212,
          (loaded, total) => {
            onProgress?.({
              targetId: voiceId,
              phase: 'runtime',
              loadedBytes: loaded,
              totalBytes: total,
              percent: Math.min(99, Math.round((loaded / Math.max(1, total)) * 100)),
            });
          }
        );
        await this.writeStoredBytes(
          PIPER_RUNTIME_INFO.phonemizeWasmUrl,
          'piper_phonemize.wasm',
          wasmBuf,
          'application/wasm'
        );
        this.phonemizerWasmBuffer = wasmBuf;
      }

      const hasData = await this.isAssetPresent(
        PIPER_RUNTIME_INFO.phonemizeDataUrl,
        'piper_phonemize.data'
      );
      if (!hasData) {
        const dataBuf = await this.fetchWithProgress(
          PIPER_RUNTIME_INFO.phonemizeDataUrl,
          18_077_249,
          (loaded, total) => {
            onProgress?.({
              targetId: voiceId,
              phase: 'runtime',
              loadedBytes: loaded,
              totalBytes: total,
              percent: Math.min(99, Math.round((loaded / Math.max(1, total)) * 100)),
            });
          }
        );
        await this.writeStoredBytes(
          PIPER_RUNTIME_INFO.phonemizeDataUrl,
          'piper_phonemize.data',
          dataBuf,
          'application/octet-stream'
        );
        this.phonemizerDataBuffer = dataBuf;
      }

      // 2) Configuração JSON do modelo (.onnx.json)
      onProgress?.({
        targetId: voiceId,
        phase: 'config',
        loadedBytes: 0,
        totalBytes: entry.jsonBytes,
        percent: 5,
      });
      const jsonBuf = await this.fetchWithProgress(entry.jsonUrl, entry.jsonBytes);
      await this.writeStoredBytes(
        entry.jsonUrl,
        `${entry.id}.onnx.json`,
        jsonBuf,
        'application/json'
      );

      // 3) Pesos neurais ONNX (~63,2 MB)
      const onnxBuf = await this.fetchWithProgress(
        entry.onnxUrl,
        entry.onnxBytes,
        (loaded, total) => {
          onProgress?.({
            targetId: voiceId,
            phase: 'model',
            loadedBytes: loaded,
            totalBytes: total,
            percent: Math.min(100, Math.round((loaded / Math.max(1, total)) * 100)),
          });
        }
      );
      await this.writeStoredBytes(
        entry.onnxUrl,
        `${entry.id}.onnx`,
        onnxBuf,
        'application/octet-stream'
      );

      // Pré-carrega o JSON e invalida sessão anterior caso houvesse
      const configText = new TextDecoder().decode(jsonBuf);
      this.loadedConfigs.set(voiceId, JSON.parse(configText) as PiperModelConfig);
      this.loadedSessions.delete(voiceId);
    })();

    this.activeDownloads.set(voiceId, task);
    try {
      await task;
    } finally {
      this.activeDownloads.delete(voiceId);
    }
  }

  public async removeVoice(voiceId: PiperVoiceId): Promise<void> {
    const entry = this.getCatalogEntry(voiceId);
    this.loadedSessions.delete(voiceId);
    this.loadedConfigs.delete(voiceId);
    await this.deleteStoredBytes(entry.onnxUrl, `${entry.id}.onnx`);
    await this.deleteStoredBytes(entry.jsonUrl, `${entry.id}.onnx.json`);
  }

  private async ensurePhonemizerLoaded(): Promise<CreatePiperPhonemizeFn> {
    if (!this.phonemizerFactory) {
      const mod = (await import(
        /* @vite-ignore */ PIPER_RUNTIME_INFO.phonemizeJsUrl
      )) as { createPiperPhonemize: CreatePiperPhonemizeFn };
      this.phonemizerFactory = mod.createPiperPhonemize;
    }

    if (!this.phonemizerWasmBuffer) {
      const storedWasm = await this.readStoredBytes(
        PIPER_RUNTIME_INFO.phonemizeWasmUrl,
        'piper_phonemize.wasm'
      );
      if (!storedWasm) {
        throw new Error('Runtime fonético Piper não baixado localmente.');
      }
      this.phonemizerWasmBuffer = storedWasm;
    }

    if (!this.phonemizerDataBuffer) {
      const storedData = await this.readStoredBytes(
        PIPER_RUNTIME_INFO.phonemizeDataUrl,
        'piper_phonemize.data'
      );
      if (!storedData) {
        throw new Error('Dicionário eSpeak-NG Piper não baixado localmente.');
      }
      this.phonemizerDataBuffer = storedData;
    }

    return this.phonemizerFactory;
  }

  private async ensureModelSession(
    voiceId: PiperVoiceId
  ): Promise<{ session: ort.InferenceSession; config: PiperModelConfig }> {
    this.configureOrt();

    const cachedSession = this.loadedSessions.get(voiceId);
    const cachedConfig = this.loadedConfigs.get(voiceId);
    if (cachedSession && cachedConfig) {
      return { session: cachedSession, config: cachedConfig };
    }

    const entry = this.getCatalogEntry(voiceId);

    const jsonBytes = await this.readStoredBytes(entry.jsonUrl, `${entry.id}.onnx.json`);
    const onnxBytes = await this.readStoredBytes(entry.onnxUrl, `${entry.id}.onnx`);

    if (!jsonBytes || !onnxBytes || onnxBytes.byteLength < 40_000_000) {
      throw new Error(`Modelo Piper ${voiceId} ausente ou incompleto localmente.`);
    }

    const config = JSON.parse(new TextDecoder().decode(jsonBytes)) as PiperModelConfig;
    const session = await ort.InferenceSession.create(new Uint8Array(onnxBytes), {
      executionProviders: ['wasm'],
    });

    this.loadedConfigs.set(voiceId, config);
    this.loadedSessions.set(voiceId, session);

    return { session, config };
  }

  private async textToPhonemeIds(text: string, espeakVoice: string): Promise<number[]> {
    const createPiperPhonemize = await this.ensurePhonemizerLoaded();
    const wasmCopy = this.phonemizerWasmBuffer!.slice(0);
    const dataCopy = this.phonemizerDataBuffer!.slice(0);
    const input = JSON.stringify([{ text: text.trim() }]);

    return await new Promise<number[]>((resolve, reject) => {
      let resolved = false;
      const errLines: string[] = [];

      createPiperPhonemize({
        wasmBinary: wasmCopy,
        getPreloadedPackage: () => dataCopy,
        print: (line: string) => {
          if (resolved) return;
          try {
            const parsed = JSON.parse(line) as { phoneme_ids?: number[] };
            if (Array.isArray(parsed.phoneme_ids)) {
              resolved = true;
              resolve(parsed.phoneme_ids);
            }
          } catch {
            // Ignora linhas não-JSON de log
          }
        },
        printErr: (msg: string) => {
          errLines.push(msg);
        },
        locateFile: (file: string) => file,
      })
        .then((mod) => {
          mod.callMain([
            '-l',
            espeakVoice || 'pt-br',
            '--input',
            input,
            '--espeak_data',
            '/espeak-ng-data',
          ]);
          if (!resolved) {
            reject(
              new Error(
                errLines.join(' | ') || 'Falha ao converter texto em fonemas no Piper.'
              )
            );
          }
        })
        .catch((err) => {
          if (!resolved) reject(err);
        });
    });
  }

  /**
   * Sintetiza uma frase localmente via Piper ONNX e devolve buffer WAV 22.050 Hz.
   * Não faz nenhuma chamada de rede quando o modelo já está armazenado no dispositivo.
   */
  public async synthesizeWav(params: {
    voiceId: PiperVoiceId;
    text: string;
    speedMultiplier: number;
  }): Promise<{ wavBuffer: ArrayBuffer; sampleRate: number; durationMs: number }> {
    const { voiceId, text, speedMultiplier } = params;
    const { session, config } = await this.ensureModelSession(voiceId);

    const phonemeIds = await this.textToPhonemeIds(text, config.espeak?.voice || 'pt-br');
    if (phonemeIds.length === 0) {
      throw new Error('Texto vazio após fonemização.');
    }

    const noiseScale = config.inference?.noise_scale ?? 0.5;
    const baseLengthScale = config.inference?.length_scale ?? 1.0;
    const noiseW = config.inference?.noise_w ?? 0.333;

    // No VITS/Piper, length_scale menor acelera a fala de modo natural sem alterar o timbre
    const clampedSpeed = Math.min(1.4, Math.max(0.7, speedMultiplier));
    const effectiveLengthScale = Number((baseLengthScale / clampedSpeed).toFixed(3));

    const inputTensor = new ort.Tensor(
      'int64',
      BigInt64Array.from(phonemeIds.map((id) => BigInt(id))),
      [1, phonemeIds.length]
    );
    const lengthTensor = new ort.Tensor(
      'int64',
      BigInt64Array.from([BigInt(phonemeIds.length)]),
      [1]
    );
    const scalesTensor = new ort.Tensor(
      'float32',
      Float32Array.from([noiseScale, effectiveLengthScale, noiseW]),
      [3]
    );

    const feeds: Record<string, ort.Tensor> = {
      input: inputTensor,
      input_lengths: lengthTensor,
      scales: scalesTensor,
    };

    if (config.speaker_id_map && Object.keys(config.speaker_id_map).length > 0) {
      feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
    }

    let outputMap: Record<string, ort.Tensor> | null = null;
    try {
      outputMap = await session.run(feeds);
      const outputTensor = outputMap.output;
      if (!outputTensor || !(outputTensor.data instanceof Float32Array)) {
        throw new Error('Saída inválida do modelo Piper ONNX.');
      }

      const pcm = outputTensor.data.slice();
      const sampleRate = config.audio?.sample_rate || 22050;
      const wavBuffer = encodePcmToWavBuffer(pcm, sampleRate);
      const durationMs = Math.round((pcm.length / sampleRate) * 1000);

      return { wavBuffer, sampleRate, durationMs };
    } finally {
      try {
        Object.values(feeds).forEach((t) => {
          (t as unknown as { dispose?: () => void }).dispose?.();
        });
        if (outputMap) {
          Object.values(outputMap).forEach((t) => {
            (t as unknown as { dispose?: () => void }).dispose?.();
          });
        }
      } catch {
        // Liberação best-effort
      }
    }
  }
}

export const piperWebEngine = new PiperWebEngine();
