export type AppScreen =
  | 'home'
  | 'live'
  | 'teams'
  | 'settings'
  | 'voicelab'
  | 'diagnostics'
  | 'history'
  | 'architecture';

export type PlayerPosition = 'GOL' | 'DEF' | 'MEI' | 'ATA';

export interface Player {
  id: string;
  name: string;
  number: number;
  position: PlayerPosition;
  isStar: boolean;
}

export interface Team {
  id: 'home' | 'away';
  name: string;
  shortName: string;
  primaryColor: string;
  crestDataUrl?: string;
  players: Player[];
}

export type NarratorStyle =
  | 'emocionante'
  | 'profissional'
  | 'vibrante'
  | 'descontraido'
  | 'radio';

export type IntensityLevel = 'baixa' | 'media' | 'alta' | 'explosiva';

export type VoiceEngineMode =
  | 'auto'
  | 'gemini_flash'
  | 'gemini_flash_lite'
  | 'kokoro_local'
  | 'piper_local'
  | 'offline_tts';

export type GeminiTtsModelId =
  | 'gemini-3.8-flash-tts'
  | 'gemini-3.8-flash-lite-tts';

export type GeminiVoiceName = 'Charon' | 'Fenrir' | 'Puck' | 'Kore' | 'Zephyr';

export type KokoroVoiceId = 'pm_alex' | 'pm_santa' | 'pf_dora';

export type PiperVoiceId =
  | 'pt_BR-cadu-medium'
  | 'pt_BR-faber-medium'
  | 'pt_BR-jeff-medium';

export type ActiveVoiceEngineId =
  | 'gemini-flash-tts'
  | 'gemini-flash-lite-tts'
  | 'kokoro-local'
  | 'piper-local'
  | 'android-offline-tts'
  | 'idle';

export type CommentaryFrequency = 'baixa' | 'media' | 'alta';
export type GoalCelebrationDuration = 'curta' | 'media' | 'longa';

export type NarrationEmotionProfile =
  | 'normal'
  | 'dangerous_attack'
  | 'shot_finish'
  | 'goalkeeper_save'
  | 'goal'
  | 'decisive_goal'
  | 'card'
  | 'halftime'
  | 'match_end';

export type MatchEventType =
  | 'match_start'
  | 'possession'
  | 'pass'
  | 'tackle'
  | 'shot'
  | 'save'
  | 'corner'
  | 'foul'
  | 'yellow_card'
  | 'red_card'
  | 'substitution'
  | 'goal'
  | 'halftime'
  | 'match_end';

export interface PronunciationEntry {
  id: string;
  written: string;
  spoken: string;
  enabled: boolean;
}

export interface NarratorSettings {
  style: NarratorStyle;
  intensity: IntensityLevel;
  rate: number; // 0.80 a 1.25
  pitch: number; // 0.85 a 1.2 (usado no fallback local SpeechSynthesis)
  volume: number; // 0.0 a 1.0
  voiceURI: string; // vazio = automática pt-BR (fallback offline SpeechSynthesis)
  voiceEngineMode: VoiceEngineMode;
  geminiVoiceName: GeminiVoiceName;
  allowExternalTts: boolean;
  allowRoboticFallback: boolean;
  kokoroVoiceId: KokoroVoiceId;
  piperVoiceId: PiperVoiceId;
  commentaryFrequency: CommentaryFrequency;
  goalCelebrationDuration: GoalCelebrationDuration;
  specialGoalCalls: boolean;
  starPlayerCalls: boolean;
  crowdSoundEffects: boolean;
  pronunciationDictionary: PronunciationEntry[];
  enabledEvents: Record<MatchEventType, boolean>;
}

export type EventSourceMode = 'simulated_demo' | 'android_capture_future';

export interface MatchEvent {
  id: string;
  type: MatchEventType;
  minute: number;
  half: 1 | 2;
  teamId?: 'home' | 'away';
  teamName?: string;
  playerId?: string;
  playerName?: string;
  playerNumber?: number;
  playerIsStar?: boolean;
  assistPlayerName?: string;
  secondaryPlayerName?: string;
  emotionProfile?: NarrationEmotionProfile;
  groupedEventsCount?: number;
  narrationText: string;
  timestamp: string;
  source: EventSourceMode;
}

