import React from 'react';
import {
  Play,
  Sliders,
  Users,
  History,
  Mic,
  Cpu,
  CheckCircle2,
  AlertTriangle,
  Info,
} from 'lucide-react';
import {
  AppScreen,
  NARRATOR_STYLES,
  NarratorSettings,
  SpeechStatus,
  Team,
} from '../types/narragol';
import { Logo } from './Logo';

interface HomeViewProps {
  onNavigate: (screen: AppScreen) => void;
  teams: { home: Team; away: Team };
  settings: NarratorSettings;
  speechStatus: SpeechStatus;
  historyCount: number;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onNavigate,
  teams,
  settings,
  speechStatus,
  historyCount,
}) => {
  const activeStyle = NARRATOR_STYLES.find((s) => s.id === settings.style);
  const totalPlayers = teams.home.players.length + teams.away.players.length;

  return (
    <div className="space-y-6">
      {/* Hero Banner estilo transmissão */}
      <section className="relative overflow-hidden rounded-2xl border border-[#27303F] bg-gradient-to-br from-[#12161D] via-[#151B24] to-[#0D1117] p-5 sm:p-8">
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-3 max-w-2xl">
            <Logo />
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-4xl text-balance">
              Narração esportiva inteligente em português brasileiro
            </h1>
            <p className="text-sm leading-relaxed text-zinc-300">
              Acompanhe suas partidas de <strong>EA SPORTS FC / FIFA</strong> com narração ao vivo em
              português, elenco personalizado com os seus jogadores e ritmo de grande transmissão.
            </p>
            <div className="flex items-center gap-2 text-xs font-medium text-amber-300">
              <Info className="h-3.5 w-3.5 shrink-0" />
              <span>Modo Web: demonstração interativa com eventos simulados localmente</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('live')}
            className="flex min-h-[52px] shrink-0 items-center justify-center gap-2.5 rounded-xl bg-emerald-500 px-6 py-3.5 text-sm font-extrabold tracking-wide text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 whitespace-nowrap"
          >
            <Play className="h-5 w-5 fill-current" />
            Iniciar Partida
          </button>
        </div>
      </section>

      {/* Indicadores de funcionamento do narrador */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-[#27303F] bg-[#12161D] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="font-semibold">Status do Narrador</span>
            {speechStatus.lastError || speechStatus.diagnostics.initState === 'error' ? (
              <button
                type="button"
                onClick={() => onNavigate('diagnostics')}
                className="inline-flex items-center gap-1 font-semibold text-rose-400 hover:underline"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Falha detectada
              </button>
            ) : speechStatus.supported ? (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Pronto
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                Somente texto
              </span>
            )}
          </div>
          <p className="mt-2 text-sm font-bold text-white">{activeStyle?.label}</p>
          <p className="mt-1 text-xs text-zinc-400">
            Motor:{' '}
            <span
              className={
                speechStatus.lastError ? 'text-rose-300 font-semibold' : 'text-emerald-400'
              }
            >
              {speechStatus.activeEngine === 'kokoro-local'
                ? `Kokoro-82M (${speechStatus.activeKokoroVoiceId || settings.kokoroVoiceId})`
                : speechStatus.activeEngine === 'piper-local'
                  ? `Piper Offline (${speechStatus.activePiperVoiceId || settings.piperVoiceId})`
                  : speechStatus.activeEngine === 'gemini-flash-tts'
                    ? `Gemini 3.8 Flash TTS (${settings.geminiVoiceName})`
                    : speechStatus.activeEngine === 'gemini-flash-lite-tts'
                      ? `Gemini 3.8 Flash-Lite (${settings.geminiVoiceName})`
                      : speechStatus.lastError
                        ? 'Falha no motor · Ver Diagnóstico'
                        : settings.voiceEngineMode === 'kokoro_local'
                          ? speechStatus.diagnostics.kokoroIntegrityOk &&
                            speechStatus.downloadedKokoroVoices.includes(settings.kokoroVoiceId)
                            ? `Kokoro-82M (${settings.kokoroVoiceId})`
                            : `Kokoro-82M (${settings.kokoroVoiceId}) não baixado`
                          : settings.voiceEngineMode === 'piper_local'
                            ? speechStatus.diagnostics.piperIntegrityOk &&
                              speechStatus.downloadedPiperVoices.includes(settings.piperVoiceId)
                              ? `Piper (${settings.piperVoiceId})`
                              : `Piper (${settings.piperVoiceId}) não baixado`
                            : settings.voiceEngineMode === 'offline_tts'
                              ? 'Voz do Sistema'
                              : settings.allowExternalTts &&
                                  speechStatus.geminiConfigured &&
                                  !speechStatus.geminiQuotaExceeded
                                ? settings.voiceEngineMode === 'gemini_flash_lite'
                                  ? `Gemini 3.8 Flash-Lite (${settings.geminiVoiceName})`
                                  : `Gemini 3.8 Flash TTS (${settings.geminiVoiceName})`
                                : speechStatus.diagnostics.kokoroIntegrityOk &&
                                    speechStatus.downloadedKokoroVoices.includes(settings.kokoroVoiceId)
                                  ? `Kokoro-82M (${settings.kokoroVoiceId})`
                                  : speechStatus.diagnostics.piperIntegrityOk &&
                                      speechStatus.downloadedPiperVoices.includes(settings.piperVoiceId)
                                    ? `Piper Offline (${settings.piperVoiceId})`
                                    : 'Nenhum motor neural ativo'}
            </span>{' '}
            ·{' '}
            <button
              type="button"
              onClick={() => onNavigate('diagnostics')}
              className="text-zinc-300 underline-offset-2 hover:text-emerald-400 hover:underline"
            >
              Diagnóstico →
            </button>
          </p>
        </div>

        <div className="rounded-xl border border-[#27303F] bg-[#12161D] p-4">
          <span className="text-xs font-semibold text-zinc-400">Confronto Configurado</span>
          <p className="mt-2 truncate text-sm font-bold text-white">
            {teams.home.name} <span className="text-emerald-400">vs</span> {teams.away.name}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            {totalPlayers === 0
              ? 'Sem jogadores cadastrados (usará posições genéricas)'
              : `${totalPlayers} jogador(es) cadastrado(s) nos elencos`}
          </p>
        </div>

        <div className="rounded-xl border border-[#27303F] bg-[#12161D] p-4">
          <span className="text-xs font-semibold text-zinc-400">Partidas Salvas</span>
          <p className="mt-2 font-mono-tabular text-2xl font-extrabold text-amber-400">
            {historyCount}
          </p>
          <p className="mt-0.5 text-xs text-zinc-400">Armazenamento local ativo</p>
        </div>
      </section>

      {/* Menu principal de ações */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => onNavigate('live')}
          className="group flex min-h-[76px] items-center justify-between rounded-xl border border-emerald-500/30 bg-[#12161D] p-4 text-left transition hover:border-emerald-400 hover:bg-[#171E28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Play className="h-5 w-5 fill-current" />
            </div>
            <div>
              <div className="font-bold text-white">Iniciar Partida</div>
              <div className="text-xs text-zinc-400">Abrir transmissão ao vivo demonstrativa</div>
            </div>
          </div>
          <span className="text-xs font-bold text-emerald-400 transition group-hover:translate-x-0.5 whitespace-nowrap">
            Abrir →
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('teams')}
          className="group flex min-h-[76px] items-center justify-between rounded-xl border border-[#27303F] bg-[#12161D] p-4 text-left transition hover:border-emerald-400/50 hover:bg-[#171E28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-emerald-400">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <div className="font-bold text-white">Meus Times</div>
              <div className="text-xs text-zinc-400">Cadastrar equipes, camisas e estrelas</div>
            </div>
          </div>
          <span className="text-xs font-bold text-zinc-400 group-hover:text-white whitespace-nowrap">
            Editar →
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="group flex min-h-[76px] items-center justify-between rounded-xl border border-[#27303F] bg-[#12161D] p-4 text-left transition hover:border-emerald-400/50 hover:bg-[#171E28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-amber-400">
              <Sliders className="h-5 w-5" />
            </div>
            <div>
              <div className="font-bold text-white">Configurar Narrador</div>
              <div className="text-xs text-zinc-400">Estilo, voz PT-BR, intensidade e eventos</div>
            </div>
          </div>
          <span className="text-xs font-bold text-zinc-400 group-hover:text-white whitespace-nowrap">
            Ajustar →
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('history')}
          className="group flex min-h-[76px] items-center justify-between rounded-xl border border-[#27303F] bg-[#12161D] p-4 text-left transition hover:border-emerald-400/50 hover:bg-[#171E28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-amber-400">
              <History className="h-5 w-5" />
            </div>
            <div>
              <div className="font-bold text-white">Histórico</div>
              <div className="text-xs text-zinc-400">Consultar placares e lances gravados</div>
            </div>
          </div>
          <span className="text-xs font-bold text-zinc-400 group-hover:text-white whitespace-nowrap">
            Ver →
          </span>
        </button>
      </section>

      {/* Como utilizar */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-5">
        <div className="mb-4 flex items-center gap-2 text-sm font-bold text-white">
          <Mic className="h-4 w-4 text-emerald-400" />
          Como utilizar o NarraGol AI
        </div>
        <ol className="grid grid-cols-1 gap-4 text-xs text-zinc-300 sm:grid-cols-2 lg:grid-cols-4">
          <li className="border-t border-[#27303F] pt-3">
            <span className="mb-1 block font-bold text-emerald-400">1. Cadastre os times</span>
            Defina mandante, visitante, escudos opcionais e os jogadores da sua equipe.
          </li>
          <li className="border-t border-[#27303F] pt-3">
            <span className="mb-1 block font-bold text-emerald-400">2. Escolha o narrador</span>
            Selecione personalidade, intensidade, voz PT-BR e teste o áudio do navegador.
          </li>
          <li className="border-t border-[#27303F] pt-3">
            <span className="mb-1 block font-bold text-emerald-400">3. Inicie a partida</span>
            Acompanhe o placar, cronômetro, lances simulados e a narração falada em tempo real.
          </li>
          <li className="border-t border-[#27303F] pt-3">
            <span className="mb-1 block font-bold text-amber-400">4. Salve no histórico</span>
            Ao encerrar, o jogo fica registrado automaticamente com todos os lances narrados.
          </li>
        </ol>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#27303F] pt-3 text-xs text-zinc-400">
          <span className="flex items-center gap-1.5">
            <Cpu className="h-4 w-4 text-emerald-400 shrink-0" />
            Preparado para evolução nativa no Android (MediaProjection + OCR + TTS).
          </span>
          <button
            type="button"
            onClick={() => onNavigate('architecture')}
            className="font-semibold text-emerald-400 underline-offset-2 hover:underline whitespace-nowrap"
          >
            Ver arquitetura Android →
          </button>
        </div>
      </section>
    </div>
  );
};
