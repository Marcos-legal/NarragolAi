import React, { useEffect, useState } from 'react';
import {
  Volume2,
  Sparkles,
  CheckSquare,
  Square,
  Mic,
  Drum,
  ShieldCheck,
  RotateCcw,
  Cpu,
  FlaskConical,
  Info,
  Download,
  Trash2,
  CheckCircle2,
  HardDrive,
  BookA,
  Plus,
  Cloud,
  WifiOff,
  Activity,
  AlertTriangle,
} from 'lucide-react';
import {
  CommentaryFrequency,
  EVENT_LABELS,
  GEMINI_VOICES,
  GoalCelebrationDuration,
  IntensityLevel,
  KOKORO_MODEL_INFO,
  KOKORO_VOICES,
  KokoroVoiceId,
  MatchEventType,
  NARRATOR_STYLES,
  NarratorSettings,
  PIPER_RUNTIME_INFO,
  PIPER_VOICES,
  PiperVoiceCatalogEntry,
  PronunciationEntry,
  SpeechStatus,
  VoiceEngineMode,
} from '../types/narragol';
import { humanVoiceEngine } from '../services/humanVoiceEngine';
import { soundEffectsService } from '../services/soundEffectsService';

interface SettingsViewProps {
  settings: NarratorSettings;
  onSaveSettings: (settings: NarratorSettings) => void;
  onResetSettings: () => void;
  onOpenVoiceLab: () => void;
  onOpenDiagnostics: () => void;
  speechStatus: SpeechStatus;
}

const INTENSITIES: Array<{ id: IntensityLevel; label: string }> = [
  { id: 'baixa', label: 'Baixa' },
  { id: 'media', label: 'Média' },
  { id: 'alta', label: 'Alta' },
  { id: 'explosiva', label: 'Explosiva' },
];

const FREQUENCIES: Array<{ id: CommentaryFrequency; label: string }> = [
  { id: 'baixa', label: 'Moderada' },
  { id: 'media', label: 'Equilibrada' },
  { id: 'alta', label: 'Intensa' },
];

const GOAL_DURATIONS: Array<{ id: GoalCelebrationDuration; label: string }> = [
  { id: 'curta', label: 'Curta' },
  { id: 'media', label: 'Média' },
  { id: 'longa', label: 'Longa' },
];

const ENGINE_MODES: Array<{
  id: VoiceEngineMode;
  label: string;
  description: string;
}> = [
  {
    id: 'auto',
    label: 'Automático (Recomendado)',
    description:
      'Prioridade: 1) Gemini 3.8 Flash TTS → 2) Gemini 3.8 Flash-Lite TTS → 3) Alternativa Offline.',
  },
  {
    id: 'gemini_flash',
    label: 'Gemini 3.8 Flash TTS',
    description:
      'Interpretação expressiva e direção de voz humana; recorre ao Lite ou Offline se atingir cota.',
  },
  {
    id: 'gemini_flash_lite',
    label: 'Gemini 3.8 Flash-Lite TTS',
    description: 'Alternativa neural mais econômica e rápida com fallback offline automático.',
  },
  {
    id: 'kokoro_local',
    label: 'Kokoro-82M Offline',
    description: 'Modelo local 100% sem internet no dispositivo (requer download local).',
  },
  {
    id: 'piper_local',
    label: 'Piper TTS Offline',
    description: 'Alternativa offline leve (requer download local do modelo pt_BR).',
  },
  {
    id: 'offline_tts',
    label: 'Voz Padrão Android / Sistema',
    description: 'Síntese nativa instantânea sem depender de internet ou downloads extras.',
  },
];

type PendingConsent =
  | { kind: 'kokoro'; voices: KokoroVoiceId[] }
  | { kind: 'piper'; voice: PiperVoiceCatalogEntry }
  | null;

