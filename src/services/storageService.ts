import {
  GeminiVoiceName,
  KokoroVoiceId,
  MatchEventType,
  MatchHistoryItem,
  NarratorSettings,
  PiperVoiceId,
  PronunciationEntry,
  Team,
} from '../types/narragol';

const KEYS = {
  TEAMS: 'narragol_teams_v1',
  SETTINGS: 'narragol_settings_v1',
  HISTORY: 'narragol_history_v1',
};

export const DEFAULT_TEAMS: { home: Team; away: Team } = {
  home: {
    id: 'home',
    name: 'Time Mandante',
    shortName: 'MAN',
    primaryColor: '#00E676',
    players: [],
  },
  away: {
    id: 'away',
    name: 'Time Visitante',
    shortName: 'VIS',
    primaryColor: '#3B82F6',
    players: [],
  },
};

const ALL_EVENTS_ENABLED: Record<MatchEventType, boolean> = {
  match_start: true,
  possession: true,
  pass: true,
  tackle: true,
  shot: true,
  save: true,
  corner: true,
  foul: true,
  yellow_card: true,
  red_card: true,
  substitution: true,
  goal: true,
  halftime: true,
  match_end: true,
};

export const DEFAULT_PRONUNCIATION_DICTIONARY: PronunciationEntry[] = [
  { id: 'dict-mbappe', written: 'Mbappé', spoken: 'Embapê', enabled: true },
  { id: 'dict-debruyne', written: 'De Bruyne', spoken: 'De Brôine', enabled: true },
  { id: 'dict-vandijk', written: 'Van Dijk', spoken: 'Van Dáik', enabled: true },
  { id: 'dict-haaland', written: 'Haaland', spoken: 'Róland', enabled: true },
  { id: 'dict-bellingham', written: 'Bellingham', spoken: 'Bélinrãm', enabled: true },
  { id: 'dict-fc', written: 'FC', spoken: 'Futebol Clube', enabled: true },
];

export const DEFAULT_SETTINGS: NarratorSettings = {
  style: 'emocionante',
  intensity: 'alta',
  rate: 1.0,
  pitch: 1.0,
  volume: 0.9,
  voiceURI: '',
  voiceEngineMode: 'auto',
  geminiVoiceName: 'Charon',
  allowExternalTts: true,
  allowRoboticFallback: false,
  kokoroVoiceId: 'pm_alex',
  piperVoiceId: 'pt_BR-cadu-medium',
  commentaryFrequency: 'media',
  goalCelebrationDuration: 'media',
  specialGoalCalls: true,
  starPlayerCalls: true,
  crowdSoundEffects: true,
  pronunciationDictionary: DEFAULT_PRONUNCIATION_DICTIONARY.map((e) => ({ ...e })),
  enabledEvents: { ...ALL_EVENTS_ENABLED },
};

