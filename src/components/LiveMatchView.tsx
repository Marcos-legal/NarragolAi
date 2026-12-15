import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Volume2,
  VolumeX,
  Plus,
  Minus,
  Shield,
  Radio,
  Zap,
  CheckCircle2,
  Cpu,
} from 'lucide-react';
import {
  EMOTION_LABELS,
  EVENT_LABELS,
  MatchEvent,
  MatchEventType,
  MatchHistoryItem,
  NARRATOR_STYLES,
  NarratorSettings,
  SpeechStatus,
  Team,
} from '../types/narragol';
import { buildMatchEvent } from '../services/matchSimulator';
import { humanVoiceEngine, NarrationPriority } from '../services/humanVoiceEngine';
import { soundEffectsService } from '../services/soundEffectsService';
import { naturalCommentaryComposer } from '../services/naturalCommentaryComposer';

interface LiveMatchViewProps {
  teams: { home: Team; away: Team };
  settings: NarratorSettings;
  speechStatus: SpeechStatus;
  onUpdateVolume: (volume: number) => void;
  onSaveMatchToHistory: (item: MatchHistoryItem) => void;
  onOpenHistory: () => void;
  onOpenDiagnostics: () => void;
}

type MatchPhase = 'idle' | 'first_half' | 'halftime' | 'second_half' | 'paused' | 'ended';

function priorityForEventType(type: MatchEventType): NarrationPriority {
  if (type === 'goal' || type === 'red_card' || type === 'match_end') return 3;
  if (type === 'save' || type === 'shot' || type === 'yellow_card' || type === 'halftime' || type === 'match_start') {
    return 2;
  }
  if (type === 'corner' || type === 'foul' || type === 'substitution') return 1;
  return 0;
}

function engineShortLabel(status: SpeechStatus, settings: NarratorSettings): string {
  switch (status.activeEngine) {
    case 'gemini-flash-tts':
      return `Gemini 3.8 Flash TTS (${status.activeGeminiVoiceName || settings.geminiVoiceName})`;
    case 'gemini-flash-lite-tts':
      return `Gemini 3.8 Flash-Lite TTS (${status.activeGeminiVoiceName || settings.geminiVoiceName})`;
    case 'kokoro-local':
      return `Kokoro-82M (${status.activeKokoroVoiceId || settings.kokoroVoiceId})`;
    case 'piper-local':
      return `Piper Offline (${status.activePiperVoiceId || settings.piperVoiceId})`;
    case 'android-offline-tts':
      return 'Voz do Sistema (Offline)';
    case 'idle': {
      if (status.lastError || status.diagnostics.initState === 'error') {
        return 'Motor com falha (ver Diagnóstico)';
      }
      if (settings.voiceEngineMode === 'kokoro_local') {
        return status.diagnostics.kokoroIntegrityOk &&
          status.downloadedKokoroVoices.includes(settings.kokoroVoiceId)
          ? `Kokoro-82M Íntegro (${settings.kokoroVoiceId})`
          : `Kokoro-82M (${settings.kokoroVoiceId}) não baixado`;
      }
      if (settings.voiceEngineMode === 'piper_local') {
        return status.diagnostics.piperIntegrityOk &&
          status.downloadedPiperVoices.includes(settings.piperVoiceId)
          ? `Piper Íntegro (${settings.piperVoiceId})`
          : `Piper (${settings.piperVoiceId}) não baixado`;
      }
      if (settings.voiceEngineMode === 'offline_tts') {
        return 'Voz Padrão do Sistema';
      }
      if (
        settings.allowExternalTts &&
        status.geminiConfigured &&
        !status.geminiQuotaExceeded
      ) {
        return settings.voiceEngineMode === 'gemini_flash_lite'
          ? `Gemini 3.8 Flash-Lite (${settings.geminiVoiceName})`
          : `Gemini 3.8 Flash TTS (${settings.geminiVoiceName})`;
      }
      if (
        status.diagnostics.kokoroIntegrityOk &&
        status.downloadedKokoroVoices.includes(settings.kokoroVoiceId)
      ) {
        return `Kokoro-82M Íntegro (${settings.kokoroVoiceId})`;
      }
      if (
        status.diagnostics.piperIntegrityOk &&
        status.downloadedPiperVoices.includes(settings.piperVoiceId)
      ) {
        return `Piper Íntegro (${settings.piperVoiceId})`;
      }
      return settings.allowRoboticFallback
        ? 'Sistema Offline (Fallback)'
        : 'Nenhum motor neural ativo';
    }
  }
}

