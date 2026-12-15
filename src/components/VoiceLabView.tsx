import React, { useState } from 'react';
import {
  Play,
  Square,
  Cpu,
  Smartphone,
  Sparkles,
  Drum,
  Scale,
  RotateCcw,
  Cloud,
  Zap,
  Info,
  AlertTriangle,
  Activity,
} from 'lucide-react';
import {
  ActiveVoiceEngineId,
  EMOTION_LABELS,
  GEMINI_VOICES,
  NarrationEmotionProfile,
  NarratorSettings,
  SpeechStatus,
} from '../types/narragol';
import { humanVoiceEngine, VoicePlaybackMetrics } from '../services/humanVoiceEngine';
import { soundEffectsService } from '../services/soundEffectsService';

interface VoiceLabViewProps {
  settings: NarratorSettings;
  onSaveSettings: (settings: NarratorSettings) => void;
  onOpenDiagnostics: () => void;
  speechStatus: SpeechStatus;
}

interface ComparisonPhrase {
  id: string;
  title: string;
  subtitle: string;
  profile: NarrationEmotionProfile;
  text: string;
  withCrowdOnGoal?: boolean;
}

const TEST_PHRASES: ComparisonPhrase[] = [
  {
    id: 'demo_normal',
    title: '1. Narração Normal (Curta)',
    subtitle: 'Ritmo natural de transmissão no meio-campo',
    profile: 'normal',
    text: 'Trabalha a bola no meio... procura espaço... boa troca de passes!',
  },
  {
    id: 'demo_save',
    title: '2. Defesa Espetacular (Média)',
    subtitle: 'Expectativa, pausa e surpresa genuína',
    profile: 'goalkeeper_save',
    text: 'Preparou... bateu... DEFENDEU O GOLEIRO! INACREDITÁVEL! Uma defesa simplesmente espetacular!',
  },
  {
    id: 'demo_goal',
    title: '3. Gol Emocionante (Comemoração)',
    subtitle: 'Explosão de alegria + efeito de torcida opcional',
    profile: 'goal',
    text: 'Olha o chute! GOOOOOOOOOL! É REDE! Uma pintura! Que jogada espetacular!',
    withCrowdOnGoal: true,
  },
  {
    id: 'demo_decisive',
    title: '4. Gol Decisivo (Minutos Finais)',
    subtitle: 'Prolongamento dramático na reta final',
    profile: 'decisive_goal',
    text: 'É AGORA! Partiu pra cima... bateu... GOOOOOOL! É GOL DA VITÓRIA! Que momento incrível!',
    withCrowdOnGoal: true,
  },
  {
    id: 'names_br_foreign',
    title: '5. Nomes Brasileiros e Estrangeiros',
    subtitle: 'Pronúncia: Lucas Paquetá, Kylian Mbappé e De Bruyne',
    profile: 'dangerous_attack',
    text: 'Lançamento perfeito de Lucas Paquetá para Kylian Mbappé na ponta direita!',
  },
  {
    id: 'long_consistency',
    title: '6. Frase Longa e Consistência Vocal',
    subtitle: 'Manutenção de timbre e respiração em jogada longa',
    profile: 'shot_finish',
    text: 'Kevin De Bruyne domina no círculo central, abre na esquerda com Vinicius Júnior, que corta por dentro e solta a bomba buscando o ângulo!',
  },
];

const COMPARISON_CRITERIA = [
  'Naturalidade',
  'Clareza',
  'Emoção',
  'Pronúncia',
  'Latência',
  'Consistência da voz',
  'Qualidade da comemoração de gol',
];

type EngineTestKey =
  | 'gemini-flash-tts'
  | 'gemini-flash-lite-tts'
  | 'kokoro-local'
  | 'piper-local'
  | 'android-offline-tts';