export interface MatchHistoryItem {
  id: string;
  dateISO: string;
  homeTeamName: string;
  awayTeamName: string;
  homeScore: number;
  awayScore: number;
  durationFormatted: string;
  totalMinutesSimulated: number;
  narratorStyle: NarratorStyle;
  events: MatchEvent[];
  source: EventSourceMode;
}

export interface ModelDownloadProgress {
  targetId: string;
  phase: 'runtime' | 'tokenizer' | 'config' | 'model' | 'voice';
  loadedBytes: number;
  totalBytes: number;
  percent: number;
}

export type EngineInitState = 'idle' | 'checking' | 'loading_model' | 'ready' | 'error';
export type EngineGenerationState =
  | 'idle'
  | 'phonemizing'
  | 'synthesizing'
  | 'streaming'
  | 'completed'
  | 'error';
export type EnginePlaybackState = 'idle' | 'decoding' | 'playing' | 'paused' | 'error';

export interface AssetCheckDetail {
  name: string;
  present: boolean;
  valid: boolean;
  actualBytes: number;
  expectedBytes: number;
  detail: string;
}

export interface VoiceDiagnosticsSnapshot {
  selectedMode: VoiceEngineMode;
  selectedVoiceLabel: string;
  loadedModelLabel: string;
  sampleRateHz: number | null;
  initState: EngineInitState;
  generationState: EngineGenerationState;
  playbackState: EnginePlaybackState;
  lastGenerationMs: number | null;
  lastPlaybackDurationMs: number | null;
  lastError: string | null;
  lastErrorPhase: string | null;
  lastTextSpoken: string | null;
  memoryUsedMb: number | null;
  memoryLimitMb: number | null;
  estimatedModelRamNote: string;
  backgroundAudioReady: boolean;
  kokoroIntegrityOk: boolean;
  piperIntegrityOk: boolean;
  kokoroAssets: AssetCheckDetail[];
  piperAssets: AssetCheckDetail[];
}

export interface SpeechStatus {
  supported: boolean;
  geminiConfigured: boolean;
  geminiQuotaExceeded: boolean;
  geminiFlashQuotaExceeded: boolean;
  geminiFlashLiteQuotaExceeded: boolean;
  geminiFreeTierDailyPerModelLimit: number;
  geminiUsedToday: number;
  geminiSoftLimitPerDay: number;
  streamingSupported: boolean;
  kokoroSupported: boolean;
  piperSupported: boolean;
  availableVoicesCount: number;
  ptBrVoicesCount: number;
  isSpeaking: boolean;
  isGeneratingAudio: boolean;
  activeEngine: ActiveVoiceEngineId;
  activeGeminiModel: GeminiTtsModelId | null;
  activeGeminiVoiceName: GeminiVoiceName | null;
  activeKokoroVoiceId: KokoroVoiceId | null;
  activePiperVoiceId: PiperVoiceId | null;
  kokoroModelCached: boolean;
  downloadedKokoroVoices: KokoroVoiceId[];
  downloadedPiperVoices: PiperVoiceId[];
  runtimeCached: boolean;
  downloadingTargetId: string | null;
  downloadProgress: ModelDownloadProgress | null;
  isMuted: boolean;
  queueSize: number;
  cacheSize: number;
  lastLatencyMs: number | null;
  lastAudioDurationMs: number | null;
  lastNotice: string | null;
  lastError: string | null;
  hasLastNarration: boolean;
  diagnostics: VoiceDiagnosticsSnapshot;
}

export interface GeminiVoiceCatalogEntry {
  id: GeminiVoiceName;
  label: string;
  timbre: string;
  description: string;
  recommended: boolean;
}

export const GEMINI_VOICES: GeminiVoiceCatalogEntry[] = [
  {
    id: 'Charon',
    label: 'Charon · Narrador Principal (Recomendada)',
    timbre: 'Masculino grave, quente e encorpado',
    description:
      'Timbre adulto e presente, pensado para manter identidade consistente de rádio e TV esportiva.',
    recommended: true,
  },
  {
    id: 'Fenrir',
    label: 'Fenrir · Energia de Estádio',
    timbre: 'Masculino intenso e vibrante',
    description:
      'Boa projeção e pegada firme nos lances rápidos, chutes de fora e contra-ataques.',
    recommended: true,
  },
  {
    id: 'Puck',
    label: 'Puck · Ritmo Ágil e Espontâneo',
    timbre: 'Masculino leve e comunicativo',
    description:
      'Interpretação descontraída e fluida para transmissões dinâmicas e comentários rápidos.',
    recommended: false,
  },
  {
    id: 'Kore',
    label: 'Kore · Clareza e Equilíbrio',
    timbre: 'Voz nítida e articulada',
    description:
      'Dicção limpa e estável para comparações de clareza na tela de testes.',
    recommended: false,
  },
  {
    id: 'Zephyr',
    label: 'Zephyr · Suave e Conversada',
    timbre: 'Tom ameno e fluente',
    description:
      'Perfil alternativo mais leve para comparação lado a lado nos testes.',
    recommended: false,
  },
];

