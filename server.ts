import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ALLOWED_ORT_FILES = new Set([
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
  'ort-wasm-simd-threaded.jspi.mjs',
  'ort-wasm-simd-threaded.jspi.wasm',
  'ort-wasm-simd-threaded.asyncify.mjs',
  'ort-wasm-simd-threaded.asyncify.wasm',
]);

const ALLOWED_TTS_MODELS = new Set([
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
]);

const ALLOWED_VOICE_NAMES = new Set(['Charon', 'Fenrir', 'Puck', 'Kore', 'Zephyr']);

// Cliente dedicado v1beta exigido pelo @google/genai >= 3.0.0 para speechMetadata e speechConfig
const ttsAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

type TtsModelId = 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts';

// Controle de cota gratuita por modelo (plano gratuito Gemini TTS: 10 req/dia por modelo)
const FREE_TIER_PER_MODEL_DAILY_LIMIT = 10;
const DAILY_FREE_SOFT_LIMIT = 250;

interface ModelQuotaEntry {
  usedToday: number;
  cooldownUntil: number;
  lastError: string | null;
}

const quotaState: {
  dateKey: string;
  usedToday: number;
  lastUpstreamError: string | null;
  models: Record<TtsModelId, ModelQuotaEntry>;
} = {
  dateKey: new Date().toISOString().slice(0, 10),
  usedToday: 0,
  lastUpstreamError: null,
  models: {
    'gemini-3.8-flash-tts': { usedToday: 0, cooldownUntil: 0, lastError: null },
    'gemini-3.8-flash-lite-tts': { usedToday: 0, cooldownUntil: 0, lastError: null },
  },
};

function refreshQuotaWindow(): void {
  const today = new Date().toISOString().slice(0, 10);
  if (quotaState.dateKey !== today) {
    quotaState.dateKey = today;
    quotaState.usedToday = 0;
    quotaState.lastUpstreamError = null;
    quotaState.models['gemini-3.8-flash-tts'] = {
      usedToday: 0,
      cooldownUntil: 0,
      lastError: null,
    };
    quotaState.models['gemini-3.8-flash-lite-tts'] = {
      usedToday: 0,
      cooldownUntil: 0,
      lastError: null,
    };
  }
}

function isModelLimited(model: TtsModelId): boolean {
  const now = Date.now();
  return quotaState.usedToday >= DAILY_FREE_SOFT_LIMIT || now < quotaState.models[model].cooldownUntil;
}

function parseRetryDelayMs(rawMessage: string): number {
  const match = rawMessage.match(/retryDelay["']?\s*:\s*["']?(\d+(?:\.\d+)?)s/i);
  if (match) {
    const sec = Math.ceil(Number(match[1]));
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(sec * 1000, 24 * 60 * 60 * 1000);
    }
  }
  return 60_000;
}

function classifyGeminiError(err: unknown, model: TtsModelId): {
  status: number;
  errorCode: string;
  retryAfterSec?: number;
  message: string;
} {
  const rawMessage = err instanceof Error ? err.message : String(err || 'Erro desconhecido');
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    const retryMs = parseRetryDelayMs(rawMessage);
    const retryAfterSec = Math.max(1, Math.ceil(retryMs / 1000));
    quotaState.models[model].cooldownUntil = Date.now() + retryMs;
    quotaState.models[model].lastError = `Cota gratuita de ${model} atingida (~10 req/dia por modelo).`;
    quotaState.lastUpstreamError = quotaState.models[model].lastError;
    return {
      status: 429,
      errorCode: 'QUOTA_EXCEEDED',
      retryAfterSec,
      message: `Limite gratuito de ${model} atingido (10 req/dia por modelo no plano gratuito; aguarde ~${retryAfterSec}s). Alternando para a próxima opção disponível.`,
    };
  }

  if (
    lower.includes('403') ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    quotaState.lastUpstreamError = 'Chave GEMINI_API_KEY inválida ou sem permissão.';
    return {
      status: 403,
      errorCode: 'INVALID_API_KEY',
      message:
        'A chave da API Gemini configurada no servidor foi recusada. Verifique Settings > Secrets.',
    };
  }

  if (lower.includes('404') || lower.includes('not_found')) {
    quotaState.models[model].lastError = `Modelo TTS indisponível: ${rawMessage}`;
    quotaState.lastUpstreamError = quotaState.models[model].lastError;
    return {
      status: 404,
      errorCode: 'MODEL_NOT_FOUND',
      message: 'Modelo Gemini TTS solicitado indisponível nesta chave/região.',
    };
  }

  quotaState.models[model].lastError = rawMessage;
  quotaState.lastUpstreamError = rawMessage;
  return {
    status: 502,
    errorCode: 'UPSTREAM_ERROR',
    message: `Falha temporária na síntese neural Gemini: ${rawMessage}`,
  };
}