const VALID_GEMINI_VOICES = new Set<GeminiVoiceName>([
  'Charon',
  'Fenrir',
  'Puck',
  'Kore',
  'Zephyr',
]);
const VALID_KOKORO_VOICES = new Set<KokoroVoiceId>(['pm_alex', 'pm_santa', 'pf_dora']);
const VALID_PIPER_VOICES = new Set<PiperVoiceId>([
  'pt_BR-cadu-medium',
  'pt_BR-faber-medium',
  'pt_BR-jeff-medium',
]);

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const storageService = {
  loadTeams(): { home: Team; away: Team } {
    const data = safeRead<{ home: Team; away: Team }>(KEYS.TEAMS, DEFAULT_TEAMS);
    return {
      home: { ...DEFAULT_TEAMS.home, ...data.home, players: data.home?.players || [] },
      away: { ...DEFAULT_TEAMS.away, ...data.away, players: data.away?.players || [] },
    };
  },

  saveTeams(teams: { home: Team; away: Team }): boolean {
    return safeWrite(KEYS.TEAMS, teams);
  },

  loadSettings(): NarratorSettings {
    const saved = safeRead<Partial<NarratorSettings> & { voiceEngineMode?: string }>(
      KEYS.SETTINGS,
      DEFAULT_SETTINGS
    );

    const normalizedMode: NarratorSettings['voiceEngineMode'] =
      saved.voiceEngineMode === 'gemini_flash' ||
      saved.voiceEngineMode === 'gemini_flash_lite' ||
      saved.voiceEngineMode === 'kokoro_local' ||
      saved.voiceEngineMode === 'piper_local' ||
      saved.voiceEngineMode === 'offline_tts'
        ? saved.voiceEngineMode
        : 'auto';

    const normalizedGeminiVoice: GeminiVoiceName =
      saved.geminiVoiceName && VALID_GEMINI_VOICES.has(saved.geminiVoiceName)
        ? saved.geminiVoiceName
        : DEFAULT_SETTINGS.geminiVoiceName;

    const normalizedKokoroVoice: KokoroVoiceId =
      saved.kokoroVoiceId && VALID_KOKORO_VOICES.has(saved.kokoroVoiceId)
        ? saved.kokoroVoiceId
        : DEFAULT_SETTINGS.kokoroVoiceId;

    const normalizedPiperVoice: PiperVoiceId =
      saved.piperVoiceId && VALID_PIPER_VOICES.has(saved.piperVoiceId)
        ? saved.piperVoiceId
        : DEFAULT_SETTINGS.piperVoiceId;

    const dictionary =
      Array.isArray(saved.pronunciationDictionary) && saved.pronunciationDictionary.length > 0
        ? saved.pronunciationDictionary
        : DEFAULT_PRONUNCIATION_DICTIONARY.map((e) => ({ ...e }));

    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      voiceEngineMode: normalizedMode,
      geminiVoiceName: normalizedGeminiVoice,
      allowExternalTts:
        typeof saved.allowExternalTts === 'boolean'
          ? saved.allowExternalTts
          : DEFAULT_SETTINGS.allowExternalTts,
      allowRoboticFallback:
        typeof saved.allowRoboticFallback === 'boolean'
          ? saved.allowRoboticFallback
          : DEFAULT_SETTINGS.allowRoboticFallback,
      kokoroVoiceId: normalizedKokoroVoice,
      piperVoiceId: normalizedPiperVoice,
      rate: Math.min(1.25, Math.max(0.8, saved.rate ?? DEFAULT_SETTINGS.rate)),
      pronunciationDictionary: dictionary,
      enabledEvents: {
        ...ALL_EVENTS_ENABLED,
        ...(saved.enabledEvents || {}),
      },
    };
  },

  saveSettings(settings: NarratorSettings): boolean {
    return safeWrite(KEYS.SETTINGS, settings);
  },

  resetSettings(): NarratorSettings {
    const fresh: NarratorSettings = {
      ...DEFAULT_SETTINGS,
      pronunciationDictionary: DEFAULT_PRONUNCIATION_DICTIONARY.map((e) => ({ ...e })),
      enabledEvents: { ...ALL_EVENTS_ENABLED },
    };
    safeWrite(KEYS.SETTINGS, fresh);
    return fresh;
  },

  loadHistory(): MatchHistoryItem[] {
    const items = safeRead<MatchHistoryItem[]>(KEYS.HISTORY, []);
    return Array.isArray(items) ? items : [];
  },

  saveHistoryItem(item: MatchHistoryItem): MatchHistoryItem[] {
    const current = this.loadHistory();
    const updated = [item, ...current].slice(0, 50);
    safeWrite(KEYS.HISTORY, updated);
    return updated;
  },

  deleteHistoryItem(id: string): MatchHistoryItem[] {
    const updated = this.loadHistory().filter((item) => item.id !== id);
    safeWrite(KEYS.HISTORY, updated);
    return updated;
  },

  clearHistory(): MatchHistoryItem[] {
    safeWrite(KEYS.HISTORY, []);
    return [];
  },
};
