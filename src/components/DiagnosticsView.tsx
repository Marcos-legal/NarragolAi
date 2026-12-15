import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  ListChecks,
  MemoryStick,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  ActiveVoiceEngineId,
  AssetCheckDetail,
  KOKORO_MODEL_INFO,
  KOKORO_VOICES,
  KokoroVoiceId,
  NarrationEmotionProfile,
  NarratorSettings,
  PIPER_RUNTIME_INFO,
  PIPER_VOICES,
  PiperVoiceId,
  SpeechStatus,
  VoiceEngineMode,
} from '../types/narragol';
import { humanVoiceEngine, VoicePlaybackMetrics } from '../services/humanVoiceEngine';
import { soundEffectsService } from '../services/soundEffectsService';

interface DiagnosticsViewProps {
  settings: NarratorSettings;
  onSaveSettings: (updated: NarratorSettings) => void;
  speechStatus: SpeechStatus;
}

interface MandatoryTestCase {
  id: 'teste1' | 'teste2' | 'teste3' | 'teste4';
  label: string;
  profile: NarrationEmotionProfile;
  text: string;
}

interface TestRunRecord {
  status: 'idle' | 'running' | 'ok' | 'error';
  engineUsed?: ActiveVoiceEngineId;
  latencyMs?: number;
  durationMs?: number;
  error?: string;
}

const MANDATORY_AUDIO_TESTS: MandatoryTestCase[] = [
  {
    id: 'teste1',
    label: 'TESTE 1 · Construção Normal',
    profile: 'normal',
    text: 'Boa troca de passes. O time avança pelo meio e procura espaço.',
  },
  {
    id: 'teste2',
    label: 'TESTE 2 · Chance Clara / Defesa',
    profile: 'goalkeeper_save',
    text: 'Olha a oportunidade! Preparou, bateu... QUE DEFESA ESPETACULAR!',
  },
  {
    id: 'teste3',
    label: 'TESTE 3 · Gol Emocionante',
    profile: 'goal',
    text: 'GOOOOOOOOOOL! É REDE! Que jogada maravilhosa! A torcida vai à loucura!',
  },
  {
    id: 'teste4',
    label: 'TESTE 4 · Gol Decisivo',
    profile: 'decisive_goal',
    text: 'Vai para a cobrança... correu, bateu... GOOOOOOL! É GOL DA VITÓRIA!',
  },
];

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function formatModeTitle(mode: VoiceEngineMode): string {
  switch (mode) {
    case 'kokoro_local':
      return 'Kokoro-82M Offline (ONNX Local)';
    case 'piper_local':
      return 'Piper TTS Offline (VITS Local)';
    case 'gemini_flash':
      return 'Gemini 3.8 Flash TTS (Nuvem)';
    case 'gemini_flash_lite':
      return 'Gemini 3.8 Flash-Lite TTS (Nuvem)';
    case 'offline_tts':
      return 'Voz Padrão Android / Sistema';
    case 'auto':
      return 'Automático (Gemini → Kokoro → Piper)';
  }
}