function validateTtsRequest(body: unknown): {
  ok: true;
  text: string;
  styleDirection: string;
  model: TtsModelId;
  voiceName: string;
} | {
  ok: false;
  message: string;
} {
  if (!body || typeof body !== 'object') {
    return { ok: false, message: 'Corpo da requisição inválido.' };
  }

  const record = body as Record<string, unknown>;
  const text = typeof record.text === 'string' ? record.text.trim() : '';
  const styleDirection =
    typeof record.styleDirection === 'string' ? record.styleDirection.trim() : '';
  const modelRaw =
    typeof record.model === 'string' ? record.model : 'gemini-3.8-flash-tts';
  const voiceRaw = typeof record.voiceName === 'string' ? record.voiceName : 'Charon';

  if (!text || text.length > 750) {
    return { ok: false, message: 'Texto de narração vazio ou acima de 750 caracteres.' };
  }
  if (!ALLOWED_TTS_MODELS.has(modelRaw)) {
    return { ok: false, message: 'Modelo TTS não suportado.' };
  }
  if (!ALLOWED_VOICE_NAMES.has(voiceRaw)) {
    return { ok: false, message: 'Voz neural solicitada não suportada.' };
  }

  return {
    ok: true,
    text,
    styleDirection: styleDirection.slice(0, 950),
    model: modelRaw as TtsModelId,
    voiceName: voiceRaw,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    refreshQuotaWindow();
    res.json({
      ok: true,
      mode: ttsAi ? 'gemini-tts-plus-offline' : 'offline-fallback-ready',
      geminiConfigured: Boolean(ttsAi),
    });
  });

  app.get('/api/tts/status', (_req: Request, res: Response) => {
    refreshQuotaWindow();
    const now = Date.now();
    const flashLimited = isModelLimited('gemini-3.8-flash-tts');
    const liteLimited = isModelLimited('gemini-3.8-flash-lite-tts');
    res.json({
      configured: Boolean(ttsAi),
      models: ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'],
      freeTierQuota: {
        dateKey: quotaState.dateKey,
        usedToday: quotaState.usedToday,
        softLimitPerDay: DAILY_FREE_SOFT_LIMIT,
        freeTierDailyPerModelLimit: FREE_TIER_PER_MODEL_DAILY_LIMIT,
        quotaExceeded: flashLimited && liteLimited,
        lastUpstreamError: quotaState.lastUpstreamError,
        models: {
          'gemini-3.8-flash-tts': {
            usedToday: quotaState.models['gemini-3.8-flash-tts'].usedToday,
            quotaExceeded: flashLimited,
            retryAfterSec: flashLimited
              ? Math.max(0, Math.ceil((quotaState.models['gemini-3.8-flash-tts'].cooldownUntil - now) / 1000))
              : 0,
          },
          'gemini-3.8-flash-lite-tts': {
            usedToday: quotaState.models['gemini-3.8-flash-lite-tts'].usedToday,
            quotaExceeded: liteLimited,
            retryAfterSec: liteLimited
              ? Math.max(0, Math.ceil((quotaState.models['gemini-3.8-flash-lite-tts'].cooldownUntil - now) / 1000))
              : 0,
          },
        },
      },
    });
  });

  // Síntese unária (WAV completo 24 kHz mono 16-bit) para cache e pré-aquecimento
  app.post('/api/tts/synthesize', async (req: Request, res: Response) => {
    refreshQuotaWindow();

    if (!ttsAi) {
      res.status(503).json({
        errorCode: 'NOT_CONFIGURED',
        message:
          'GEMINI_API_KEY não configurada no servidor. Usando voz offline automaticamente.',
      });
      return;
    }

    const parsed = validateTtsRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ errorCode: 'INVALID_INPUT', message: parsed.message });
      return;
    }

    if (isModelLimited(parsed.model)) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((quotaState.models[parsed.model].cooldownUntil - Date.now()) / 1000)
      );
      res.status(429).json({
        errorCode: 'QUOTA_EXCEEDED',
        model: parsed.model,
        retryAfterSec,
        message: `Cota gratuita de ${parsed.model} em pausa temporária (~${retryAfterSec}s). Alternando automaticamente.`,
      });
      return;
    }

    const started = Date.now();
    const requestAbort = new AbortController();
    const timeoutId = setTimeout(() => requestAbort.abort(), 22_000);
    res.on('close', () => {
      if (!res.writableEnded) {
        requestAbort.abort();
      }
    });

    try {
      const part: {
        text: string;
        speechMetadata?: { style: string };
      } = { text: parsed.text };

      if (parsed.styleDirection) {
        part.speechMetadata = { style: parsed.styleDirection };
      }

      const response = await ttsAi.models.generateContent({
        model: parsed.model,
        contents: [
          {
            role: 'user',
            parts: [part],
          },
        ],
        config: {
          abortSignal: requestAbort.signal,
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: parsed.voiceName,
              },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        if (!res.headersSent) {
          res.status(502).json({
            errorCode: 'EMPTY_AUDIO',
            message: 'A API Gemini TTS retornou resposta sem faixa de áudio.',
          });
        }
        return;
      }

      quotaState.usedToday += 1;
      quotaState.models[parsed.model].usedToday += 1;
      quotaState.models[parsed.model].cooldownUntil = 0;
      quotaState.models[parsed.model].lastError = null;
      quotaState.lastUpstreamError = null;

      if (!res.writableEnded) {
        res.json({
          audioBase64: base64Audio,
          mimeType: 'audio/wav',
          sampleRate: 24000,
          modelUsed: parsed.model,
          voiceName: parsed.voiceName,
          latencyMs: Date.now() - started,
          usedToday: quotaState.usedToday,
          softLimitPerDay: DAILY_FREE_SOFT_LIMIT,
        });
      }
    } catch (err) {
      if (!res.writableEnded && !res.headersSent) {
        const info = classifyGeminiError(err, parsed.model);
        res.status(info.status).json({
          errorCode: info.errorCode,
          model: parsed.model,
          retryAfterSec: info.retryAfterSec,
          message: info.message,
        });
      }
    } finally {
      clearTimeout(timeoutId);
    }
  });

  // Síntese em streaming progressivo (raw L16 PCM 24 kHz mono 16-bit LE via NDJSON)
  app.post('/api/tts/stream', async (req: Request, res: Response) => {
    refreshQuotaWindow();

    if (!ttsAi) {
      res.status(503).json({
        errorCode: 'NOT_CONFIGURED',
        message:
          'GEMINI_API_KEY não configurada no servidor. Usando voz offline automaticamente.',
      });
      return;
    }

    const parsed = validateTtsRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ errorCode: 'INVALID_INPUT', message: parsed.message });
      return;
    }

    if (isModelLimited(parsed.model)) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((quotaState.models[parsed.model].cooldownUntil - Date.now()) / 1000)
      );
      res.status(429).json({
        errorCode: 'QUOTA_EXCEEDED',
        model: parsed.model,
        retryAfterSec,
        message: `Cota gratuita de ${parsed.model} em pausa temporária (~${retryAfterSec}s). Alternando automaticamente.`,
      });
      return;
    }

    const started = Date.now();
    let clientAborted = false;
    const streamAbort = new AbortController();
    const timeoutId = setTimeout(() => streamAbort.abort(), 22_000);

    // Importante: usar res.on('close') e NÃO req.on('close'), porque req emite 'close'
    // assim que express.json() termina de ler o body, abortando o stream antes de iniciar.
    res.on('close', () => {
      if (!res.writableEnded) {
        clientAborted = true;
        streamAbort.abort();
      }
    });

    try {
      const part: {
        text: string;
        speechMetadata?: { style: string };
      } = { text: parsed.text };

      if (parsed.styleDirection) {
        part.speechMetadata = { style: parsed.styleDirection };
      }

      const stream = await ttsAi.models.generateContentStream({
        model: parsed.model,
        contents: [
          {
            role: 'user',
            parts: [part],
          },
        ],
        config: {
          abortSignal: streamAbort.signal,
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: parsed.voiceName,
              },
            },
          },
        },
      });

      let headersFlushed = false;
      const ensureStreamHeaders = () => {
        if (!headersFlushed && !res.headersSent) {
          res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('X-Accel-Buffering', 'no');
          res.flushHeaders?.();
          headersFlushed = true;
        }
      };

      let chunksCount = 0;
      for await (const chunk of stream) {
        if (clientAborted || res.writableEnded) break;
        const data = chunk.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (data) {
          ensureStreamHeaders();
          chunksCount += 1;
          res.write(
            `${JSON.stringify({
              type: 'chunk',
              pcmBase64: data,
              sampleRate: 24000,
              index: chunksCount,
            })}\n`
          );
        }
      }

      if (!clientAborted && !res.writableEnded) {
        ensureStreamHeaders();
        if (chunksCount === 0) {
          res.write(
            `${JSON.stringify({
              type: 'error',
              errorCode: 'EMPTY_AUDIO',
              model: parsed.model,
              message: 'Nenhum bloco de áudio recebido no stream Gemini TTS.',
            })}\n`
          );
        } else {
          quotaState.usedToday += 1;
          quotaState.models[parsed.model].usedToday += 1;
          quotaState.models[parsed.model].cooldownUntil = 0;
          quotaState.models[parsed.model].lastError = null;
          quotaState.lastUpstreamError = null;
          res.write(
            `${JSON.stringify({
              type: 'done',
              modelUsed: parsed.model,
              voiceName: parsed.voiceName,
              chunksCount,
              latencyMs: Date.now() - started,
              usedToday: quotaState.usedToday,
              softLimitPerDay: DAILY_FREE_SOFT_LIMIT,
            })}\n`
          );
        }
      }
    } catch (err) {
      if (!clientAborted && !res.writableEnded) {
        const info = classifyGeminiError(err, parsed.model);
        if (!res.headersSent) {
          res.status(info.status).json({
            errorCode: info.errorCode,
            model: parsed.model,
            retryAfterSec: info.retryAfterSec,
            message: info.message,
          });
        } else {
          res.write(
            `${JSON.stringify({
              type: 'error',
              errorCode: info.errorCode,
              model: parsed.model,
              retryAfterSec: info.retryAfterSec,
              message: info.message,
            })}\n`
          );
        }
      }
    } finally {
      clearTimeout(timeoutId);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Serve binários WASM e workers da versão exata do onnxruntime-web instalada
  app.get('/vendor/ort/:filename', (req: Request, res: Response) => {
    const filename = path.basename(req.params.filename || '');
    if (!ALLOWED_ORT_FILES.has(filename)) {
      res.status(404).send('Not found');
      return;
    }

    const filePath = path.resolve(__dirname, 'node_modules/onnxruntime-web/dist', filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).send('WASM file missing');
      return;
    }

    if (filename.endsWith('.wasm')) {
      res.setHeader('Content-Type', 'application/wasm');
    } else {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  });

  // Serve o módulo ES piper_phonemize localmente sem CDN para JS
  app.get('/vendor/piper/piper_phonemize.js', (_req: Request, res: Response) => {
    const filePath = path.resolve(
      __dirname,
      'node_modules/@mintplex-labs/piper-tts-web/dist/piper-o91UDS6e.js'
    );
    if (!fs.existsSync(filePath)) {
      res.status(404).send('Phonemizer JS missing');
      return;
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NarraGol AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NarraGol AI server:', err);
  process.exit(1);
});