export interface KokoroVoiceCatalogEntry {
  id: KokoroVoiceId;
  name: string;
  genderLabel: string;
  subtitle: string;
  description: string;
  voiceUrl: string;
  voiceBytes: number;
  sizeLabel: string;
  sampleRate: number;
  license: string;
  recommendedRole: string;
}

export interface PiperVoiceCatalogEntry {
  id: PiperVoiceId;
  name: string;
  subtitle: string;
  description: string;
  onnxUrl: string;
  jsonUrl: string;
  onnxBytes: number;
  jsonBytes: number;
  totalSizeLabel: string;
  sampleRate: number;
  speakers: number;
  datasetLicense: string;
  baseModelNote: string;
  recommendedForAndroid: boolean;
  sherpaFolderName: string;
}

export const KOKORO_MODEL_INFO = {
  modelId: 'onnx-community/Kokoro-82M-v1.0-ONNX',
  quantization: 'int8 (q8)',
  modelUrl:
    'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/onnx/model_quantized.onnx',
  tokenizerUrl:
    'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/tokenizer.json',
  modelBytes: 92_361_116,
  sizeLabel: '92,4 MB',
  sampleRate: 24_000,
  license: 'Apache 2.0',
  estimatedRamMb: '~280–420 MB durante inferência local',
};

export const KOKORO_VOICES: KokoroVoiceCatalogEntry[] = [
  {
    id: 'pm_alex',
    name: 'Alex (pm_alex)',
    genderLabel: 'Masculina · pt-BR',
    subtitle: 'Locutor offline · Kokoro-82M',
    description:
      'Voz masculina brasileira offline para quando não houver conexão ou cota Gemini.',
    voiceUrl:
      'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/pm_alex.bin',
    voiceBytes: 522_240,
    sizeLabel: '522 KB',
    sampleRate: 24_000,
    license: 'Apache 2.0',
    recommendedRole: 'Alternativa offline neural',
  },
  {
    id: 'pm_santa',
    name: 'Santa (pm_santa)',
    genderLabel: 'Masculina · pt-BR',
    subtitle: 'Locutor grave offline · Kokoro-82M',
    description: 'Voz masculina mais grave do Kokoro-82M para execução local sem internet.',
    voiceUrl:
      'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/pm_santa.bin',
    voiceBytes: 522_240,
    sizeLabel: '522 KB',
    sampleRate: 24_000,
    license: 'Apache 2.0',
    recommendedRole: 'Alternativa offline grave',
  },
  {
    id: 'pf_dora',
    name: 'Dora (pf_dora)',
    genderLabel: 'Feminina · pt-BR',
    subtitle: 'Locutora offline · Kokoro-82M',
    description: 'Voz feminina brasileira do Kokoro-82M disponível nos testes offline.',
    voiceUrl:
      'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/pf_dora.bin',
    voiceBytes: 522_240,
    sizeLabel: '522 KB',
    sampleRate: 24_000,
    license: 'Apache 2.0',
    recommendedRole: 'Comparação offline pt-BR',
  },
];

export const PIPER_RUNTIME_INFO = {
  phonemizeWasmUrl:
    'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm',
  phonemizeDataUrl:
    'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data',
  phonemizeJsUrl: '/vendor/piper/piper_phonemize.js',
  totalBytes: 18_712_461,
  sizeLabel: '18,7 MB',
};