export const DiagnosticsView: React.FC<DiagnosticsViewProps> = ({
  settings,
  onSaveSettings,
  speechStatus,
}) => {
  const [preflightBusy, setPreflightBusy] = useState(false);
  const [runningSequence, setRunningSequence] = useState(false);
  const [testRecords, setTestRecords] = useState<Record<string, TestRunRecord>>({});
  const sequenceCancelRef = useRef(false);

  useEffect(() => {
    void humanVoiceEngine.refreshAssetsDiagnostics(settings);
  }, [settings.voiceEngineMode, settings.kokoroVoiceId, settings.piperVoiceId]);

  const d = speechStatus.diagnostics;

  const handlePreflight = async () => {
    setPreflightBusy(true);
    try {
      await humanVoiceEngine.runDiagnosticPreflight(settings);
    } finally {
      setPreflightBusy(false);
    }
  };

  const runSingleTest = (test: MandatoryTestCase): Promise<boolean> => {
    return new Promise((resolve) => {
      humanVoiceEngine.setMuted(false);
      humanVoiceEngine.unlockAudio();
      soundEffectsService.unlock();

      setTestRecords((prev) => ({
        ...prev,
        [test.id]: { status: 'running' },
      }));

      let settled = false;
      let isFirstSyncSnapshot = true;
      let unsubscribe: () => void = () => {};

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          unsubscribe();
          const latestStatus = humanVoiceEngine.getStatus();
          setTestRecords((prev) => ({
            ...prev,
            [test.id]: {
              status: 'error',
              error:
                latestStatus.lastError ||
                'Tempo limite aguardando síntese/reprodução no motor selecionado.',
            },
          }));
          resolve(false);
        }
      }, 45_000);

      unsubscribe = humanVoiceEngine.subscribe((st) => {
        if (isFirstSyncSnapshot) {
          isFirstSyncSnapshot = false;
          return;
        }
        if (settled) return;
        if (st.lastError && !st.isGeneratingAudio && !st.isSpeaking && st.queueSize === 0) {
          settled = true;
          window.clearTimeout(timer);
          unsubscribe();
          setTestRecords((prev) => ({
            ...prev,
            [test.id]: {
              status: 'error',
              error: st.lastError || 'Falha na geração/reprodução.',
            },
          }));
          resolve(false);
        }
      });

      if (
        (test.profile === 'goal' || test.profile === 'decisive_goal') &&
        settings.crowdSoundEffects
      ) {
        soundEffectsService.playGoalCelebration(settings.volume);
      }

      humanVoiceEngine.enqueue({
        text: test.text,
        emotionProfile: test.profile,
        priority: 3,
        bypassCooldown: true,
        settings,
        onComplete: (metrics: VoicePlaybackMetrics) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          unsubscribe();
          setTestRecords((prev) => ({
            ...prev,
            [test.id]: {
              status: 'ok',
              engineUsed: metrics.engineUsed,
              latencyMs: metrics.latencyMs,
              durationMs: metrics.audioDurationMs,
            },
          }));
          resolve(true);
        },
      });
    });
  };

  const runAllFourTests = async () => {
    sequenceCancelRef.current = false;
    setRunningSequence(true);
    try {
      for (const test of MANDATORY_AUDIO_TESTS) {
        if (sequenceCancelRef.current) break;
        const ok = await runSingleTest(test);
        if (!ok || sequenceCancelRef.current) break;
        await new Promise((r) => window.setTimeout(r, 450));
      }
    } finally {
      setRunningSequence(false);
    }
  };

  const stopAll = () => {
    sequenceCancelRef.current = true;
    setRunningSequence(false);
    humanVoiceEngine.stopAll();
    soundEffectsService.stopAll();
  };

  const selectEngineMode = (mode: VoiceEngineMode) => {
    onSaveSettings({ ...settings, voiceEngineMode: mode });
  };

  const renderAssetTable = (title: string, assets: AssetCheckDetail[], allOk: boolean) => (
    <div className="rounded-xl border border-[#27303F] bg-[#12161D] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs font-extrabold text-white">
          <HardDrive className="h-4 w-4 text-emerald-400" />
          {title}
        </span>
        <span
          className={`text-xs font-bold ${allOk ? 'text-emerald-400' : 'text-amber-300'}`}
        >
          {allOk ? 'Íntegro e Completo' : 'Pendente ou Incompleto'}
        </span>
      </div>

      {assets.length === 0 ? (
        <p className="text-xs text-zinc-400">Clique em “Verificar e Carregar Motor” para inspecionar.</p>
      ) : (
        <div className="space-y-2">
          {assets.map((asset) => (
            <div
              key={asset.name}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#27303F] bg-[#1A2029] px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                {asset.present && asset.valid ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                )}
                <div className="min-w-0">
                  <div className="truncate font-bold text-white">{asset.name}</div>
                  <div className="text-[11px] text-zinc-400">{asset.detail}</div>
                </div>
              </div>
              <div className="font-mono-tabular text-[11px] text-zinc-300 shrink-0">
                {formatBytes(asset.actualBytes)} / {formatBytes(asset.expectedBytes)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-extrabold text-white">
            DIAGNÓSTICO REAL DE VOZ E ÁUDIO
          </h2>
          <p className="text-xs text-zinc-400">
            Estado transparente de inicialização, geração, reprodução, memória e integridade local — sem erros ocultos nem fallback robótico silencioso.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={preflightBusy || Boolean(speechStatus.downloadingTargetId)}
            onClick={handlePreflight}
            className="flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-extrabold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40 whitespace-nowrap"
          >
            <RefreshCw className={`h-4 w-4 ${preflightBusy ? 'animate-spin' : ''}`} />
            Verificar e Carregar Motor
          </button>

          <button
            type="button"
            disabled={!speechStatus.hasLastNarration}
            onClick={() => humanVoiceEngine.repeatLastNarration(settings)}
            className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[#27303F] bg-[#1A2029] px-3.5 text-xs font-bold text-zinc-200 hover:border-emerald-400 disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCcw className="h-4 w-4" />
            Repetir Última
          </button>

          <button
            type="button"
            onClick={() => humanVoiceEngine.releaseNeuralMemory()}
            className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[#27303F] bg-[#1A2029] px-3.5 text-xs font-bold text-zinc-200 hover:border-amber-400 whitespace-nowrap"
          >
            <MemoryStick className="h-4 w-4 text-amber-400" />
            Liberar RAM ONNX
          </button>

          <button
            type="button"
            onClick={stopAll}
            className="flex min-h-[42px] items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 text-xs font-bold text-rose-300 hover:bg-rose-500/25 whitespace-nowrap"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            Parar
          </button>
        </div>
      </div>

      {/* Erro real visível em destaque se houver */}
      {speechStatus.lastError && (
        <div className="rounded-2xl border border-rose-500/50 bg-rose-500/10 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-extrabold text-rose-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            ERRO REAL DETECTADO
            {d.lastErrorPhase ? ` · FASE: ${d.lastErrorPhase.toUpperCase()}` : ''}
          </div>
          <p className="text-xs text-rose-100 leading-relaxed">{speechStatus.lastError}</p>
        </div>
      )}

      {/* Telemetria real solicitada pelo usuário */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl border border-[#27303F] bg-[#12161D] p-4 space-y-1">
          <span className="text-[11px] font-bold text-zinc-400">Motor Selecionado</span>
          <div className="text-sm font-extrabold text-white">
            {formatModeTitle(settings.voiceEngineMode)}
          </div>
          <div className="text-xs text-emerald-400">
            Em execução agora: {speechStatus.activeEngine}
          </div>
        </div>

        <div className="rounded-xl border border-[#27303F] bg-[#12161D] p-4 space-y-1">
          <span className="text-[11px] font-bold text-zinc-400">Modelo Carregado e Voz</span>
          <div className="text-sm font-extrabold text-white truncate">{d.loadedModelLabel}</div>
          <div className="text-xs text-zinc-300 truncate">
            Voz: {d.selectedVoiceLabel}
            {d.sampleRateHz ? ` · ${d.sampleRateHz} Hz` : ''}
          </div>
        </div>

        <div className="rounded-xl border border-[#27303F] bg-[#12161D] p-4 space-y-1">
          <span className="text-[11px] font-bold text-zinc-400">Estados do Pipeline</span>
          <div className="grid grid-cols-3 gap-1.5 pt-1 text-[11px]">
            <div className="rounded bg-[#1A2029] px-2 py-1">
              <div className="text-zinc-500">Init</div>
              <div className="font-bold text-white">{d.initState}</div>
            </div>
            <div className="rounded bg-[#1A2029] px-2 py-1">
              <div className="text-zinc-500">Geração</div>
              <div className="font-bold text-white">{d.generationState}</div>
            </div>
            <div className="rounded bg-[#1A2029] px-2 py-1">
              <div className="text-zinc-500">Áudio</div>
              <div className="font-bold text-white">{d.playbackState}</div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#27303F] bg-[#12161D] p-4 space-y-1">
          <span className="text-[11px] font-bold text-zinc-400">Tempo de Geração e Duração</span>
          <div className="font-mono-tabular text-sm font-extrabold text-emerald-400">
            {d.lastGenerationMs !== null ? `${d.lastGenerationMs} ms` : '—'}{' '}
            <span className="text-xs font-normal text-zinc-400">
              (áudio:{' '}
              {d.lastPlaybackDurationMs !== null
                ? `${(d.lastPlaybackDurationMs / 1000).toFixed(2)}s`
                : '—'}
              )
            </span>
          </div>
          <div className="text-xs text-zinc-400">
            Cache PCM: {speechStatus.cacheSize} frase(s) · Fila: {speechStatus.queueSize}
          </div>
        </div>

        <div className="rounded-xl border border-[#27303F] bg-[#12161D] p-4 space-y-1">
          <span className="text-[11px] font-bold text-zinc-400">Uso de Memória</span>
          <div className="font-mono-tabular text-sm font-extrabold text-white">
            {d.memoryUsedMb !== null
              ? `${d.memoryUsedMb} MB / ${d.memoryLimitMb} MB Heap`
              : 'Heap privado (não exposto pelo navegador)'}
          </div>
          <div className="text-xs text-zinc-400">{d.estimatedModelRamNote}</div>
        </div>

        <div className="rounded-xl border border-[#27303F] bg-[#12161D] p-4 space-y-1">
          <span className="text-[11px] font-bold text-zinc-400">Segundo Plano & Rede</span>
          <div className="text-sm font-extrabold text-white">
            {d.backgroundAudioReady ? 'MediaSession API Ativa' : 'WebAudio Padrão'}
          </div>
          <div className="text-xs text-zinc-400">
            Fallback robótico silencioso:{' '}
            <strong className={settings.allowRoboticFallback ? 'text-amber-300' : 'text-emerald-400'}>
              {settings.allowRoboticFallback ? 'Autorizado manualmente' : 'Bloqueado'}
            </strong>
          </div>
        </div>
      </section>

      {/* Progresso de download se estiver baixando */}
      {speechStatus.downloadProgress && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between font-bold text-emerald-300">
            <span>
              Baixando {speechStatus.downloadProgress.targetId} ({speechStatus.downloadProgress.phase})
            </span>
            <span className="font-mono-tabular">{speechStatus.downloadProgress.percent}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-black/40">
            <div
              className="h-full bg-emerald-400 transition-all"
              style={{ width: `${speechStatus.downloadProgress.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* Escolha manual de motor e downloads locais */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <Cpu className="h-4 w-4 text-emerald-400" />
              Seleção Manual de Motor e Gerenciamento Offline
            </h3>
            <p className="text-xs text-zinc-400">
              Escolha explicitamente qual motor deseja testar ou baixe os pesos neurais locais para rodar 100% sem internet.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              ['kokoro_local', 'Kokoro-82M Offline (Recomendado offline)'],
              ['piper_local', 'Piper TTS Offline (Alternativa leve)'],
              ['gemini_flash_lite', 'Gemini 3.8 Flash-Lite TTS (Nuvem)'],
              ['gemini_flash', 'Gemini 3.8 Flash TTS (Nuvem)'],
              ['auto', 'Automático (Gemini → Kokoro → Piper)'],
              ['offline_tts', 'Voz Nativa do Sistema (Robótica)'],
            ] as Array<[VoiceEngineMode, string]>
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => selectEngineMode(mode)}
              className={`rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                settings.voiceEngineMode === mode
                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                  : 'border-[#27303F] bg-[#1A2029] text-zinc-300 hover:border-zinc-500'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Voz Kokoro + Download */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#27303F] pt-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-zinc-300">Voz Kokoro-82M:</span>
            {KOKORO_VOICES.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => onSaveSettings({ ...settings, kokoroVoiceId: v.id as KokoroVoiceId })}
                className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                  settings.kokoroVoiceId === v.id
                    ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                    : 'border-[#27303F] bg-[#1A2029] text-zinc-300'
                }`}
              >
                {v.id}
              </button>
            ))}

            <span className="ml-2 font-bold text-zinc-300">Voz Piper:</span>
            {PIPER_VOICES.map((pv) => (
              <button
                key={pv.id}
                type="button"
                onClick={() => onSaveSettings({ ...settings, piperVoiceId: pv.id as PiperVoiceId })}
                className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                  settings.piperVoiceId === pv.id
                    ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                    : 'border-[#27303F] bg-[#1A2029] text-zinc-300'
                }`}
              >
                {pv.id.replace('pt_BR-', '').replace('-medium', '')}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {!d.kokoroIntegrityOk ? (
              <button
                type="button"
                disabled={Boolean(speechStatus.downloadingTargetId)}
                onClick={() => void humanVoiceEngine.downloadKokoroBundle([settings.kokoroVoiceId])}
                className="flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-extrabold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar Kokoro ({settings.kokoroVoiceId} · {KOKORO_MODEL_INFO.sizeLabel})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void humanVoiceEngine.removeKokoroModels()}
                className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 text-xs font-bold text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remover Kokoro
              </button>
            )}

            {!d.piperIntegrityOk ? (
              <button
                type="button"
                disabled={Boolean(speechStatus.downloadingTargetId)}
                onClick={() => void humanVoiceEngine.downloadPiperVoice(settings.piperVoiceId)}
                className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/15 px-3 text-xs font-bold text-amber-300 hover:bg-amber-400/25 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar Piper ({settings.piperVoiceId} · {PIPER_RUNTIME_INFO.sizeLabel}+)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void humanVoiceEngine.removePiperVoice(settings.piperVoiceId)}
                className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 text-xs font-bold text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remover Piper
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Os 4 Testes Obrigatórios de Áudio Reais */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <ListChecks className="h-4 w-4 text-emerald-400" />
              4 Testes Obrigatórios de Áudio Real ({formatModeTitle(settings.voiceEngineMode)})
            </h3>
            <p className="text-xs text-zinc-400">
              Executa síntese e reprodução reais exatamente no motor selecionado, registrando latência, duração ou erro sem mascaramento.
            </p>
          </div>

          <button
            type="button"
            disabled={runningSequence || speechStatus.isGeneratingAudio}
            onClick={() => void runAllFourTests()}
            className="flex min-h-[40px] items-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-extrabold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {runningSequence ? 'Executando 4 Testes...' : 'Executar os 4 Testes em Sequência'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {MANDATORY_AUDIO_TESTS.map((test) => {
            const rec = testRecords[test.id] || { status: 'idle' };
            return (
              <div
                key={test.id}
                className="flex flex-col justify-between rounded-xl border border-[#27303F] bg-[#1A2029] p-3.5 space-y-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-white">{test.label}</span>
                    {rec.status === 'ok' && (
                      <span className="text-[11px] font-bold text-emerald-400">
                        OK · {rec.engineUsed} ({rec.latencyMs} ms /{' '}
                        {((rec.durationMs || 0) / 1000).toFixed(2)}s)
                      </span>
                    )}
                    {rec.status === 'running' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300">
                        <Activity className="h-3 w-3 animate-pulse" /> Sintetizando...
                      </span>
                    )}
                    {rec.status === 'error' && (
                      <span className="text-[11px] font-bold text-rose-400">FALHOU</span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-200 leading-relaxed">“{test.text}”</p>
                  {rec.error && (
                    <p className="rounded border border-rose-500/40 bg-rose-500/10 p-2 text-[11px] text-rose-200">
                      {rec.error}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={runningSequence || speechStatus.isGeneratingAudio}
                  onClick={() => void runSingleTest(test)}
                  className="flex min-h-[38px] items-center justify-center gap-2 rounded-lg border border-[#27303F] bg-[#12161D] px-3 text-xs font-bold text-white hover:border-emerald-400 disabled:opacity-40"
                >
                  <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                  Reproduzir {test.id.toUpperCase()}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Integridade de arquivos locais */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {renderAssetTable(
          `Integridade Kokoro-82M (${settings.kokoroVoiceId})`,
          d.kokoroAssets,
          d.kokoroIntegrityOk
        )}
        {renderAssetTable(
          `Integridade Piper (${settings.piperVoiceId})`,
          d.piperAssets,
          d.piperIntegrityOk
        )}
      </div>
    </div>
  );
};