export const LiveMatchView: React.FC<LiveMatchViewProps> = ({
  teams,
  settings,
  speechStatus,
  onUpdateVolume,
  onSaveMatchToHistory,
  onOpenHistory,
  onOpenDiagnostics,
}) => {
  const [phase, setPhase] = useState<MatchPhase>('idle');
  const [previousRunningPhase, setPreviousRunningPhase] = useState<'first_half' | 'second_half'>(
    'first_half'
  );
  const [matchMinute, setMatchMinute] = useState(0);
  const [elapsedRealSeconds, setElapsedRealSeconds] = useState(0);
  const [homeScore, setHomeScore] = useState(0);
  const [awayScore, setAwayScore] = useState(0);
  const [events, setEvents] = useState<MatchEvent[]>([]);
  const [savedNotice, setSavedNotice] = useState(false);

  const scoreRef = useRef({ home: 0, away: 0 });
  const minuteRef = useRef(0);
  const elapsedSecondsRef = useRef(0);
  const phaseRef = useRef<MatchPhase>('idle');
  const eventsRef = useRef<MatchEvent[]>([]);

  scoreRef.current = { home: homeScore, away: awayScore };
  phaseRef.current = phase;

  const latestEvent = events[0] || null;
  const activeStyle = NARRATOR_STYLES.find((s) => s.id === settings.style);

  const formatRealDuration = (totalSecs: number): string => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const emitEvent = useCallback(
    (
      forcedType?: MatchEventType,
      forcedTeamId?: 'home' | 'away',
      customMinute?: number,
      customHalf?: 1 | 2,
      bypassCooldown = false
    ) => {
      const min = customMinute ?? minuteRef.current;
      const half: 1 | 2 =
        customHalf ?? (phaseRef.current === 'second_half' || min > 45 ? 2 : 1);

      const { event, scoredTeamId } = buildMatchEvent({
        minute: min,
        half,
        homeTeam: teams.home,
        awayTeam: teams.away,
        homeScore: scoreRef.current.home,
        awayScore: scoreRef.current.away,
        settings,
        forcedType,
        forcedTeamId,
      });

      if (scoredTeamId === 'home') {
        const nextHome = scoreRef.current.home + 1;
        scoreRef.current = { ...scoreRef.current, home: nextHome };
        setHomeScore(nextHome);
      } else if (scoredTeamId === 'away') {
        const nextAway = scoreRef.current.away + 1;
        scoreRef.current = { ...scoreRef.current, away: nextAway };
        setAwayScore(nextAway);
      }

      const updatedEvents = [event, ...eventsRef.current];
      eventsRef.current = updatedEvents;
      setEvents(updatedEvents);

      if (event.type === 'goal' && settings.crowdSoundEffects && !speechStatus.isMuted) {
        soundEffectsService.playGoalCelebration(settings.volume);
      }

      if (settings.enabledEvents[event.type]) {
        humanVoiceEngine.enqueue({
          text: event.narrationText,
          emotionProfile: event.emotionProfile || 'normal',
          priority: priorityForEventType(event.type),
          bypassCooldown: bypassCooldown || Boolean(forcedType),
          settings,
        });
      }
    },
    [teams, settings, speechStatus.isMuted]
  );

  const finishMatch = useCallback(
    (finalMin?: number) => {
      if (phaseRef.current === 'ended' || phaseRef.current === 'idle') return;
      const min = finalMin ?? minuteRef.current;
      phaseRef.current = 'ended';
      setPhase('ended');

      const { event } = buildMatchEvent({
        minute: min,
        half: min > 45 ? 2 : 1,
        homeTeam: teams.home,
        awayTeam: teams.away,
        homeScore: scoreRef.current.home,
        awayScore: scoreRef.current.away,
        settings,
        forcedType: 'match_end',
      });

      const finalEvents = [event, ...eventsRef.current];
      eventsRef.current = finalEvents;
      setEvents(finalEvents);

      if (settings.enabledEvents.match_end) {
        humanVoiceEngine.enqueue({
          text: event.narrationText,
          emotionProfile: 'match_end',
          priority: 3,
          bypassCooldown: true,
          settings,
        });
      }

      const historyItem: MatchHistoryItem = {
        id: `match-${Date.now()}`,
        dateISO: new Date().toISOString(),
        homeTeamName: teams.home.name,
        awayTeamName: teams.away.name,
        homeScore: scoreRef.current.home,
        awayScore: scoreRef.current.away,
        durationFormatted: formatRealDuration(elapsedSecondsRef.current),
        totalMinutesSimulated: min,
        narratorStyle: settings.style,
        events: finalEvents,
        source: 'simulated_demo',
      };

      onSaveMatchToHistory(historyItem);
      setSavedNotice(true);
    },
    [teams, settings, onSaveMatchToHistory]
  );

  // Cronômetro em tempo acelerado para demonstração (1.1s real = 1 minuto simulado)
  useEffect(() => {
    if (phase !== 'first_half' && phase !== 'second_half') return;

    const timer = window.setInterval(() => {
      const nextSeconds = elapsedSecondsRef.current + 1;
      elapsedSecondsRef.current = nextSeconds;
      setElapsedRealSeconds(nextSeconds);

      const nextMin = minuteRef.current + 1;
      minuteRef.current = nextMin;
      setMatchMinute(nextMin);

      if (phaseRef.current === 'first_half' && nextMin >= 45) {
        phaseRef.current = 'halftime';
        setPhase('halftime');
        setPreviousRunningPhase('second_half');
        emitEvent('halftime', undefined, 45, 1, true);
        return;
      }

      if (phaseRef.current === 'second_half' && nextMin >= 90) {
        finishMatch(90);
        return;
      }

      // Ritmo ajustado à frequência configurada pelo usuário
      const intervalStep =
        settings.commentaryFrequency === 'baixa'
          ? 5
          : settings.commentaryFrequency === 'alta'
            ? 2
            : 3;

      if (nextMin === 42 && phaseRef.current === 'first_half' && settings.enabledEvents.halftime) {
        const { event: previewHalf } = buildMatchEvent({
          minute: 45,
          half: 1,
          homeTeam: teams.home,
          awayTeam: teams.away,
          homeScore: scoreRef.current.home,
          awayScore: scoreRef.current.away,
          settings,
          forcedType: 'halftime',
        });
        void humanVoiceEngine.prewarmPhrase(previewHalf.narrationText, 'halftime', settings);
      }

      if (nextMin > 1 && nextMin % intervalStep === 0) {
        emitEvent(undefined, undefined, nextMin, phaseRef.current === 'second_half' ? 2 : 1);
      }
    }, 1100);

    return () => window.clearInterval(timer);
  }, [phase, emitEvent, finishMatch, settings, teams.home, teams.away]);

  useEffect(() => {
    return () => {
      soundEffectsService.stopAll();
      humanVoiceEngine.stopAll();
    };
  }, []);

  const handleStart = () => {
    humanVoiceEngine.unlockAudio();
    soundEffectsService.unlock();
    naturalCommentaryComposer.resetContext();
    setSavedNotice(false);
    eventsRef.current = [];
    setEvents([]);
    scoreRef.current = { home: 0, away: 0 };
    setHomeScore(0);
    setAwayScore(0);
    minuteRef.current = 0;
    setMatchMinute(0);
    elapsedSecondsRef.current = 0;
    setElapsedRealSeconds(0);
    setPreviousRunningPhase('first_half');
    phaseRef.current = 'first_half';
    setPhase('first_half');
    emitEvent('match_start', undefined, 0, 1, true);
  };

  const handlePause = () => {
    if (phase === 'first_half' || phase === 'second_half') {
      setPreviousRunningPhase(phase);
      phaseRef.current = 'paused';
      setPhase('paused');
      humanVoiceEngine.stopAll();
      soundEffectsService.stopAll();
    }
  };

  const handleResume = () => {
    humanVoiceEngine.unlockAudio();
    soundEffectsService.unlock();
    if (phase === 'halftime') {
      phaseRef.current = 'second_half';
      setPhase('second_half');
      setPreviousRunningPhase('second_half');
      emitEvent('possession', 'home', 46, 2, true);
      return;
    }
    if (phase === 'paused') {
      phaseRef.current = previousRunningPhase;
      setPhase(previousRunningPhase);
    }
  };

  const adjustHomeScore = (delta: number) => {
    const next = Math.max(0, scoreRef.current.home + delta);
    scoreRef.current = { ...scoreRef.current, home: next };
    setHomeScore(next);
  };

  const adjustAwayScore = (delta: number) => {
    const next = Math.max(0, scoreRef.current.away + delta);
    scoreRef.current = { ...scoreRef.current, away: next };
    setAwayScore(next);
  };

  const handleRepeatLast = () => {
    if (!latestEvent) return;
    humanVoiceEngine.setMuted(false);
    humanVoiceEngine.unlockAudio();
    soundEffectsService.unlock();
    if (latestEvent.type === 'goal' && settings.crowdSoundEffects) {
      soundEffectsService.playGoalCelebration(settings.volume);
    }
    humanVoiceEngine.enqueue({
      text: latestEvent.narrationText,
      emotionProfile: latestEvent.emotionProfile || 'normal',
      priority: 3,
      bypassCooldown: true,
      settings,
    });
  };

  const toggleMute = () => {
    const nextMuted = !speechStatus.isMuted;
    humanVoiceEngine.setMuted(nextMuted);
    if (nextMuted) {
      soundEffectsService.stopAll();
    } else {
      humanVoiceEngine.unlockAudio();
      soundEffectsService.unlock();
    }
  };

  const renderPhaseBadge = () => {
    switch (phase) {
      case 'idle':
        return 'PRÉ-JOGO';
      case 'first_half':
        return '1º TEMPO';
      case 'halftime':
        return 'INTERVALO';
      case 'second_half':
        return '2º TEMPO';
      case 'paused':
        return 'PAUSADO';
      case 'ended':
        return 'ENCERRADO';
    }
  };

  const isRunning = phase === 'first_half' || phase === 'second_half';

  return (
    <div className="space-y-4">
      {/* Faixa de status da transmissão e motor ativo */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#27303F] bg-[#12161D] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {isRunning && (
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
          )}
          <span className="font-bold text-white">
            Narrador: <span className="text-emerald-400">{activeStyle?.label}</span>
          </span>
          <span aria-hidden="true" className="text-zinc-600">·</span>
          <span className="inline-flex items-center gap-1 text-zinc-300 font-semibold">
            <Cpu className="h-3.5 w-3.5 text-emerald-400" />
            {engineShortLabel(speechStatus, settings)}
          </span>
          {speechStatus.isGeneratingAudio && (
            <span className="text-amber-300 font-semibold">· Gerando fala...</span>
          )}
        </div>

        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
          <Radio className="h-3.5 w-3.5" />
          Demonstração com eventos simulados
        </span>
      </div>

      {/* Placar estilo TV */}
      <section className="rounded-2xl border border-[#27303F] bg-gradient-to-b from-[#161C26] to-[#10141B] p-4 sm:p-6">
        <div className="mb-4 flex items-center justify-between text-xs font-bold">
          <span className="text-emerald-400 tracking-wide">{renderPhaseBadge()}</span>
          <span className="font-mono-tabular text-xl font-black text-white">
            {String(matchMinute).padStart(2, '0')}&apos;
          </span>
          <span className="font-mono-tabular text-zinc-400">
            Tempo real: {formatRealDuration(elapsedRealSeconds)}
          </span>
        </div>

        <div className="grid grid-cols-11 items-center gap-2">
          {/* Mandante */}
          <div className="col-span-4 flex flex-col items-center text-center sm:flex-row sm:justify-end sm:gap-3 sm:text-right">
            <div className="order-2 sm:order-1 min-w-0">
              <div className="truncate text-sm font-black text-white sm:text-base">
                {teams.home.name}
              </div>
              <div className="mt-1.5 flex items-center justify-center gap-1.5 sm:justify-end">
                <button
                  type="button"
                  onClick={() => adjustHomeScore(-1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1A2029] text-zinc-300 hover:bg-zinc-700"
                  title="Diminuir placar mandante"
                  aria-label="Diminuir placar mandante"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => adjustHomeScore(1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1A2029] text-emerald-400 hover:bg-zinc-700"
                  title="Aumentar placar mandante"
                  aria-label="Aumentar placar mandante"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div
              className="order-1 mb-1 flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-[#090B0E] sm:order-2 sm:mb-0"
              style={{ borderColor: teams.home.primaryColor }}
            >
              {teams.home.crestDataUrl ? (
                <img
                  src={teams.home.crestDataUrl}
                  alt={teams.home.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain p-1"
                />
              ) : (
                <Shield className="h-5 w-5" style={{ color: teams.home.primaryColor }} />
              )}
            </div>
          </div>

          {/* Placar central */}
          <div className="col-span-3 flex items-center justify-center gap-2">
            <span className="flex h-12 w-11 items-center justify-center rounded-xl bg-[#090B0E] font-mono-tabular text-2xl font-black text-white ring-1 ring-[#27303F] sm:h-14 sm:w-14 sm:text-3xl">
              {homeScore}
            </span>
            <span className="text-base font-black text-zinc-500">x</span>
            <span className="flex h-12 w-11 items-center justify-center rounded-xl bg-[#090B0E] font-mono-tabular text-2xl font-black text-white ring-1 ring-[#27303F] sm:h-14 sm:w-14 sm:text-3xl">
              {awayScore}
            </span>
          </div>

          {/* Visitante */}
          <div className="col-span-4 flex flex-col items-center text-center sm:flex-row sm:justify-start sm:gap-3 sm:text-left">
            <div
              className="mb-1 flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-[#090B0E] sm:mb-0"
              style={{ borderColor: teams.away.primaryColor }}
            >
              {teams.away.crestDataUrl ? (
                <img
                  src={teams.away.crestDataUrl}
                  alt={teams.away.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain p-1"
                />
              ) : (
                <Shield className="h-5 w-5" style={{ color: teams.away.primaryColor }} />
              )}
            </div>

            <div className="min-w-0">
              <div className="truncate text-sm font-black text-white sm:text-base">
                {teams.away.name}
              </div>
              <div className="mt-1.5 flex items-center justify-center gap-1.5 sm:justify-start">
                <button
                  type="button"
                  onClick={() => adjustAwayScore(-1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1A2029] text-zinc-300 hover:bg-zinc-700"
                  title="Diminuir placar visitante"
                  aria-label="Diminuir placar visitante"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => adjustAwayScore(1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1A2029] text-emerald-400 hover:bg-zinc-700"
                  title="Aumentar placar visitante"
                  aria-label="Aumentar placar visitante"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Controles da partida e áudio */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {(phase === 'idle' || phase === 'ended') && (
            <button
              type="button"
              onClick={handleStart}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-extrabold uppercase text-zinc-950 hover:bg-emerald-400 whitespace-nowrap"
            >
              <Play className="h-4 w-4 fill-current" />
              {phase === 'ended' ? 'Nova Partida' : 'Iniciar'}
            </button>
          )}

          {isRunning && (
            <button
              type="button"
              onClick={handlePause}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 text-xs font-extrabold uppercase text-zinc-950 hover:bg-amber-300 whitespace-nowrap"
            >
              <Pause className="h-4 w-4 fill-current" />
              Pausar
            </button>
          )}

          {(phase === 'paused' || phase === 'halftime') && (
            <button
              type="button"
              onClick={handleResume}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-extrabold uppercase text-zinc-950 hover:bg-emerald-400 whitespace-nowrap"
            >
              <Play className="h-4 w-4 fill-current" />
              {phase === 'halftime' ? 'Iniciar 2º Tempo' : 'Continuar'}
            </button>
          )}

          {phase !== 'idle' && phase !== 'ended' && (
            <button
              type="button"
              onClick={() => finishMatch()}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 text-xs font-bold uppercase text-rose-300 hover:bg-rose-500/25 whitespace-nowrap"
            >
              <Square className="h-4 w-4 fill-current" />
              Encerrar
            </button>
          )}

          <button
            type="button"
            onClick={handleRepeatLast}
            disabled={!latestEvent}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#27303F] bg-[#1A2029] px-3.5 text-xs font-bold text-zinc-200 hover:border-emerald-400 disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCcw className="h-4 w-4" />
            Repetir
          </button>

          <button
            type="button"
            onClick={toggleMute}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold whitespace-nowrap ${
              speechStatus.isMuted
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                : 'border-[#27303F] bg-[#1A2029] text-zinc-200 hover:border-emerald-400'
            }`}
          >
            {speechStatus.isMuted ? (
              <>
                <VolumeX className="h-4 w-4" />
                Silenciado
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4 text-emerald-400" />
                Som Ativo
              </>
            )}
          </button>
        </div>

        {/* Controle rápido de volume e gatilhos de teste manual */}
        <div className="flex flex-col gap-3 border-t border-[#27303F] pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-zinc-400">Volume:</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={settings.volume}
              onChange={(e) => onUpdateVolume(Number(e.target.value))}
              className="w-32 accent-emerald-500"
              aria-label="Volume do narrador"
            />
            <span className="font-mono-tabular text-xs font-bold text-emerald-400">
              {Math.round(settings.volume * 100)}%
            </span>
          </div>

          {isRunning && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-zinc-400 flex items-center gap-1">
                <Zap className="h-3.5 w-3.5 text-amber-400" />
                Simular lance agora:
              </span>
              <button
                type="button"
                onClick={() => emitEvent('possession', undefined, undefined, undefined, true)}
                className="min-h-[36px] rounded-lg bg-[#1A2029] px-3 py-1 text-xs font-bold text-zinc-200 ring-1 ring-[#27303F] hover:ring-emerald-400 whitespace-nowrap"
              >
                Posse
              </button>
              <button
                type="button"
                onClick={() => emitEvent('shot', undefined, undefined, undefined, true)}
                className="min-h-[36px] rounded-lg bg-[#1A2029] px-3 py-1 text-xs font-bold text-zinc-200 ring-1 ring-[#27303F] hover:ring-emerald-400 whitespace-nowrap"
              >
                Chute
              </button>
              <button
                type="button"
                onClick={() => emitEvent('save', undefined, undefined, undefined, true)}
                className="min-h-[36px] rounded-lg bg-[#1A2029] px-3 py-1 text-xs font-bold text-zinc-200 ring-1 ring-[#27303F] hover:ring-emerald-400 whitespace-nowrap"
              >
                Defesa
              </button>
              <button
                type="button"
                onClick={() => emitEvent('goal', undefined, undefined, undefined, true)}
                className="min-h-[36px] rounded-lg bg-amber-400/15 px-3 py-1 text-xs font-black text-amber-300 ring-1 ring-amber-400/40 hover:bg-amber-400/25 whitespace-nowrap"
              >
                Gol!
              </button>
            </div>
          )}
        </div>

        {speechStatus.lastError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            <span>{speechStatus.lastError}</span>
            <button
              type="button"
              onClick={onOpenDiagnostics}
              className="font-extrabold text-rose-300 underline underline-offset-2 hover:text-white whitespace-nowrap"
            >
              Abrir Diagnóstico →
            </button>
          </div>
        ) : (
          speechStatus.lastNotice && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
              <span>{speechStatus.lastNotice}</span>
              {!speechStatus.diagnostics.kokoroIntegrityOk && (
                <button
                  type="button"
                  onClick={onOpenDiagnostics}
                  className="font-extrabold text-amber-300 underline underline-offset-2 hover:text-white whitespace-nowrap"
                >
                  Baixar Kokoro-82M / Diagnóstico →
                </button>
              )}
            </div>
          )
        )}
      </section>

      {/* Aviso de partida salva */}
      {savedNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
          <span className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="h-4 w-4" />
            Partida encerrada e salva no histórico local!
          </span>
          <button
            type="button"
            onClick={onOpenHistory}
            className="font-black underline underline-offset-2 hover:text-white whitespace-nowrap"
          >
            Consultar histórico →
          </button>
        </div>
      )}

      {/* Narração atual em destaque */}
      <section
        className={`rounded-2xl border p-4 sm:p-5 transition ${
          latestEvent?.type === 'goal'
            ? 'border-amber-400 bg-gradient-to-r from-amber-500/15 to-[#12161D]'
            : 'border-[#27303F] bg-[#12161D]'
        }`}
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <span className="font-bold">
            Narração Atual
            {latestEvent ? ` · ${EVENT_LABELS[latestEvent.type]}` : ''}
            {latestEvent?.emotionProfile ? ` · ${EMOTION_LABELS[latestEvent.emotionProfile]}` : ''}
          </span>
          {latestEvent?.playerName && (
            <span className="font-semibold text-emerald-300">
              Jogador no lance: {latestEvent.playerName}
            </span>
          )}
        </div>

        <p
          className={`text-base font-bold leading-relaxed sm:text-lg ${
            latestEvent?.type === 'goal' ? 'text-amber-300' : 'text-white'
          }`}
        >
          {latestEvent
            ? `“${latestEvent.narrationText}”`
            : 'Pressione “Iniciar” para começar a demonstração da narração automática.'}
        </p>
      </section>

      {/* Histórico de acontecimentos da partida */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5">
        <h3 className="mb-3 text-sm font-bold text-white">
          Acontecimentos da Partida ({events.length})
        </h3>

        {events.length === 0 ? (
          <p className="py-6 text-center text-xs text-zinc-500">
            Nenhum evento narrado ainda.
          </p>
        ) : (
          <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
            {events.map((ev) => (
              <div
                key={ev.id}
                className={`rounded-xl border p-3 text-xs ${
                  ev.type === 'goal'
                    ? 'border-amber-400/50 bg-amber-400/10'
                    : 'border-[#27303F] bg-[#1A2029]'
                }`}
              >
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular font-bold text-emerald-400">
                      {ev.minute}&apos;
                    </span>
                    <span aria-hidden="true" className="text-zinc-600">·</span>
                    <span
                      className={`font-bold ${
                        ev.type === 'goal' ? 'text-amber-300' : 'text-zinc-200'
                      }`}
                    >
                      {EVENT_LABELS[ev.type]}
                    </span>
                    {ev.emotionProfile && (
                      <>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="text-zinc-400">{EMOTION_LABELS[ev.emotionProfile]}</span>
                      </>
                    )}
                    {ev.teamName && (
                      <>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="text-zinc-400">{ev.teamName}</span>
                      </>
                    )}
                  </div>
                  {ev.playerName && (
                    <span className="font-semibold text-emerald-300">{ev.playerName}</span>
                  )}
                </div>
                <p className="text-zinc-300">{ev.narrationText}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