export const PIPER_VOICES: PiperVoiceCatalogEntry[] = [
  {
    id: 'pt_BR-cadu-medium',
    name: 'Cadu (pt_BR-cadu-medium)',
    subtitle: 'Alternativa offline leve · Base CC0',
    description:
      'Modelo Piper masculino leve (63,2 MB), mantido como alternativa offline complementar.',
    onnxUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/cadu/medium/pt_BR-cadu-medium.onnx',
    jsonUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/cadu/medium/pt_BR-cadu-medium.onnx.json',
    onnxBytes: 63_221_984,
    jsonBytes: 6_257,
    totalSizeLabel: '63,2 MB',
    sampleRate: 22050,
    speakers: 1,
    datasetLicense: 'CC0 1.0 (Domínio Público)',
    baseModelNote: 'Fine-tuned da base rdh (nl_BE, CC0).',
    recommendedForAndroid: true,
    sherpaFolderName: 'vits-piper-pt_BR-cadu-medium',
  },
  {
    id: 'pt_BR-jeff-medium',
    name: 'Jeff (pt_BR-jeff-medium)',
    subtitle: 'Alternativa offline leve · Base CC0',
    description: 'Modelo Piper masculino grave (63,2 MB), mantido como opção offline.',
    onnxUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/jeff/medium/pt_BR-jeff-medium.onnx',
    jsonUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/jeff/medium/pt_BR-jeff-medium.onnx.json',
    onnxBytes: 63_221_984,
    jsonBytes: 6_257,
    totalSizeLabel: '63,2 MB',
    sampleRate: 22050,
    speakers: 1,
    datasetLicense: 'CC0 1.0 (Domínio Público)',
    baseModelNote: 'Fine-tuned da base rdh (nl_BE, CC0).',
    recommendedForAndroid: true,
    sherpaFolderName: 'vits-piper-pt_BR-jeff-medium',
  },
  {
    id: 'pt_BR-faber-medium',
    name: 'Faber (pt_BR-faber-medium)',
    subtitle: 'Alternativa offline clássica',
    description: 'Modelo Piper masculino clássico (63,2 MB).',
    onnxUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx',
    jsonUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx.json',
    onnxBytes: 63_221_984,
    jsonBytes: 6_257,
    totalSizeLabel: '63,2 MB',
    sampleRate: 22050,
    speakers: 1,
    datasetLicense: 'Dataset CC0 (Model card: checar base hifi_tts_92)',
    baseModelNote: 'Dataset CC0, ajustado sobre hifi_tts_92.',
    recommendedForAndroid: false,
    sherpaFolderName: 'vits-piper-pt_BR-faber-medium',
  },
];

export const EVENT_LABELS: Record<MatchEventType, string> = {
  match_start: 'Início da partida',
  possession: 'Posse de bola',
  pass: 'Passe',
  tackle: 'Desarme',
  shot: 'Chute / Finalização',
  save: 'Defesa do goleiro',
  corner: 'Escanteio',
  foul: 'Falta',
  yellow_card: 'Cartão amarelo',
  red_card: 'Cartão vermelho',
  substitution: 'Substituição',
  goal: 'Gol',
  halftime: 'Intervalo',
  match_end: 'Fim da partida',
};

export const EMOTION_LABELS: Record<NarrationEmotionProfile, string> = {
  normal: 'Narração Normal',
  dangerous_attack: 'Jogada Perigosa',
  shot_finish: 'Finalização',
  goalkeeper_save: 'Defesa do Goleiro',
  goal: 'Gol',
  decisive_goal: 'Gol Decisivo',
  card: 'Cartão',
  halftime: 'Intervalo',
  match_end: 'Final de Jogo',
};

export const NARRATOR_STYLES: Array<{
  id: NarratorStyle;
  label: string;
  description: string;
}> = [
  {
    id: 'emocionante',
    label: 'Narrador brasileiro emocionante',
    description: 'Construção envolvente nos ataques e vibração natural nos gols.',
  },
  {
    id: 'profissional',
    label: 'Narrador esportivo profissional',
    description: 'Leitura tática limpa e tom equilibrado de grande transmissão.',
  },
  {
    id: 'vibrante',
    label: 'Narrador vibrante e popular',
    description: 'Proximidade da torcida e ritmo ágil sem exageros artificiais.',
  },
  {
    id: 'descontraido',
    label: 'Narrador descontraído',
    description: 'Conversa leve e espontânea acompanhando o ritmo da partida.',
  },
  {
    id: 'radio',
    label: 'Narrador estilo rádio esportiva',
    description: 'Descrição objetiva lance a lance com foco em posicionamento e ritmo.',
  },
];
