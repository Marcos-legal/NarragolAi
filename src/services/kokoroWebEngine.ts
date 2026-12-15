import * as ort from 'onnxruntime-web/wasm';
import {
  AssetCheckDetail,
  KOKORO_MODEL_INFO,
  KOKORO_VOICES,
  KokoroVoiceCatalogEntry,
  KokoroVoiceId,
  ModelDownloadProgress,
  PIPER_RUNTIME_INFO,
} from '../types/narragol';

interface KokoroTokenizerJson {
  model?: {
    vocab?: Record<string, number>;
  };
}

interface PhonemizerModule {
  callMain: (args: string[]) => void;
}

type CreatePiperPhonemizeFn = (moduleArg: Record<string, unknown>) => Promise<PhonemizerModule>;

const KOKORO_CACHE_NAME = 'narragol-kokoro-offline-v1';
const KOKORO_OPFS_DIR = 'narragol-kokoro';
const SHARED_RUNTIME_CACHE = 'narragol-piper-offline-v1';
const SHARED_RUNTIME_OPFS = 'narragol-piper';

function encodePcmToWavBuffer(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numChannels = 1;
  const headerLength = 44;
  const view = new DataView(new ArrayBuffer(samples.length * 2 + headerLength));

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

function trimEdgeSilence(pcm: Float32Array, sampleRate: number): Float32Array {
  const threshold = 0.0018;
  const padSamples = Math.round(sampleRate * 0.035);
  let start = 0;
  while (start < pcm.length && Math.abs(pcm[start]) < threshold) {
    start++;
  }
  let end = pcm.length - 1;
  while (end > start && Math.abs(pcm[end]) < threshold) {
    end--;
  }
  if (start >= end) {
    return pcm;
  }
  const safeStart = Math.max(0, start - padSamples);
  const safeEnd = Math.min(pcm.length, end + padSamples);
  return pcm.slice(safeStart, safeEnd);
}

class KokoroWebEngine {
  private ortConfigured = false;
  private phonemizerFactory: CreatePiperPhonemizeFn | null = null;
  private phonemizerWasmBuffer: ArrayBuffer | null = null;
  private phonemizerDataBuffer: ArrayBuffer | null = null;

  private session: ort.InferenceSession | null = null;
  private vocab: Record<string, number> | null = null;
  private loadedVoices: Map<KokoroVoiceId, Float32Array> = new Map();
  private activeDownload: Promise<void> | null = null;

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

  private getVoiceEntry(voiceId: KokoroVoiceId): KokoroVoiceCatalogEntry {
    const found = KOKORO_VOICES.find((v) => v.id === voiceId);
    if (!found) {
      throw new Error(`Voz Kokoro desconhecida: ${voiceId}`);
    }
    return found;
  }

  private configureOrt(): void {
    if (this.ortConfigured) return;
    this.ortConfigured = true;
    if (ort.env) {
      if ('allowLocalModels' in ort.env) {
        (ort.env as unknown as { allowLocalModels: boolean }).allowLocalModels = false;
      }
      if (ort.env.wasm) {
        ort.env.wasm.numThreads =
          typeof self !== 'undefined' && self.crossOriginIsolated
            ? Math.min(2, navigator.hardwareConcurrency || 2)
            : 1;
        ort.env.wasm.proxy = false;
        ort.env.wasm.wasmPaths = '/vendor/ort/';
      }
    }
  }

  private async openCache(name: string): Promise<Cache | null> {
    if (typeof window === 'undefined' || !('caches' in window)) return null;
    try {
      return await window.caches.open(name);
    } catch {
      return null;
    }
  }

  private async readOpfsFile(dirName: string, filename: string): Promise<ArrayBuffer | null> {
    try {
      if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
        return null;
      }
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(dirName);
      const handle = await dir.getFileHandle(filename);
      const file = await handle.getFile();
      return await file.arrayBuffer();
    } catch {
      return null;
    }
  }

  private async writeOpfsFile(
    dirName: string,
    filename: string,
    buffer: ArrayBuffer
  ): Promise<void> {
    try {
      if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
        return;
      }
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(dirName, { create: true });
      const handle = await dir.getFileHandle(filename, { create: true });
      const writable = await handle.createWritable();
      await writable.write(buffer);
      await writable.close();
    } catch {
      // CacheStorage permanece como camada principal
    }
  }

  private async removeOpfsFile(dirName: string, filename: string): Promise<void> {
    try {
      if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
        return;
      }
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(dirName);
      await dir.removeEntry(filename);
    } catch {
      // Arquivo pode não existir
    }
  }

  private async isAssetPresent(
    cacheName: string,
    opfsDir: string,
    url: string,
    opfsName: string
  ): Promise<boolean> {
    const cache = await this.openCache(cacheName);
    if (cache) {
      try {
        const match = await cache.match(url);
        if (match) return true;
      } catch {
        // Fallback OPFS
      }
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(opfsDir);
        await dir.getFileHandle(opfsName);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  private async readStoredBytes(
    cacheName: string,
    opfsDir: string,
    url: string,
    opfsName: string
  ): Promise<ArrayBuffer | null> {
    const cache = await this.openCache(cacheName);
    if (cache) {
      const match = await cache.match(url);
      if (match) {
        return await match.arrayBuffer();
      }
    }
    return this.readOpfsFile(opfsDir, opfsName);
  }

  private async writeStoredBytes(
    cacheName: string,
    opfsDir: string,
    url: string,
    opfsName: string,
    buffer: ArrayBuffer,
    contentType: string
  ): Promise<void> {
    const cache = await this.openCache(cacheName);
    if (cache) {
      try {
        await cache.put(
          url,
          new Response(buffer.slice(0), {
            headers: { 'Content-Type': contentType },
          })
        );
      } catch {
        // Fallback OPFS
      }
    }
    await this.writeOpfsFile(opfsDir, opfsName, buffer.slice(0));
  }

  private async inspectStoredAsset(params: {
    name: string;
    cacheName: string;
    opfsDir: string;
    url: string;
    opfsName: string;
    expectedBytes: number;
    validate: (buf: ArrayBuffer) => { ok: boolean; detail: string };
  }): Promise<AssetCheckDetail> {
    const buf = await this.readStoredBytes(
      params.cacheName,
      params.opfsDir,
      params.url,
      params.opfsName
    );
    if (!buf) {
      return {
        name: params.name,
        present: false,
        valid: false,
        actualBytes: 0,
        expectedBytes: params.expectedBytes,
        detail: 'Não baixado localmente.',
      };
    }
    const check = params.validate(buf);
    return {
      name: params.name,
      present: true,
      valid: check.ok,
      actualBytes: buf.byteLength,
      expectedBytes: params.expectedBytes,
      detail: check.detail,
    };
  }

  public async inspectAssets(voiceId: KokoroVoiceId): Promise<{
    allValid: boolean;
    assets: AssetCheckDetail[];
  }> {
    const voiceEntry = this.getVoiceEntry(voiceId);
    const checks = await Promise.all([
      this.inspectStoredAsset({
        name: 'model_quantized.onnx (Kokoro-82M int8)',
        cacheName: KOKORO_CACHE_NAME,
        opfsDir: KOKORO_OPFS_DIR,
        url: KOKORO_MODEL_INFO.modelUrl,
        opfsName: 'model_quantized.onnx',
        expectedBytes: KOKORO_MODEL_INFO.modelBytes,
        validate: (buf) => {
          if (buf.byteLength < 80_000_000) {
            return {
              ok: false,
              detail: `Arquivo incompleto (${(buf.byteLength / 1_048_576).toFixed(1)} MB de 88,1 MB).`,
            };
          }
          return {
            ok: true,
            detail: `Íntegro (${(buf.byteLength / 1_048_576).toFixed(1)} MB).`,
          };
        },
      }),
      this.inspectStoredAsset({
        name: 'tokenizer.json (Vocabulário IPA Kokoro)',
        cacheName: KOKORO_CACHE_NAME,
        opfsDir: KOKORO_OPFS_DIR,
        url: KOKORO_MODEL_INFO.tokenizerUrl,
        opfsName: 'tokenizer.json',
        expectedBytes: 3497,
        validate: (buf) => {
          try {
            const parsed = JSON.parse(new TextDecoder().decode(buf)) as KokoroTokenizerJson;
            const vocabCount = Object.keys(parsed.model?.vocab || {}).length;
            if (vocabCount < 50) {
              return { ok: false, detail: `Vocabulário incompleto (${vocabCount} tokens).` };
            }
            return { ok: true, detail: `JSON válido (${vocabCount} símbolos IPA).` };
          } catch {
            return { ok: false, detail: 'tokenizer.json corrompido ou HTML inválido.' };
          }
        },
      }),
      this.inspectStoredAsset({
        name: `${voiceEntry.id}.bin (Embedding ${voiceEntry.name})`,
        cacheName: KOKORO_CACHE_NAME,
        opfsDir: KOKORO_OPFS_DIR,
        url: voiceEntry.voiceUrl,
        opfsName: `${voiceEntry.id}.bin`,
        expectedBytes: voiceEntry.voiceBytes,
        validate: (buf) => {
          if (buf.byteLength !== voiceEntry.voiceBytes || buf.byteLength % (256 * 4) !== 0) {
            return {
              ok: false,
              detail: `Tamanho inesperado (${buf.byteLength} bytes; esperado ${voiceEntry.voiceBytes}).`,
            };
          }
          return { ok: true, detail: `Íntegro (510x256 float32 = ${buf.byteLength} bytes).` };
        },
      }),
      this.inspectStoredAsset({
        name: 'piper_phonemize.wasm (eSpeak-NG pt-BR)',
        cacheName: SHARED_RUNTIME_CACHE,
        opfsDir: SHARED_RUNTIME_OPFS,
        url: PIPER_RUNTIME_INFO.phonemizeWasmUrl,
        opfsName: 'piper_phonemize.wasm',
        expectedBytes: 635_212,
        validate: (buf) => {
          const bytes = new Uint8Array(buf.slice(0, 4));
          const isWasm =
            bytes[0] === 0x00 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d;
          if (!isWasm || buf.byteLength < 400_000) {
            return { ok: false, detail: 'Cabeçalho WASM inválido ou arquivo truncado.' };
          }
          return { ok: true, detail: `Binário WASM válido (${(buf.byteLength / 1024).toFixed(0)} KB).` };
        },
      }),
      this.inspectStoredAsset({
        name: 'piper_phonemize.data (Dicionário Fonético)',
        cacheName: SHARED_RUNTIME_CACHE,
        opfsDir: SHARED_RUNTIME_OPFS,
        url: PIPER_RUNTIME_INFO.phonemizeDataUrl,
        opfsName: 'piper_phonemize.data',
        expectedBytes: 18_077_249,
        validate: (buf) => {
          if (buf.byteLength < 10_000_000) {
            return {
              ok: false,
              detail: `Arquivo incompleto (${(buf.byteLength / 1_048_576).toFixed(1)} MB).`,
            };
          }
          return {
            ok: true,
            detail: `Íntegro (${(buf.byteLength / 1_048_576).toFixed(1)} MB).`,
          };
        },
      }),
    ]);

    return {
      allValid: checks.every((c) => c.present && c.valid),
      assets: checks,
    };
  }

  public isSessionLoaded(): boolean {
    return Boolean(this.session && this.vocab);
  }

  public releaseMemory(): void {
    if (this.session) {
      const s = this.session as unknown as { release?: () => Promise<void> };
      void s.release?.();
      this.session = null;
    }
    this.loadedVoices.clear();
  }

  public async verifyAndPreload(voiceId: KokoroVoiceId): Promise<{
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
          error: `Arquivos pendentes ou inválidos no Kokoro-82M: ${invalid
            .map((i) => `${i.name} (${i.detail})`)
            .join('; ')}`,
          initMs: Math.round(performance.now() - started),
        };
      }
      await this.ensurePhonemizerLoaded();
      await this.ensureModelAndVoice(voiceId);
      return { ok: true, initMs: Math.round(performance.now() - started) };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        initMs: Math.round(performance.now() - started),
      };
    }
  }

  public async isModelCached(): Promise<boolean> {
    const [modelBuf, tokBuf] = await Promise.all([
      this.readStoredBytes(
        KOKORO_CACHE_NAME,
        KOKORO_OPFS_DIR,
        KOKORO_MODEL_INFO.modelUrl,
        'model_quantized.onnx'
      ),
      this.readStoredBytes(
        KOKORO_CACHE_NAME,
        KOKORO_OPFS_DIR,
        KOKORO_MODEL_INFO.tokenizerUrl,
        'tokenizer.json'
      ),
    ]);
    if (!modelBuf || modelBuf.byteLength < 80_000_000) return false;
    if (!tokBuf || tokBuf.byteLength < 500) return false;
    try {
      const parsed = JSON.parse(new TextDecoder().decode(tokBuf)) as KokoroTokenizerJson;
      return Object.keys(parsed.model?.vocab || {}).length >= 50;
    } catch {
      return false;
    }
  }

  public async isRuntimeCached(): Promise<boolean> {
    const [wasmBuf, dataBuf] = await Promise.all([
      this.readStoredBytes(
        SHARED_RUNTIME_CACHE,
        SHARED_RUNTIME_OPFS,
        PIPER_RUNTIME_INFO.phonemizeWasmUrl,
        'piper_phonemize.wasm'
      ),
      this.readStoredBytes(
        SHARED_RUNTIME_CACHE,
        SHARED_RUNTIME_OPFS,
        PIPER_RUNTIME_INFO.phonemizeDataUrl,
        'piper_phonemize.data'
      ),
    ]);
    if (!wasmBuf || wasmBuf.byteLength < 400_000) return false;
    if (!dataBuf || dataBuf.byteLength < 10_000_000) return false;
    const h = new Uint8Array(wasmBuf.slice(0, 4));
    return h[0] === 0x00 && h[1] === 0x61 && h[2] === 0x73 && h[3] === 0x6d;
  }

  public async getStoredVoiceIds(): Promise<KokoroVoiceId[]> {
    const stored: KokoroVoiceId[] = [];
    for (const voice of KOKORO_VOICES) {
      const buf = await this.readStoredBytes(
        KOKORO_CACHE_NAME,
        KOKORO_OPFS_DIR,
        voice.voiceUrl,
        `${voice.id}.bin`
      );
      if (buf && buf.byteLength === voice.voiceBytes) {
        stored.push(voice.id);
      }
    }
    return stored;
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
   * Baixa o runtime fonético (se ainda não estiver salvo), o modelo Kokoro-82M int8 (92,4 MB),
   * o tokenizer.json e as 3 vozes pt-BR (522 KB cada) somente após autorização explícita do usuário.
   */
  public async downloadKokoroBundleWithConsent(
    voicesToDownload: KokoroVoiceId[],
    onProgress?: (progress: ModelDownloadProgress) => void
  ): Promise<void> {
    if (this.activeDownload) return this.activeDownload;

    const targetLabel = voicesToDownload.length === 1 ? voicesToDownload[0] : 'Kokoro-82M pt-BR';

    const task = (async () => {
      // 1) Runtime fonético eSpeak-NG WASM (compartilhado com Piper; só baixa se ausente)
      const hasWasm = await this.isAssetPresent(
        SHARED_RUNTIME_CACHE,
        SHARED_RUNTIME_OPFS,
        PIPER_RUNTIME_INFO.phonemizeWasmUrl,
        'piper_phonemize.wasm'
      );
      if (!hasWasm) {
        const wasmBuf = await this.fetchWithProgress(
          PIPER_RUNTIME_INFO.phonemizeWasmUrl,
          635_212,
          (loaded, total) => {
            onProgress?.({
              targetId: targetLabel,
              phase: 'runtime',
              loadedBytes: loaded,
              totalBytes: total,
              percent: Math.min(99, Math.round((loaded / Math.max(1, total)) * 100)),
            });
          }
        );
        await this.writeStoredBytes(
          SHARED_RUNTIME_CACHE,
          SHARED_RUNTIME_OPFS,
          PIPER_RUNTIME_INFO.phonemizeWasmUrl,
          'piper_phonemize.wasm',
          wasmBuf,
          'application/wasm'
        );
        this.phonemizerWasmBuffer = wasmBuf;
      }

      const hasData = await this.isAssetPresent(
        SHARED_RUNTIME_CACHE,
        SHARED_RUNTIME_OPFS,
        PIPER_RUNTIME_INFO.phonemizeDataUrl,
        'piper_phonemize.data'
      );
      if (!hasData) {
        const dataBuf = await this.fetchWithProgress(
          PIPER_RUNTIME_INFO.phonemizeDataUrl,
          18_077_249,
          (loaded, total) => {
            onProgress?.({
              targetId: targetLabel,
              phase: 'runtime',
              loadedBytes: loaded,
              totalBytes: total,
              percent: Math.min(99, Math.round((loaded / Math.max(1, total)) * 100)),
            });
          }
        );
        await this.writeStoredBytes(
          SHARED_RUNTIME_CACHE,
          SHARED_RUNTIME_OPFS,
          PIPER_RUNTIME_INFO.phonemizeDataUrl,
          'piper_phonemize.data',
          dataBuf,
          'application/octet-stream'
        );
        this.phonemizerDataBuffer = dataBuf;
      }

      // 2) Tokenizer IPA oficial do Kokoro-82M
      const hasTokenizer = await this.isAssetPresent(
        KOKORO_CACHE_NAME,
        KOKORO_OPFS_DIR,
        KOKORO_MODEL_INFO.tokenizerUrl,
        'tokenizer.json'
      );
      if (!hasTokenizer) {
        onProgress?.({
          targetId: targetLabel,
          phase: 'tokenizer',
          loadedBytes: 0,
          totalBytes: 12_000,
          percent: 5,
        });
        const tokBuf = await this.fetchWithProgress(KOKORO_MODEL_INFO.tokenizerUrl, 12_000);
        await this.writeStoredBytes(
          KOKORO_CACHE_NAME,
          KOKORO_OPFS_DIR,
          KOKORO_MODEL_INFO.tokenizerUrl,
          'tokenizer.json',
          tokBuf,
          'application/json'
        );
        const parsed = JSON.parse(new TextDecoder().decode(tokBuf)) as KokoroTokenizerJson;
        this.vocab = parsed.model?.vocab ?? null;
      }

      // 3) Modelo principal Kokoro-82M int8 (~92,4 MB)
      const hasModel = await this.isAssetPresent(
        KOKORO_CACHE_NAME,
        KOKORO_OPFS_DIR,
        KOKORO_MODEL_INFO.modelUrl,
        'model_quantized.onnx'
      );
      if (!hasModel) {
        const modelBuf = await this.fetchWithProgress(
          KOKORO_MODEL_INFO.modelUrl,
          KOKORO_MODEL_INFO.modelBytes,
          (loaded, total) => {
            onProgress?.({
              targetId: targetLabel,
              phase: 'model',
              loadedBytes: loaded,
              totalBytes: total,
              percent: Math.min(99, Math.round((loaded / Math.max(1, total)) * 100)),
            });
          }
        );
        await this.writeStoredBytes(
          KOKORO_CACHE_NAME,
          KOKORO_OPFS_DIR,
          KOKORO_MODEL_INFO.modelUrl,
          'model_quantized.onnx',
          modelBuf,
          'application/octet-stream'
        );
        this.session = null;
      }

      // 4) Embeddings de voz pt-BR selecionados (~522 KB cada)
      for (let i = 0; i < voicesToDownload.length; i++) {
        const voiceId = voicesToDownload[i];
        const entry = this.getVoiceEntry(voiceId);
        const hasVoice = await this.isAssetPresent(
          KOKORO_CACHE_NAME,
          KOKORO_OPFS_DIR,
          entry.voiceUrl,
          `${entry.id}.bin`
        );
        if (!hasVoice) {
          onProgress?.({
            targetId: voiceId,
            phase: 'voice',
            loadedBytes: i,
            totalBytes: voicesToDownload.length,
            percent: Math.min(99, Math.round(((i + 0.5) / voicesToDownload.length) * 100)),
          });
          const voiceBuf = await this.fetchWithProgress(entry.voiceUrl, entry.voiceBytes);
          await this.writeStoredBytes(
            KOKORO_CACHE_NAME,
            KOKORO_OPFS_DIR,
            entry.voiceUrl,
            `${entry.id}.bin`,
            voiceBuf,
            'application/octet-stream'
          );
          this.loadedVoices.set(voiceId, new Float32Array(voiceBuf));
        }
      }
    })();

    this.activeDownload = task;
    try {
      await task;
    } finally {
      this.activeDownload = null;
    }
  }

  public async removeAllKokoroModels(): Promise<void> {
    this.session = null;
    this.vocab = null;
    this.loadedVoices.clear();

    const cache = await this.openCache(KOKORO_CACHE_NAME);
    if (cache) {
      await cache.delete(KOKORO_MODEL_INFO.modelUrl);
      await cache.delete(KOKORO_MODEL_INFO.tokenizerUrl);
      for (const voice of KOKORO_VOICES) {
        await cache.delete(voice.voiceUrl);
      }
    }

    await this.removeOpfsFile(KOKORO_OPFS_DIR, 'model_quantized.onnx');
    await this.removeOpfsFile(KOKORO_OPFS_DIR, 'tokenizer.json');
    for (const voice of KOKORO_VOICES) {
      await this.removeOpfsFile(KOKORO_OPFS_DIR, `${voice.id}.bin`);
    }
  }

  private async ensurePhonemizerLoaded(): Promise<CreatePiperPhonemizeFn> {
    if (!this.phonemizerFactory) {
      const mod = (await import(
        /* @vite-ignore */ PIPER_RUNTIME_INFO.phonemizeJsUrl
      )) as { createPiperPhonemize: CreatePiperPhonemizeFn };
      this.phonemizerFactory = mod.createPiperPhonemize;
    }

    if (!this.phonemizerWasmBuffer) {
      const wasm = await this.readStoredBytes(
        SHARED_RUNTIME_CACHE,
        SHARED_RUNTIME_OPFS,
        PIPER_RUNTIME_INFO.phonemizeWasmUrl,
        'piper_phonemize.wasm'
      );
      if (!wasm) {
        throw new Error('Runtime fonético WASM ainda não baixado localmente.');
      }
      this.phonemizerWasmBuffer = wasm;
    }

    if (!this.phonemizerDataBuffer) {
      const data = await this.readStoredBytes(
        SHARED_RUNTIME_CACHE,
        SHARED_RUNTIME_OPFS,
        PIPER_RUNTIME_INFO.phonemizeDataUrl,
        'piper_phonemize.data'
      );
      if (!data) {
        throw new Error('Dicionário eSpeak-NG pt-BR ainda não baixado localmente.');
      }
      this.phonemizerDataBuffer = data;
    }

    return this.phonemizerFactory;
  }

  private async ensureModelAndVoice(voiceId: KokoroVoiceId): Promise<{
    session: ort.InferenceSession;
    vocab: Record<string, number>;
    voiceStyleData: Float32Array;
  }> {
    this.configureOrt();

    if (!this.vocab) {
      const tokBytes = await this.readStoredBytes(
        KOKORO_CACHE_NAME,
        KOKORO_OPFS_DIR,
        KOKORO_MODEL_INFO.tokenizerUrl,
        'tokenizer.json'
      );
      if (!tokBytes) {
        throw new Error('Tokenizer Kokoro-82M ainda não foi baixado pelo usuário.');
      }
      const parsed = JSON.parse(new TextDecoder().decode(tokBytes)) as KokoroTokenizerJson;
      if (!parsed.model?.vocab) {
        throw new Error('Vocabulário IPA inválido em tokenizer.json.');
      }
      this.vocab = parsed.model.vocab;
    }

    if (!this.session) {
      const modelBytes = await this.readStoredBytes(
        KOKORO_CACHE_NAME,
        KOKORO_OPFS_DIR,
        KOKORO_MODEL_INFO.modelUrl,
        'model_quantized.onnx'
      );
      if (!modelBytes || modelBytes.byteLength < 80_000_000) {
        throw new Error(
          'Modelo Kokoro-82M int8 ausente ou incompleto no dispositivo. Baixe/revalide na aba Narrador ou Diagnóstico.'
        );
      }
      this.session = await ort.InferenceSession.create(new Uint8Array(modelBytes), {
        executionProviders: ['wasm'],
      });
    }

    let voiceStyleData = this.loadedVoices.get(voiceId);
    if (!voiceStyleData) {
      const entry = this.getVoiceEntry(voiceId);
      const voiceBytes = await this.readStoredBytes(
        KOKORO_CACHE_NAME,
        KOKORO_OPFS_DIR,
        entry.voiceUrl,
        `${entry.id}.bin`
      );
      if (!voiceBytes || voiceBytes.byteLength !== entry.voiceBytes) {
        throw new Error(
          `Embedding de voz Kokoro ${voiceId} ausente ou incompleto (${voiceBytes?.byteLength ?? 0} bytes).`
        );
      }
      voiceStyleData = new Float32Array(voiceBytes);
      this.loadedVoices.set(voiceId, voiceStyleData);
    }

    return {
      session: this.session,
      vocab: this.vocab,
      voiceStyleData,
    };
  }

  private async phonemizeClausesBatchPtBr(clauses: string[]): Promise<string[]> {
    const cleanClauses = clauses.map((c) => c.trim()).filter(Boolean);
    if (cleanClauses.length === 0) return [];

    const createPiperPhonemize = await this.ensurePhonemizerLoaded();
    const wasmCopy = this.phonemizerWasmBuffer!.slice(0);
    const dataCopy = this.phonemizerDataBuffer!.slice(0);
    const input = JSON.stringify(cleanClauses.map((text) => ({ text })));

    return await new Promise<string[]>((resolve, reject) => {
      const collected: string[] = [];
      const errLines: string[] = [];

      createPiperPhonemize({
        wasmBinary: wasmCopy,
        getPreloadedPackage: () => dataCopy,
        print: (line: string) => {
          try {
            const parsed = JSON.parse(line) as { phonemes?: string[] | string };
            if (Array.isArray(parsed.phonemes)) {
              collected.push(parsed.phonemes.join(''));
            } else if (typeof parsed.phonemes === 'string') {
              collected.push(parsed.phonemes);
            }
          } catch {
            // Ignora linhas auxiliares
          }
        },
        printErr: (msg: string) => {
          errLines.push(msg);
        },
        locateFile: (file: string) => file,
      })
        .then((mod) => {
          mod.callMain(['-l', 'pt-br', '--input', input, '--espeak_data', '/espeak-ng-data']);
          if (collected.length === 0) {
            reject(
              new Error(errLines.join(' | ') || 'Falha ao fonemizar trecho em pt-BR para Kokoro.')
            );
          } else {
            resolve(collected);
          }
        })
        .catch((err) => {
          reject(err);
        });
    });
  }

  /**
   * Converte português brasileiro em IPA compatível com o tokenizer do Kokoro-82M:
   * - Preserva pontuação e pausas ("..." -> "…", "!", ",", ".", "?", ";", ":") sem engolir espaços
   * - Fonemiza todas as cláusulas em uma única chamada WASM (evita duplicar 18,7 MB por cláusula)
   * - Normaliza africadas ("dʒ" -> "ʤ", "tʃ" -> "ʧ") conforme especificação hexgrad/misaki
   * - Evita que palavras todas em maiúsculas sejam soletradas pelo eSpeak-NG
   */
  public async textToKokoroTokenIds(
    rawText: string,
    vocab: Record<string, number>
  ): Promise<number[]> {
    const normalizedText = rawText
      .replace(/\.\.\./g, '…')
      .replace(/\.{2,}/g, '…')
      .replace(/\s+/g, ' ')
      .trim();

    if (!normalizedText) return [];

    const parts = normalizedText.split(/([;:,.!?…—]+\s*)/g);
    const clausesToPhonemize: string[] = [];
    const tokensLayout: Array<{ kind: 'punct'; value: string } | { kind: 'clause'; index: number }> =
      [];

    for (const part of parts) {
      if (!part) continue;
      if (/^[;:,.!?…—]+\s*$/.test(part)) {
        tokensLayout.push({ kind: 'punct', value: part });
        continue;
      }

      const safeClause = part
        .replace(/\b([A-ZÀ-Ú]{2,})\b/g, (word) => word.toLowerCase())
        .trim();

      if (!safeClause) continue;
      const idx = clausesToPhonemize.length;
      clausesToPhonemize.push(safeClause);
      tokensLayout.push({ kind: 'clause', index: idx });
    }

    const phonemizedList = await this.phonemizeClausesBatchPtBr(clausesToPhonemize);
    let fullIpa = '';
    for (const node of tokensLayout) {
      if (node.kind === 'punct') {
        fullIpa += node.value;
      } else {
        const ipa = phonemizedList[node.index] || '';
        fullIpa += ipa.replace(/dʒ/g, 'ʤ').replace(/tʃ/g, 'ʧ');
      }
    }

    const tokenIds: number[] = [];
    for (const ch of Array.from(fullIpa.trim())) {
      const id = vocab[ch];
      if (typeof id === 'number') {
        tokenIds.push(id);
      }
    }

    return tokenIds.slice(0, 510);
  }

  /**
   * Sintetiza localmente via Kokoro-82M int8 (ONNX WebAssembly) a 24.000 Hz
   * e libera os tensores ONNX logo após copiar o áudio PCM.
   */
  public async synthesizeWav(params: {
    voiceId: KokoroVoiceId;
    text: string;
    speed?: number;
  }): Promise<{
    wavBuffer: ArrayBuffer;
    sampleRate: number;
    durationMs: number;
    generationMs: number;
    tokenCount: number;
  }> {
    const started = performance.now();
    const { voiceId, text } = params;
    const speed = Math.min(1.22, Math.max(0.8, params.speed ?? 1.0));

    const { session, vocab, voiceStyleData } = await this.ensureModelAndVoice(voiceId);
    const innerTokenIds = await this.textToKokoroTokenIds(text, vocab);

    if (innerTokenIds.length === 0) {
      throw new Error('Texto sem fonemas válidos para síntese Kokoro.');
    }

    const inputIds = [0, ...innerTokenIds, 0];
    const styleIndex = Math.min(Math.max(innerTokenIds.length, 0), 509) * 256;
    const styleSlice = voiceStyleData.slice(styleIndex, styleIndex + 256);

    const inputTensor = new ort.Tensor(
      'int64',
      BigInt64Array.from(inputIds.map((id) => BigInt(id))),
      [1, inputIds.length]
    );
    const styleTensor = new ort.Tensor('float32', styleSlice, [1, 256]);
    const speedTensor = new ort.Tensor('float32', Float32Array.from([speed]), [1]);
    let outputMap: Record<string, ort.Tensor> | null = null;

    try {
      outputMap = await session.run({
        input_ids: inputTensor,
        style: styleTensor,
        speed: speedTensor,
      });
      const waveformTensor =
        outputMap.waveform || outputMap.audio || Object.values(outputMap)[0];

      if (!waveformTensor || !(waveformTensor.data instanceof Float32Array)) {
        throw new Error('Saída inválida do modelo Kokoro-82M ONNX.');
      }

      const sampleRate = KOKORO_MODEL_INFO.sampleRate;
      const trimmedPcm = trimEdgeSilence(waveformTensor.data, sampleRate);
      const wavBuffer = encodePcmToWavBuffer(trimmedPcm, sampleRate);
      const durationMs = Math.round((trimmedPcm.length / sampleRate) * 1000);
      const generationMs = Math.round(performance.now() - started);

      return {
        wavBuffer,
        sampleRate,
        durationMs,
        generationMs,
        tokenCount: innerTokenIds.length,
      };
    } finally {
      try {
        (inputTensor as unknown as { dispose?: () => void }).dispose?.();
        (styleTensor as unknown as { dispose?: () => void }).dispose?.();
        (speedTensor as unknown as { dispose?: () => void }).dispose?.();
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

export const kokoroWebEngine = new KokoroWebEngine();