function formatActiveEngine(status: SpeechStatus, settings: NarratorSettings): string {
  if (status.activeEngine === 'gemini-flash-tts') {
    return `Gemini 3.8 Flash TTS (${status.activeGeminiVoiceName || settings.geminiVoiceName})`;
  }
  if (status.activeEngine === 'gemini-flash-lite-tts') {
    return `Gemini 3.8 Flash-Lite TTS (${status.activeGeminiVoiceName || settings.geminiVoiceName})`;
  }
  if (status.activeEngine === 'kokoro-local') {
    return `Kokoro-82M Offline (${status.activeKokoroVoiceId || settings.kokoroVoiceId})`;
  }
  if (status.activeEngine === 'piper-local') {
    return `Piper Offline (${status.activePiperVoiceId || settings.piperVoiceId})`;
  }
  if (status.activeEngine === 'android-offline-tts') {
    return 'Voz Padrão Offline (Android / Dispositivo)';
  }
  if (status.lastError || status.diagnostics.initState === 'error') {
    return 'Erro / Indisponível (ver diagnóstico abaixo)';
  }
  if (settings.voiceEngineMode === 'kokoro_local') {
    return status.diagnostics.kokoroIntegrityOk &&
      status.downloadedKokoroVoices.includes(settings.kokoroVoiceId)
      ? `Pronto · Kokoro-82M Offline (${settings.kokoroVoiceId})`
      : `Pendente de Download · Kokoro-82M (${settings.kokoroVoiceId})`;
  }
  if (settings.voiceEngineMode === 'piper_local') {
    return status.diagnostics.piperIntegrityOk &&
      status.downloadedPiperVoices.includes(settings.piperVoiceId)
      ? `Pronto · Piper Offline (${settings.piperVoiceId})`
      : `Pendente de Download · Piper (${settings.piperVoiceId})`;
  }
  if (settings.voiceEngineMode === 'offline_tts') {
    return 'Pronto · Voz Padrão do Sistema';
  }
  if (
    settings.allowExternalTts &&
    status.geminiConfigured &&
    !status.geminiQuotaExceeded
  ) {
    return settings.voiceEngineMode === 'gemini_flash_lite'
      ? `Pronto · Gemini 3.8 Flash-Lite TTS (${settings.geminiVoiceName})`
      : `Pronto · Gemini 3.8 Flash TTS (${settings.geminiVoiceName})`;
  }
  if (
    status.diagnostics.kokoroIntegrityOk &&
    status.downloadedKokoroVoices.includes(settings.kokoroVoiceId)
  ) {
    return `Pronto · Kokoro-82M Offline (${settings.kokoroVoiceId})`;
  }
  if (
    status.diagnostics.piperIntegrityOk &&
    status.downloadedPiperVoices.includes(settings.piperVoiceId)
  ) {
    return `Pronto · Piper Offline (${settings.piperVoiceId})`;
  }
  return 'Aguardando seleção ou download de motor neural';
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onSaveSettings,
  onResetSettings,
  onOpenVoiceLab,
  onOpenDiagnostics,
  speechStatus,
}) => {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [pendingConsent, setPendingConsent] = useState<PendingConsent>(null);
  const [newWritten, setNewWritten] = useState('');
  const [newSpoken, setNewSpoken] = useState('');

  useEffect(() => {
    const ptVoices = humanVoiceEngine.getPtBrVoices();
    setVoices(ptVoices.length > 0 ? ptVoices : humanVoiceEngine.getVoices());
  }, [speechStatus.availableVoicesCount]);

  const update = <K extends keyof NarratorSettings>(key: K, value: NarratorSettings[K]) => {
    const next = { ...settings, [key]: value };
    onSaveSettings(next);
    if (key === 'volume' && typeof value === 'number') {
      humanVoiceEngine.updateLiveVolume(value);
    }
  };

  const toggleEvent = (type: MatchEventType) => {
    onSaveSettings({
      ...settings,
      enabledEvents: {
        ...settings.enabledEvents,
        [type]: !settings.enabledEvents[type],
      },
    });
  };

  const confirmDownload = async () => {
    if (!pendingConsent) return;
    const action = pendingConsent;
    setPendingConsent(null);

    if (action.kind === 'kokoro') {
      const ok = await humanVoiceEngine.downloadKokoroBundle(action.voices);
      if (ok && action.voices.length === 1) {
        update('kokoroVoiceId', action.voices[0]);
      }
    } else {
      const ok = await humanVoiceEngine.downloadPiperVoice(action.voice.id);
      if (ok) {
        update('piperVoiceId', action.voice.id);
      }
    }
  };

  const addPronunciationEntry = () => {
    const written = newWritten.trim();
    const spoken = newSpoken.trim();
    if (!written || !spoken) return;

    const entry: PronunciationEntry = {
      id: `dict-${Date.now()}`,
      written,
      spoken,
      enabled: true,
    };
    update('pronunciationDictionary', [entry, ...settings.pronunciationDictionary]);
    setNewWritten('');
    setNewSpoken('');
  };

  const togglePronunciationEntry = (id: string) => {
    update(
      'pronunciationDictionary',
      settings.pronunciationDictionary.map((e) =>
        e.id === id ? { ...e, enabled: !e.enabled } : e
      )
    );
  };

  const updatePronunciationSpoken = (id: string, spoken: string) => {
    update(
      'pronunciationDictionary',
      settings.pronunciationDictionary.map((e) => (e.id === id ? { ...e, spoken } : e))
    );
  };

  const deletePronunciationEntry = (id: string) => {
    update(
      'pronunciationDictionary',
      settings.pronunciationDictionary.filter((e) => e.id !== id)
    );
  };

  const testVoice = () => {
    humanVoiceEngine.setMuted(false);
    humanVoiceEngine.unlockAudio();
    humanVoiceEngine.enqueue({
      text: 'Trabalha a bola no meio... procura espaço... boa troca de passes!',
      emotionProfile: 'normal',
      priority: 3,
      bypassCooldown: true,
      settings,
    });
  };

  const testSaveExample = () => {
    humanVoiceEngine.setMuted(false);
    humanVoiceEngine.unlockAudio();
    humanVoiceEngine.enqueue({
      text: 'Preparou... bateu... DEFENDEU O GOLEIRO! INACREDITÁVEL! Uma defesa simplesmente espetacular!',
      emotionProfile: 'goalkeeper_save',
      priority: 3,
      bypassCooldown: true,
      settings,
    });
  };

  const testGoalExample = () => {
    humanVoiceEngine.setMuted(false);
    humanVoiceEngine.unlockAudio();
    soundEffectsService.unlock();
    if (settings.crowdSoundEffects) {
      soundEffectsService.playGoalCelebration(settings.volume);
    }
    humanVoiceEngine.enqueue({
      text: 'Olha o chute! GOOOOOOOOOL! É REDE! Uma pintura! Que jogada espetacular!',
      emotionProfile: 'goal',
      priority: 3,
      bypassCooldown: true,
      settings,
    });
  };

  const testDictionaryPronunciation = (writtenSample: string) => {
    humanVoiceEngine.setMuted(false);
    humanVoiceEngine.unlockAudio();
    humanVoiceEngine.enqueue({
      text: `Bola nos pés de ${writtenSample}, avança com perigo pelo meio!`,
      emotionProfile: 'dangerous_attack',
      priority: 3,
      bypassCooldown: true,
      settings,
    });
  };

  const allKokoroReady =
    speechStatus.kokoroModelCached &&
    speechStatus.runtimeCached &&
    KOKORO_VOICES.every((v) => speechStatus.downloadedKokoroVoices.includes(v.id));

  const usingExternalService =
    settings.allowExternalTts &&
    speechStatus.geminiConfigured &&
    !speechStatus.geminiQuotaExceeded &&
    settings.voiceEngineMode !== 'offline_tts' &&
    settings.voiceEngineMode !== 'kokoro_local' &&
    settings.voiceEngineMode !== 'piper_local';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-extrabold text-white">VOZ E NARRAÇÃO</h2>
          <p className="text-xs text-zinc-400">
            Configure a voz neural Gemini 3.8 TTS, voz offline do dispositivo, estilo esportivo e privacidade.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenDiagnostics}
            className="flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 text-xs font-bold text-amber-300 hover:bg-amber-400/20 whitespace-nowrap"
          >
            <Activity className="h-4 w-4" />
            Diagnóstico de Voz
          </button>

          <button
            type="button"
            onClick={onOpenVoiceLab}
            className="flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-4 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
          >
            <FlaskConical className="h-4 w-4" />
            Testes Comparativos de Voz
          </button>

          <button
            type="button"
            onClick={onResetSettings}
            className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#27303F] bg-[#1A2029] px-4 text-xs font-bold text-zinc-300 hover:border-amber-400 hover:text-white whitespace-nowrap"
          >
            <RotateCcw className="h-4 w-4" />
            Restaurar Configurações
          </button>
        </div>
      </div>

      {/* Status do motor ativo, privacidade e cota gratuita */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Cpu className="h-4 w-4 text-emerald-400" />
            <span>Motor Ativo: {formatActiveEngine(speechStatus, settings)}</span>
          </div>

          {usingExternalService ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Cloud className="h-3.5 w-3.5" />
              Serviço Externo Ativo (Somente Texto)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <WifiOff className="h-3.5 w-3.5" />
              Modo Offline / Local
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400">
          <span>
            Estado:{' '}
            <strong className="text-zinc-200">
              {speechStatus.downloadingTargetId
                ? `Baixando ${speechStatus.downloadingTargetId}...`
                : speechStatus.isGeneratingAudio
                  ? 'Gerando interpretação neural...'
                  : speechStatus.isSpeaking
                    ? 'Narrando agora'
                    : speechStatus.supported
                      ? 'Funcionando'
                      : 'Indisponível'}
            </strong>
          </span>

          <span>
            API Gemini TTS:{' '}
            <strong
              className={
                speechStatus.geminiConfigured
                  ? speechStatus.geminiQuotaExceeded
                    ? 'text-amber-300'
                    : 'text-emerald-400'
                  : 'text-zinc-300'
              }
            >
              {!speechStatus.geminiConfigured
                ? 'Não configurada no servidor (usando offline)'
                : speechStatus.geminiQuotaExceeded
                  ? 'Cota gratuita diária atingida (10 req/dia/modelo · fallback offline ativo)'
                  : speechStatus.geminiFlashQuotaExceeded
                    ? 'Flash em pausa gratuita (usando Flash-Lite)'
                    : 'Configurada e disponível'}
            </strong>
          </span>

          {speechStatus.geminiConfigured && (
            <span className="font-mono-tabular">
              Plano gratuito:{' '}
              <strong className="text-zinc-200">
                {speechStatus.geminiFreeTierDailyPerModelLimit} req/dia/modelo
              </strong>
              {' · '}Uso sessão:{' '}
              <strong className="text-zinc-200">
                {speechStatus.geminiUsedToday}/{speechStatus.geminiSoftLimitPerDay}
              </strong>
            </span>
          )}

          {speechStatus.lastLatencyMs !== null && (
            <span className="font-mono-tabular">
              Latência:{' '}
              <strong className="text-emerald-400">{speechStatus.lastLatencyMs} ms</strong>
            </span>
          )}

          <span className="font-mono-tabular">
            Cache: <strong className="text-zinc-200">{speechStatus.cacheSize}</strong>
          </span>
        </div>

        {speechStatus.downloadProgress && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-1.5 text-xs">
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

        {speechStatus.lastError ? (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 space-y-2.5 text-xs text-rose-200">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
              <div>
                <div className="font-extrabold text-rose-300">
                  Erro Real no Motor de Voz
                  {speechStatus.diagnostics.lastErrorPhase
                    ? ` (${speechStatus.diagnostics.lastErrorPhase.toUpperCase()})`
                    : ''}
                </div>
                <p className="mt-0.5">{speechStatus.lastError}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onOpenDiagnostics}
                className="rounded-lg bg-rose-500 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-rose-400"
              >
                Abrir Diagnóstico e Correção
              </button>
              <button
                type="button"
                onClick={() => update('voiceEngineMode', 'kokoro_local')}
                className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-bold text-emerald-300"
              >
                Usar Kokoro-82M
              </button>
              <button
                type="button"
                onClick={() => update('voiceEngineMode', 'piper_local')}
                className="rounded-lg border border-amber-400/40 bg-amber-400/15 px-3 py-1.5 text-[11px] font-bold text-amber-300"
              >
                Usar Piper Offline
              </button>
              <button
                type="button"
                onClick={() => update('voiceEngineMode', 'offline_tts')}
                className="rounded-lg border border-[#27303F] bg-[#1A2029] px-3 py-1.5 text-[11px] font-bold text-zinc-200"
              >
                Usar Voz do Sistema
              </button>
            </div>
          </div>
        ) : (
          speechStatus.lastNotice && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
              <Info className="h-4 w-4 shrink-0 text-amber-300" />
              <span>{speechStatus.lastNotice}</span>
            </div>
          )
        )}

        <div className="flex flex-col gap-3 border-t border-[#27303F] pt-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2 text-xs text-zinc-400">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
              <span>
                Privacidade e proteção de custos: apenas o texto curto da narração é enviado pela
                API segura do servidor (nunca imagens ou áudio do jogo). Nível gratuito priorizado e
                sem ativação automática de planos pagos.
              </span>
            </div>

            <button
              type="button"
              onClick={() => update('allowExternalTts', !settings.allowExternalTts)}
              className={`flex min-h-[38px] shrink-0 items-center gap-2 rounded-lg border px-3 text-xs font-bold whitespace-nowrap ${
                settings.allowExternalTts
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-[#27303F] bg-[#1A2029] text-zinc-300'
              }`}
            >
              {settings.allowExternalTts ? (
                <CheckSquare className="h-4 w-4" />
              ) : (
                <Square className="h-4 w-4" />
              )}
              Permitir serviço Gemini externo
            </button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-t border-[#27303F]/60 pt-2.5">
            <span className="text-xs text-zinc-400">
              Proteção contra voz robótica silenciosa: quando desmarcado, falhas exibem a causa real e permitem escolher outro motor manualmente.
            </span>
            <button
              type="button"
              onClick={() => update('allowRoboticFallback', !settings.allowRoboticFallback)}
              className={`flex min-h-[36px] shrink-0 items-center gap-2 rounded-lg border px-3 text-xs font-bold whitespace-nowrap ${
                settings.allowRoboticFallback
                  ? 'border-amber-400/50 bg-amber-400/10 text-amber-300'
                  : 'border-[#27303F] bg-[#1A2029] text-zinc-300'
              }`}
            >
              {settings.allowRoboticFallback ? (
                <CheckSquare className="h-4 w-4" />
              ) : (
                <Square className="h-4 w-4" />
              )}
              Permitir fallback automático para voz do sistema
            </button>
          </div>
        </div>
      </section>

      {/* Botões obrigatórios de teste rápido */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5">
        <h3 className="mb-3 text-sm font-bold text-white">Testes Imediatos de Narração</h3>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={testVoice}
            className="flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-extrabold text-zinc-950 hover:bg-emerald-400 whitespace-nowrap"
          >
            <Volume2 className="h-4 w-4" />
            TESTAR VOZ
          </button>

          <button
            type="button"
            onClick={testSaveExample}
            className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#27303F] bg-[#1A2029] px-4 text-xs font-bold text-white hover:border-emerald-400 whitespace-nowrap"
          >
            <Volume2 className="h-4 w-4 text-emerald-400" />
            OUVIR EXEMPLO DE DEFESA
          </button>

          <button
            type="button"
            onClick={testGoalExample}
            className="flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-400 px-4 text-xs font-extrabold text-zinc-950 hover:bg-amber-300 whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4" />
            OUVIR EXEMPLO DE GOL
          </button>
        </div>
      </section>

      {/* Voz Neural (Gemini 3.8 TTS) e Prioridade de Motor */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-white">
            Voz Neural (Gemini 3.8 Flash TTS / Flash-Lite TTS) & Motor de Voz
          </h3>
          <p className="text-xs text-zinc-400">
            Escolha a prioridade do motor e o timbre original do narrador mantido consistente durante toda a partida.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {ENGINE_MODES.map((mode) => {
            const active = settings.voiceEngineMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => update('voiceEngineMode', mode.id)}
                className={`rounded-xl border p-3.5 text-left transition ${
                  active
                    ? 'border-emerald-400 bg-emerald-500/10'
                    : 'border-[#27303F] bg-[#1A2029] hover:border-zinc-500'
                }`}
              >
                <div className="text-xs font-extrabold text-white">{mode.label}</div>
                <p className="mt-1 text-[11px] text-zinc-400">{mode.description}</p>
              </button>
            );
          })}
        </div>

        {/* Seleção do timbre neural Gemini */}
        <div className="border-t border-[#27303F] pt-4 space-y-2.5">
          <div className="text-xs font-bold text-zinc-300">
            Timbre da Voz Neural Gemini (Identidade Consistente na Partida)
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {GEMINI_VOICES.map((voice) => {
              const active = settings.geminiVoiceName === voice.id;
              return (
                <button
                  key={voice.id}
                  type="button"
                  onClick={() => update('geminiVoiceName', voice.id)}
                  className={`rounded-xl border p-3 text-left transition ${
                    active
                      ? 'border-emerald-400 bg-emerald-500/10'
                      : 'border-[#27303F] bg-[#1A2029] hover:border-zinc-500'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-white">{voice.label}</span>
                    {active && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />}
                  </div>
                  <div className="mt-1 text-[11px] font-semibold text-emerald-400">
                    {voice.timbre}
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-400">{voice.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Voz Padrão Android / Navegador (Offline) */}
        <div className="border-t border-[#27303F] pt-4">
          <label className="mb-1.5 block text-xs font-semibold text-zinc-400">
            Voz Padrão Android / Dispositivo (Alternativa Offline · {voices.length} encontradas)
          </label>
          <select
            value={settings.voiceURI}
            onChange={(e) => update('voiceURI', e.target.value)}
            className="min-h-[44px] w-full rounded-lg border border-[#27303F] bg-[#090B0E] px-3 text-xs text-white outline-none focus:border-emerald-400"
          >
            <option value="">Automática (Português Brasil)</option>
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Personalidade / Estilo do Narrador */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
          <Mic className="h-4 w-4 text-emerald-400" />
          Estilo de Narrador
        </h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {NARRATOR_STYLES.map((style) => {
            const active = settings.style === style.id;
            return (
              <button
                key={style.id}
                type="button"
                onClick={() => update('style', style.id)}
                className={`rounded-xl border p-3.5 text-left transition ${
                  active
                    ? 'border-emerald-400 bg-emerald-500/10'
                    : 'border-[#27303F] bg-[#1A2029] hover:border-zinc-500'
                }`}
              >
                <div className="text-sm font-bold text-white">{style.label}</div>
                <p className="mt-1 text-xs text-zinc-400">{style.description}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Controles finos: Intensidade Emocional, Frequência, Duração de Gol, Velocidade, Tom e Volume */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5 space-y-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div>
            <label className="mb-2 block text-xs font-bold text-zinc-400">
              Intensidade Emocional
            </label>
            <div className="grid grid-cols-2 gap-2">
              {INTENSITIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => update('intensity', item.id)}
                  className={`min-h-[42px] rounded-xl border text-xs font-bold transition whitespace-nowrap ${
                    settings.intensity === item.id
                      ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                      : 'border-[#27303F] bg-[#1A2029] text-zinc-300 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-xs font-bold text-zinc-400">
              Frequência dos Comentários
            </label>
            <div className="grid grid-cols-3 gap-2">
              {FREQUENCIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => update('commentaryFrequency', item.id)}
                  className={`min-h-[42px] rounded-xl border text-xs font-bold transition whitespace-nowrap ${
                    settings.commentaryFrequency === item.id
                      ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                      : 'border-[#27303F] bg-[#1A2029] text-zinc-300 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-xs font-bold text-zinc-400">
              Duração da Comemoração de Gol
            </label>
            <div className="grid grid-cols-3 gap-2">
              {GOAL_DURATIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => update('goalCelebrationDuration', item.id)}
                  className={`min-h-[42px] rounded-xl border text-xs font-bold transition whitespace-nowrap ${
                    settings.goalCelebrationDuration === item.id
                      ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                      : 'border-[#27303F] bg-[#1A2029] text-zinc-300 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-[#27303F] pt-4">
          <div>
            <label className="mb-1.5 flex justify-between text-xs font-semibold text-zinc-400">
              <span>Velocidade</span>
              <span className="font-mono-tabular text-emerald-400">
                {settings.rate.toFixed(2)}x
              </span>
            </label>
            <input
              type="range"
              min="0.80"
              max="1.25"
              step="0.05"
              value={settings.rate}
              onChange={(e) => update('rate', Number(e.target.value))}
              className="mt-2 w-full accent-emerald-500"
            />
          </div>

          <div>
            <label className="mb-1.5 flex justify-between text-xs font-semibold text-zinc-400">
              <span>Tom (Voz Padrão Android)</span>
              <span className="font-mono-tabular text-emerald-400">
                {settings.pitch.toFixed(2)}
              </span>
            </label>
            <input
              type="range"
              min="0.85"
              max="1.2"
              step="0.05"
              value={settings.pitch}
              onChange={(e) => update('pitch', Number(e.target.value))}
              className="mt-2 w-full accent-emerald-500"
            />
          </div>

          <div>
            <label className="mb-1.5 flex justify-between text-xs font-semibold text-zinc-400">
              <span>Volume da Narração</span>
              <span className="font-mono-tabular text-emerald-400">
                {Math.round(settings.volume * 100)}%
              </span>
            </label>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={settings.volume}
              onChange={(e) => update('volume', Number(e.target.value))}
              className="mt-2 w-full accent-emerald-500"
            />
          </div>
        </div>

        {/* Chamadas especiais e efeitos */}
        <div className="grid grid-cols-1 gap-3 border-t border-[#27303F] pt-4 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => update('specialGoalCalls', !settings.specialGoalCalls)}
            className="flex min-h-[56px] items-center justify-between rounded-xl border border-[#27303F] bg-[#1A2029] p-3.5 text-left"
          >
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-amber-400">
                <Sparkles className="h-4 w-4" />
                Chamadas especiais de gol
              </div>
              <p className="text-xs text-zinc-400">Comemoração prolongada e contextual</p>
            </div>
            {settings.specialGoalCalls ? (
              <CheckSquare className="h-5 w-5 shrink-0 text-emerald-400" />
            ) : (
              <Square className="h-5 w-5 shrink-0 text-zinc-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => update('starPlayerCalls', !settings.starPlayerCalls)}
            className="flex min-h-[56px] items-center justify-between rounded-xl border border-[#27303F] bg-[#1A2029] p-3.5 text-left"
          >
            <div>
              <div className="text-sm font-bold text-white">Destaque para estrelas ★</div>
              <p className="text-xs text-zinc-400">Chamadas diferenciadas para craques</p>
            </div>
            {settings.starPlayerCalls ? (
              <CheckSquare className="h-5 w-5 shrink-0 text-emerald-400" />
            ) : (
              <Square className="h-5 w-5 shrink-0 text-zinc-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => update('crowdSoundEffects', !settings.crowdSoundEffects)}
            className="flex min-h-[56px] items-center justify-between rounded-xl border border-[#27303F] bg-[#1A2029] p-3.5 text-left"
          >
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-emerald-400">
                <Drum className="h-4 w-4" />
                Torcida nos gols
              </div>
              <p className="text-xs text-zinc-400">Tambores e aplausos via Web Audio API</p>
            </div>
            {settings.crowdSoundEffects ? (
              <CheckSquare className="h-5 w-5 shrink-0 text-emerald-400" />
            ) : (
              <Square className="h-5 w-5 shrink-0 text-zinc-500" />
            )}
          </button>
        </div>
      </section>

      {/* Dicionário editável de pronúncia */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5 space-y-4">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <BookA className="h-4 w-4 text-emerald-400" />
            Dicionário de Pronúncia (Jogadores Estrangeiros e Siglas)
          </h3>
          <p className="text-xs text-zinc-400">
            Ajuste opcional de pronúncia antes de enviar o texto ao motor de voz.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
          <input
            type="text"
            value={newWritten}
            onChange={(e) => setNewWritten(e.target.value)}
            placeholder="Como aparece (ex: Ødegaard)"
            className="min-h-[42px] rounded-xl border border-[#27303F] bg-[#090B0E] px-3 text-xs text-white outline-none focus:border-emerald-400 sm:col-span-2"
          />
          <input
            type="text"
            value={newSpoken}
            onChange={(e) => setNewSpoken(e.target.value)}
            placeholder="Como narrar (ex: Ôdegard)"
            className="min-h-[42px] rounded-xl border border-[#27303F] bg-[#090B0E] px-3 text-xs text-white outline-none focus:border-emerald-400 sm:col-span-2"
          />
          <button
            type="button"
            onClick={addPronunciationEntry}
            disabled={!newWritten.trim() || !newSpoken.trim()}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-extrabold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
            Adicionar
          </button>
        </div>

        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
          {settings.pronunciationDictionary.map((entry) => (
            <div
              key={entry.id}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-[#27303F] bg-[#1A2029] px-3 py-2 text-xs"
            >
              <button
                type="button"
                onClick={() => togglePronunciationEntry(entry.id)}
                className="text-emerald-400"
                title={entry.enabled ? 'Desativar regra' : 'Ativar regra'}
              >
                {entry.enabled ? (
                  <CheckSquare className="h-4 w-4" />
                ) : (
                  <Square className="h-4 w-4 text-zinc-500" />
                )}
              </button>

              <span className="font-bold text-white min-w-[110px]">{entry.written}</span>
              <span className="text-zinc-500">→</span>
              <input
                type="text"
                value={entry.spoken}
                onChange={(e) => updatePronunciationSpoken(entry.id, e.target.value)}
                aria-label={`Pronúncia de ${entry.written}`}
                className="flex-1 min-w-[120px] rounded-lg border border-[#27303F] bg-[#090B0E] px-2.5 py-1.5 text-xs text-emerald-300 outline-none focus:border-emerald-400"
              />

              <button
                type="button"
                onClick={() => testDictionaryPronunciation(entry.written)}
                className="rounded-lg border border-[#27303F] bg-[#12161D] px-2.5 py-1.5 text-[11px] font-bold text-zinc-200 hover:border-emerald-400"
              >
                Ouvir
              </button>

              <button
                type="button"
                onClick={() => deletePronunciationEntry(entry.id)}
                aria-label={`Remover ${entry.written}`}
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Consentimento opcional para modelos offline locais (Kokoro / Piper) */}
      {pendingConsent && (
        <section className="rounded-2xl border border-amber-400 bg-amber-400/10 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-black text-amber-300">
            <HardDrive className="h-4 w-4 shrink-0" />
            {pendingConsent.kind === 'kokoro'
              ? 'Autorizar Download Opcional Offline — Kokoro-82M (pt-BR)'
              : `Autorizar Download Opcional Offline — Piper (${pendingConsent.voice.id})`}
          </div>
          <p className="text-xs text-zinc-200">
            {pendingConsent.kind === 'kokoro'
              ? `Modelo int8 ${KOKORO_MODEL_INFO.sizeLabel} (${KOKORO_MODEL_INFO.license}) + vozes (522 KB cada)${!speechStatus.runtimeCached ? ` + runtime ${PIPER_RUNTIME_INFO.sizeLabel}` : ''}.`
              : `Modelo ${pendingConsent.voice.totalSizeLabel} (${pendingConsent.voice.datasetLicense}).`}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={confirmDownload}
              className="flex min-h-[40px] items-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-extrabold text-zinc-950 hover:bg-emerald-400"
            >
              <Download className="h-4 w-4" />
              Confirmar Download Local
            </button>
            <button
              type="button"
              onClick={() => setPendingConsent(null)}
              className="min-h-[40px] rounded-xl border border-[#27303F] bg-[#1A2029] px-4 text-xs font-bold text-zinc-300"
            >
              Cancelar
            </button>
          </div>
        </section>
      )}

      {/* Alternativas offline opcionais preservadas */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">
              Modelos Neurais Locais Opcionais (Para Uso 100% Sem Internet)
            </h3>
            <p className="text-xs text-zinc-400">
              Opcionais: baixe apenas se quiser narração neural local mesmo sem rede.
            </p>
          </div>

          {!allKokoroReady ? (
            <button
              type="button"
              disabled={Boolean(speechStatus.downloadingTargetId)}
              onClick={() =>
                setPendingConsent({
                  kind: 'kokoro',
                  voices: ['pm_alex', 'pm_santa', 'pf_dora'],
                })
              }
              className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#27303F] bg-[#1A2029] px-3 text-xs font-bold text-zinc-200 hover:border-emerald-400"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              Baixar Kokoro-82M Offline
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void humanVoiceEngine.removeKokoroModels()}
              className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 text-xs font-bold text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remover Kokoro Local
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {PIPER_VOICES.map((pv) => {
            const isDownloaded =
              speechStatus.downloadedPiperVoices.includes(pv.id) && speechStatus.runtimeCached;
            return (
              <div
                key={pv.id}
                className="flex items-center justify-between rounded-xl border border-[#27303F] bg-[#1A2029] px-3.5 py-3 text-xs"
              >
                <div>
                  <div className="font-bold text-white">{pv.name}</div>
                  <div className="text-[11px] text-zinc-400">{pv.totalSizeLabel} · Offline</div>
                </div>
                {!isDownloaded ? (
                  <button
                    type="button"
                    disabled={Boolean(speechStatus.downloadingTargetId)}
                    onClick={() => setPendingConsent({ kind: 'piper', voice: pv })}
                    className="rounded-lg border border-[#27303F] bg-[#12161D] px-2.5 py-1.5 text-zinc-200 hover:border-amber-400"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void humanVoiceEngine.removePiperVoice(pv.id)}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Eventos habilitados */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5">
        <h3 className="mb-3 text-sm font-bold text-white">Eventos Narrados</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
          {(Object.keys(EVENT_LABELS) as MatchEventType[]).map((eventType) => {
            const enabled = settings.enabledEvents[eventType];
            return (
              <button
                key={eventType}
                type="button"
                onClick={() => toggleEvent(eventType)}
                className={`flex min-h-[44px] items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  enabled
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-white'
                    : 'border-[#27303F] bg-[#1A2029] text-zinc-500'
                }`}
              >
                <span>{EVENT_LABELS[eventType]}</span>
                {enabled ? (
                  <CheckSquare className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <Square className="h-4 w-4 shrink-0 text-zinc-600" />
                )}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