export const VoiceLabView: React.FC<VoiceLabViewProps> = ({
  settings,
  onSaveSettings,
  onOpenDiagnostics,
  speechStatus,
}) => {
  const [selectedPhraseId, setSelectedPhraseId] = useState<string>('demo_normal');
  const [customText, setCustomText] = useState<string>('');
  const [customProfile, setCustomProfile] = useState<NarrationEmotionProfile>('normal');
  const [results, setResults] = useState<Record<string, VoicePlaybackMetrics>>({});
  const [ratings, setRatings] = useState<Record<string, number>>({});

  const activePreset =
    TEST_PHRASES.find((p) => p.id === selectedPhraseId) || TEST_PHRASES[0];
  const isCustomMode = selectedPhraseId === 'custom';
  const phraseToPlay = isCustomMode ? customText.trim() : activePreset.text;
  const profileToPlay = isCustomMode ? customProfile : activePreset.profile;

  const triggerCrowdIfGoal = () => {
    if (
      (profileToPlay === 'goal' || profileToPlay === 'decisive_goal') &&
      settings.crowdSoundEffects
    ) {
      soundEffectsService.playGoalCelebration(settings.volume);
    }
  };

  const runEngineTest = (engineKey: EngineTestKey) => {
    if (!phraseToPlay) return;

    humanVoiceEngine.setMuted(false);
    humanVoiceEngine.unlockAudio();
    soundEffectsService.unlock();
    triggerCrowdIfGoal();

    humanVoiceEngine.enqueue({
      text: phraseToPlay,
      emotionProfile: profileToPlay,
      priority: 3,
      bypassCooldown: true,
      forceEngine: engineKey,
      settings,
      onComplete: (metrics) => {
        setResults((prev) => ({
          ...prev,
          [engineKey]: metrics,
        }));
      },
    });
  };

  const stopTest = () => {
    humanVoiceEngine.stopAll();
    soundEffectsService.stopAll();
  };

  const setCriterionScore = (engineKey: EngineTestKey, criterion: string, score: number) => {
    setRatings((prev) => ({
      ...prev,
      [`${engineKey}:${criterion}`]: score,
    }));
  };

  const formatEngineName = (id: ActiveVoiceEngineId) => {
    if (id === 'gemini-flash-tts') return 'Gemini 3.8 Flash TTS';
    if (id === 'gemini-flash-lite-tts') return 'Gemini 3.8 Flash-Lite TTS';
    if (id === 'kokoro-local') return 'Kokoro-82M Offline';
    if (id === 'piper-local') return 'Piper Offline';
    if (id === 'android-offline-tts') return 'Offline Padrão (Android/Navegador)';
    return 'Ocioso';
  };

  const kokoroReady =
    speechStatus.diagnostics.kokoroIntegrityOk &&
    speechStatus.downloadedKokoroVoices.includes(settings.kokoroVoiceId);

  const piperReady =
    speechStatus.diagnostics.piperIntegrityOk &&
    speechStatus.downloadedPiperVoices.includes(settings.piperVoiceId);

  const cards: Array<{
    key: EngineTestKey;
    title: string;
    subtitle: string;
    description: string;
    badge: string;
    badgeColor: string;
    available: boolean;
    unavailableHint?: string;
  }> = [
    {
      key: 'gemini-flash-tts',
      title: '1. Gemini 3.8 Flash TTS',
      subtitle: `Prioridade 1 · Timbre ${settings.geminiVoiceName} · Streaming PCM`,
      description:
        'Modelo flagship com direção interpretativa no campo speechMetadata e respirações naturais.',
      badge: speechStatus.geminiConfigured
        ? speechStatus.geminiFlashQuotaExceeded
          ? 'Cota Gratuita em Pausa'
          : 'Disponível (Nuvem Segura)'
        : 'Aguardando Chave no Servidor',
      badgeColor:
        speechStatus.geminiConfigured && !speechStatus.geminiFlashQuotaExceeded
          ? 'text-emerald-400'
          : 'text-amber-300',
      available: true,
    },
    {
      key: 'gemini-flash-lite-tts',
      title: '2. Gemini 3.8 Flash-Lite TTS',
      subtitle: `Prioridade 2 · Timbre ${settings.geminiVoiceName} · Econômico`,
      description:
        'Alternativa neural mais leve e rápida da família 3.8 para preservar a cota gratuita.',
      badge: speechStatus.geminiConfigured
        ? speechStatus.geminiFlashLiteQuotaExceeded
          ? 'Cota Gratuita em Pausa'
          : 'Disponível (Econômico)'
        : 'Aguardando Chave no Servidor',
      badgeColor:
        speechStatus.geminiConfigured && !speechStatus.geminiFlashLiteQuotaExceeded
          ? 'text-emerald-400'
          : 'text-amber-300',
      available: true,
    },
    {
      key: 'kokoro-local',
      title: '3. Kokoro-82M Offline (ONNX Local)',
      subtitle: `100% sem internet · Voz ${settings.kokoroVoiceId} · 24 kHz`,
      description:
        'Executa localmente no dispositivo com pesos int8 quando baixado e verificado.',
      badge: kokoroReady ? 'Íntegro e Baixado' : 'Não Baixado / Pendente',
      badgeColor: kokoroReady ? 'text-emerald-400' : 'text-amber-300',
      available: kokoroReady,
      unavailableHint: 'Baixe e valide na aba Diagnóstico ou Narrador para testar sem internet.',
    },
    {
      key: 'piper-local',
      title: '4. Piper TTS Offline (VITS Local)',
      subtitle: `Alternativa leve offline · Voz ${settings.piperVoiceId} · 22,05 kHz`,
      description:
        'Síntese VITS pt-BR compacta (63,2 MB), executada localmente no navegador ou sherpa-onnx Android.',
      badge: piperReady ? 'Íntegro e Baixado' : 'Não Baixado / Pendente',
      badgeColor: piperReady ? 'text-emerald-400' : 'text-zinc-400',
      available: piperReady,
      unavailableHint: 'Baixe na aba Diagnóstico ou Narrador se desejar testar esta alternativa.',
    },
    {
      key: 'android-offline-tts',
      title: '5. Voz Padrão Android / Navegador',
      subtitle: 'Referência Nativa (TextToSpeech / SpeechSynthesis)',
      description:
        'Síntese padrão do sistema usada somente quando escolhida manualmente pelo usuário.',
      badge: speechStatus.ptBrVoicesCount > 0 ? `${speechStatus.ptBrVoicesCount} voz(es) PT-BR` : 'Sistema',
      badgeColor: 'text-zinc-300',
      available: true,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-extrabold text-white">
            Testes Comparativos de Voz (HumanVoiceEngine)
          </h2>
          <p className="text-xs text-zinc-400">
            Reproduza exatamente a mesma frase em cada motor e compare naturalidade, emoção, pronúncia e latência.
          </p>
        </div>

        <button
          type="button"
          onClick={stopTest}
          className="flex min-h-[42px] items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 text-xs font-bold text-rose-300 hover:bg-rose-500/25 whitespace-nowrap"
        >
          <Square className="h-3.5 w-3.5 fill-current" />
          Parar Reprodução
        </button>
      </div>

      {/* Status + Seletor rápido de timbre Gemini */}
      <div className="rounded-xl border border-[#27303F] bg-[#12161D] p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-emerald-400 shrink-0" />
            <span className="text-zinc-200">
              Motor em reprodução:{' '}
              <strong className="text-emerald-400">{formatEngineName(speechStatus.activeEngine)}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-zinc-400">Timbre Gemini:</span>
            <select
              value={settings.geminiVoiceName}
              onChange={(e) =>
                onSaveSettings({
                  ...settings,
                  geminiVoiceName: e.target.value as NarratorSettings['geminiVoiceName'],
                })
              }
              className="min-h-[34px] rounded-lg border border-[#27303F] bg-[#090B0E] px-2.5 text-xs font-bold text-white"
            >
              {GEMINI_VOICES.map((gv) => (
                <option key={gv.id} value={gv.id}>
                  {gv.id} ({gv.timbre})
                </option>
              ))}
            </select>
          </div>
        </div>

        {speechStatus.lastError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-200">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" />
              <span>{speechStatus.lastError}</span>
            </span>
            <button
              type="button"
              onClick={onOpenDiagnostics}
              className="inline-flex items-center gap-1 font-extrabold text-rose-300 underline underline-offset-2 hover:text-white whitespace-nowrap"
            >
              <Activity className="h-3.5 w-3.5" />
              Abrir Diagnóstico →
            </button>
          </div>
        ) : (
          speechStatus.lastNotice && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-amber-200">
              <Info className="h-4 w-4 shrink-0 text-amber-300" />
              <span>{speechStatus.lastNotice}</span>
            </div>
          )
        )}
      </div>

      {/* 1. Seleção da Frase de Teste */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5 space-y-4">
        <h3 className="text-sm font-bold text-white">
          1. Escolha a Situação ou Frase de Teste (Curtas, Médias, Longas e Nomes)
        </h3>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {TEST_PHRASES.map((item) => {
            const active = selectedPhraseId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedPhraseId(item.id)}
                className={`rounded-xl border p-3.5 text-left transition ${
                  active
                    ? 'border-emerald-400 bg-emerald-500/10'
                    : 'border-[#27303F] bg-[#1A2029] hover:border-zinc-500'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-white">{item.title}</span>
                  {item.withCrowdOnGoal && <Drum className="h-3.5 w-3.5 text-amber-400 shrink-0" />}
                </div>
                <p className="mt-1 text-[11px] font-semibold text-emerald-400">{item.subtitle}</p>
                <p className="mt-1.5 text-xs text-zinc-200 leading-relaxed">“{item.text}”</p>
              </button>
            );
          })}
        </div>

        {/* Frase personalizada */}
        <div className="border-t border-[#27303F] pt-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSelectedPhraseId('custom')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                isCustomMode
                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                  : 'border-[#27303F] bg-[#1A2029] text-zinc-300 hover:text-white'
              }`}
            >
              Digitar frase livre com nomes próprios
            </button>

            {isCustomMode && (
              <select
                value={customProfile}
                onChange={(e) => setCustomProfile(e.target.value as NarrationEmotionProfile)}
                className="min-h-[38px] rounded-lg border border-[#27303F] bg-[#090B0E] px-3 text-xs text-white"
              >
                {(Object.keys(EMOTION_LABELS) as NarrationEmotionProfile[]).map((prof) => (
                  <option key={prof} value={prof}>
                    Emoção Contextual: {EMOTION_LABELS[prof]}
                  </option>
                ))}
              </select>
            )}
          </div>

          {isCustomMode && (
            <textarea
              rows={2}
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              placeholder="Ex.: Belo lançamento de Rodrygo para Haaland bater de primeira..."
              className="w-full rounded-xl border border-[#27303F] bg-[#090B0E] p-3 text-xs text-white outline-none focus:border-emerald-400"
            />
          )}
        </div>
      </section>

      {/* 2. Comparação Lado a Lado entre os Motores */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-bold text-white">
            2. Reproduzir Mesma Frase em Cada Motor e Avaliar Qualidade Real
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {cards.map((card) => {
            const metric = results[card.key];
            const isCloud = card.key.startsWith('gemini');

            return (
              <div
                key={card.key}
                className="flex flex-col justify-between rounded-2xl border border-[#27303F] bg-[#12161D] p-4 space-y-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      {isCloud ? (
                        <Sparkles className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
                      ) : (
                        <Smartphone className="h-4 w-4 text-zinc-400 mt-0.5 shrink-0" />
                      )}
                      <div>
                        <h4 className="text-sm font-extrabold text-white">{card.title}</h4>
                        <p className="text-xs font-semibold text-emerald-400">{card.subtitle}</p>
                      </div>
                    </div>
                    <span className={`text-[11px] font-bold ${card.badgeColor}`}>{card.badge}</span>
                  </div>

                  <p className="text-xs text-zinc-400 leading-relaxed">{card.description}</p>

                  {card.available ? (
                    <button
                      type="button"
                      disabled={!phraseToPlay || speechStatus.isGeneratingAudio}
                      onClick={() => runEngineTest(card.key)}
                      className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-extrabold transition disabled:opacity-40 ${
                        isCloud
                          ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                          : 'border border-[#27303F] bg-[#1A2029] text-white hover:border-emerald-400'
                      }`}
                    >
                      {metric ? (
                        <RotateCcw className="h-4 w-4" />
                      ) : (
                        <Play className="h-4 w-4 fill-current" />
                      )}
                      {metric ? 'Ouvir Novamente' : 'Reproduzir Neste Motor'}
                    </button>
                  ) : (
                    <div className="rounded-xl border border-[#27303F] bg-[#1A2029] px-3 py-2.5 text-xs text-zinc-400">
                      {card.unavailableHint}
                    </div>
                  )}

                  {metric && (
                    <div className="rounded-lg border border-[#27303F] bg-[#090B0E] px-3 py-2 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-400">Motor executado:</span>
                        <span className="font-bold text-emerald-400">
                          {formatEngineName(metric.engineUsed)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-400">Latência / Modo:</span>
                        <span className="font-mono-tabular font-bold text-white inline-flex items-center gap-1">
                          {metric.streamed && <Zap className="h-3 w-3 text-amber-400" />}
                          {metric.engineUsed.startsWith('gemini') && (
                            <Cloud className="h-3 w-3 text-emerald-400" />
                          )}
                          {metric.latencyMs} ms{' '}
                          {metric.fromCache
                            ? '(cache)'
                            : metric.streamed
                              ? '(streaming PCM)'
                              : ''}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-400">Duração do áudio:</span>
                        <span className="font-mono-tabular text-white">
                          {(metric.audioDurationMs / 1000).toFixed(2)}s
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Rubrica de avaliação auditiva real */}
                <div className="border-t border-[#27303F] pt-3 space-y-1.5">
                  <span className="block text-xs font-bold text-zinc-300">
                    Avaliação Auditiva Real (1 a 5)
                  </span>
                  {COMPARISON_CRITERIA.map((criterion) => {
                    const currentScore = ratings[`${card.key}:${criterion}`] || 0;
                    return (
                      <div
                        key={criterion}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-zinc-400 truncate">{criterion}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setCriterionScore(card.key, criterion, n)}
                              className={`h-6 w-6 rounded font-mono-tabular text-[11px] font-bold transition ${
                                currentScore >= n
                                  ? 'bg-amber-400 text-zinc-950'
                                  : 'bg-[#1A2029] text-zinc-500 hover:text-white'
                              }`}
                            >
                              {n}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
