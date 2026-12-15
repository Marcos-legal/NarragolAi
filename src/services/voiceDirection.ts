import {
  ActiveVoiceEngineId,
  GoalCelebrationDuration,
  IntensityLevel,
  MatchEventType,
  NarrationEmotionProfile,
  NarratorStyle,
  PronunciationEntry,
} from '../types/narragol';

export function resolveEmotionProfile(params: {
  type: MatchEventType;
  minute: number;
  homeScore: number;
  awayScore: number;
  scoringTeamId?: 'home' | 'away';
  isDangerousBuildup?: boolean;
}): NarrationEmotionProfile {
  const { type, minute, homeScore, awayScore, scoringTeamId, isDangerousBuildup } = params;

  switch (type) {
    case 'goal': {
      const diffBefore = Math.abs(homeScore - awayScore);
      const isLateGame = minute >= 78;
      const isWinnerOrEqualizer =
        scoringTeamId &&
        ((scoringTeamId === 'home' && homeScore + 1 >= awayScore && homeScore <= awayScore) ||
          (scoringTeamId === 'away' && awayScore + 1 >= homeScore && awayScore <= homeScore));

      if (isLateGame && (diffBefore <= 1 || isWinnerOrEqualizer)) {
        return 'decisive_goal';
      }
      return 'goal';
    }
    case 'save':
      return 'goalkeeper_save';
    case 'shot':
      return 'shot_finish';
    case 'yellow_card':
    case 'red_card':
      return 'card';
    case 'halftime':
      return 'halftime';
    case 'match_end':
      return 'match_end';
    case 'corner':
      return 'dangerous_attack';
    case 'possession':
    case 'pass':
      return isDangerousBuildup ? 'dangerous_attack' : 'normal';
    default:
      return 'normal';
  }
}

const BASE_BROADCASTER_PERSONA =
  'Você é um narrador esportivo brasileiro experiente, transmitindo uma partida de futebol ao vivo. Fale em português brasileiro natural, com dicção clara, timbre masculino adulto encorpado, grave e quente, ritmo espontâneo de rádio e televisão esportiva e interpretação humana. Use variações naturais de entonação, respiração, intensidade e pausas. Demonstre entusiasmo genuíno nos momentos decisivos. Não soe como um assistente virtual lendo um texto. Nunca imite narradores famosos ou pessoas reais. Mantenha a mesma identidade vocal consistente durante toda a partida.';

const PROFILE_ACTING_DIRECTION: Record<NarrationEmotionProfile, string> = {
  normal:
    'Narração normal de transmissão esportiva: voz natural, conversada, presença leve e ritmo fluido acompanhando a posse no meio-campo.',
  dangerous_attack:
    'Jogada perigosa: aumente gradualmente a energia, a tensão e o ritmo conforme o ataque se aproxima da área adversária.',
  shot_finish:
    'Finalização: construa expectativa na preparação do chute, dê uma pequena pausa dramática antes do desfecho e reaja com intensidade.',
  goalkeeper_save:
    'Defesa do goleiro: voz surpresa e admirada, destacando o reflexo e a importância da intervenção.',
  goal:
    'Gol: explosão imediata de alegria, energia vibrante e entusiasmo de estádio com alongamento vocal natural e quente.',
  decisive_goal:
    'Gol decisivo nos instantes finais: interpretação extremamente emocionante, vibração arrepiante e prolongamento natural da comemoração sem perder a clareza.',
  card:
    'Cartão disciplinar: tom firme, sério e assertivo ao informar a punição do árbitro.',
  halftime:
    'Intervalo de partida: tom tranquilo, equilibrado e analítico, apresentando o resumo da primeira etapa.',
  match_end:
    'Final de jogo: encerramento emocionante e envolvente, contextualizando o resultado e o clima da partida.',
};

const STYLE_ACTING_NUANCE: Record<NarratorStyle, string> = {
  emocionante: 'Estilo emocionante de grande decisão, valorizando o clímax de cada jogada.',
  profissional: 'Estilo profissional elegante, com leitura tática limpa e firmeza.',
  vibrante: 'Estilo popular vibrante e próximo da torcida, com energia contagiante.',
  descontraido: 'Estilo leve, humano e espontâneo, como conversa natural de transmissão.',
  radio: 'Estilo ágil de rádio esportiva brasileira, descritivo e direto.',
};

const INTENSITY_ACTING_NUANCE: Record<IntensityLevel, string> = {
  baixa: 'Mantenha a contenção e sobriedade mesmo nos lances agudos.',
  media: 'Equilibre serenidade nos passes e firmeza nos momentos de perigo.',
  alta: 'Traga forte entrega emocional e vibração nítida nos momentos-chave.',
  explosiva: 'Entregue emoção máxima e energia vibrante nos lances decisivos.',
};

/**
 * Monta as instruções de interpretação exclusivamente para o campo `speechMetadata.style`
 * da API Gemini TTS. Nunca é misturado ao texto pronunciado.
 */
export function buildGeminiStyleDirection(
  profile: NarrationEmotionProfile,
  style: NarratorStyle,
  intensity: IntensityLevel
): string {
  return [
    BASE_BROADCASTER_PERSONA,
    PROFILE_ACTING_DIRECTION[profile],
    STYLE_ACTING_NUANCE[style],
    INTENSITY_ACTING_NUANCE[intensity],
  ].join(' ');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Aplica substituições do dicionário editável de pronúncia antes da síntese.
 */
export function applyPronunciationDictionary(
  text: string,
  dictionary?: PronunciationEntry[]
): string {
  if (!dictionary || dictionary.length === 0) return text;

  let output = text;
  const sorted = [...dictionary]
    .filter((entry) => entry.enabled && entry.written.trim() && entry.spoken.trim())
    .sort((a, b) => b.written.trim().length - a.written.trim().length);

  for (const entry of sorted) {
    const written = entry.written.trim();
    const spoken = entry.spoken.trim();
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}])${escapeRegExp(written)}(?=[^\\p{L}\\p{N}]|$)`,
      'giu'
    );
    output = output.replace(pattern, (_match, prefix: string) => `${prefix}${spoken}`);
  }

  return output;
}

/**
 * Prepara o texto falado para o Gemini 3.8 TTS:
 * - Preserva entonação viva em gols ("Gooool! É gol!") sem letras repetidas em excesso
 * - Aplica dicionário de pronúncia e expande ordinais/abreviações
 * - Só utiliza tags vocais suportadas (<breath>, <gasp>) quando o modelo for gemini-3.8-flash-tts
 *   (nunca no Lite ou em motores offline, para nunca serem lidas literalmente).
 */
export function prepareTextForGeminiTts(
  rawText: string,
  profile: NarrationEmotionProfile,
  dictionary: PronunciationEntry[] | undefined,
  supportsVocalBursts: boolean,
  goalCelebrationDuration: GoalCelebrationDuration = 'media'
): string {
  let text = rawText
    .replace(/<[^>]+>/g, ' ')
    .replace(/★/g, '')
    .replace(/(^|[^\d])1º(?=$|[^\p{L}\p{N}])/giu, '$1primeiro')
    .replace(/(^|[^\d])2º(?=$|[^\p{L}\p{N}])/giu, '$1segundo')
    .replace(/(\d+)\s*[xX×]\s*(\d+)/g, '$1 a $2')
    .replace(/\b(\d+)\s*min\b/gi, '$1 minutos')
    .replace(/\bEC\b/g, 'Esporte Clube')
    .replace(/\bAC\b/g, 'Atlético Clube')
    .replace(/\bSC\b/g, 'Sport Club')
    .replace(/\bCR\b/g, 'Clube de Regatas')
    .replace(/\bSE\b/g, 'Sociedade Esportiva');

  text = applyPronunciationDictionary(text, dictionary);

  text = text
    .replace(/g+o{3,}l+!*/gi, () =>
      goalCelebrationDuration === 'longa' ? 'Goooool! É gol!' : 'Gooool!'
    )
    .replace(/!{2,}/g, '!')
    .replace(/\s+/g, ' ')
    .trim();

  if (supportsVocalBursts) {
    if (profile === 'goalkeeper_save' && !text.includes('<gasp>')) {
      text = text.replace(/\.\.\.\s*/, '... <gasp> ');
    } else if (
      (profile === 'goal' || profile === 'decisive_goal') &&
      !text.includes('<breath>')
    ) {
      if (text.includes('...')) {
        text = text.replace(/\.\.\.\s*/, '... <breath> ');
      } else {
        text = `<breath> ${text}`;
      }
    }
  }

  return text;
}

/**
 * Fator conservador e natural de velocidade para motores offline / fallback.
 */
export function getSpeechPaceFactor(
  profile: NarrationEmotionProfile,
  intensity: IntensityLevel,
  engine: Exclude<ActiveVoiceEngineId, 'idle'>
): number {
  if (engine === 'gemini-flash-tts' || engine === 'gemini-flash-lite-tts') {
    return 1.0;
  }

  if (engine === 'kokoro-local') {
    const intensityDelta =
      intensity === 'explosiva'
        ? 0.03
        : intensity === 'alta'
          ? 0.015
          : intensity === 'baixa'
            ? -0.03
            : 0;

    const baseByProfile: Record<NarrationEmotionProfile, number> = {
      normal: 0.99,
      dangerous_attack: 1.03,
      shot_finish: 1.04,
      goalkeeper_save: 1.02,
      goal: 1.03,
      decisive_goal: 1.04,
      card: 0.97,
      halftime: 0.95,
      match_end: 0.96,
    };

    return Math.min(1.1, Math.max(0.9, baseByProfile[profile] + intensityDelta));
  }

  const intensityBoost =
    intensity === 'explosiva'
      ? 1.04
      : intensity === 'alta'
        ? 1.02
        : intensity === 'baixa'
          ? 0.96
          : 1.0;

  const basePiper: Record<NarrationEmotionProfile, number> = {
    normal: 1.0,
    dangerous_attack: 1.04,
    shot_finish: 1.05,
    goalkeeper_save: 1.04,
    goal: 1.05,
    decisive_goal: 1.06,
    card: 0.96,
    halftime: 0.94,
    match_end: 0.95,
  };

  return Math.min(1.12, Math.max(0.88, basePiper[profile] * intensityBoost));
}

/**
 * Normaliza texto para motores offline (Kokoro, Piper e SpeechSynthesis Android/Navegador).
 */
export function prepareTextForSpeech(
  rawText: string,
  profile: NarrationEmotionProfile,
  dictionary?: PronunciationEntry[]
): string {
  let text = rawText
    .replace(/<[^>]+>/g, ' ')
    .replace(/★/g, '')
    .replace(/(^|[^\d])1º(?=$|[^\p{L}\p{N}])/giu, '$1primeiro')
    .replace(/(^|[^\d])2º(?=$|[^\p{L}\p{N}])/giu, '$1segundo')
    .replace(/(\d+)\s*[xX×]\s*(\d+)/g, '$1 a $2')
    .replace(/\b(\d+)\s*min\b/gi, '$1 minutos')
    .replace(/\bEC\b/g, 'Esporte Clube')
    .replace(/\bAC\b/g, 'Atlético Clube')
    .replace(/\bSC\b/g, 'Sport Club')
    .replace(/\bCR\b/g, 'Clube de Regatas')
    .replace(/\bSE\b/g, 'Sociedade Esportiva');

  text = applyPronunciationDictionary(text, dictionary);

  text = text
    .replace(/g+o{3,}l+!*/gi, 'Gooool!')
    .replace(/!{2,}/g, '!')
    .replace(/\b([A-ZÀ-Ú]{2,})\b/g, (word) => {
      if (word === 'GOL' || word === 'GOOL') return 'gol';
      return word.charAt(0) + word.slice(1).toLowerCase();
    })
    .replace(/\s+/g, ' ')
    .trim();

  if (profile === 'halftime' || profile === 'match_end') {
    text = text.replace(/\s*!+\s*/g, '. ').replace(/\.\s*\./g, '.').trim();
  }

  return text;
}

/**
 * Segmentação em blocos curtos para motores offline locais.
 */
export function segmentNarrationBlocks(
  preparedText: string,
  profile: NarrationEmotionProfile,
  goalCelebrationDuration: GoalCelebrationDuration = 'media'
): Array<{ text: string; pauseAfterMs: number }> {
  const cleaned = preparedText.trim();
  if (!cleaned) return [];

  if (profile === 'goal' || profile === 'decisive_goal') {
    const rawClauses = cleaned.match(/[^.!?…]+(?:[.!?…]|\.\.\.)*\s*/g) ?? [cleaned];
    const normalizedClauses = rawClauses.map((s) => s.trim()).filter(Boolean);

    const blocks: Array<{ text: string; pauseAfterMs: number }> = [];
    for (let i = 0; i < normalizedClauses.length; i++) {
      const clause = normalizedClauses[i];
      const nextClause = normalizedClauses[i + 1] || '';

      if (
        /^É gol[!.…]*$/i.test(clause) &&
        blocks.length > 0 &&
        /É gol/i.test(blocks[blocks.length - 1].text) &&
        blocks[blocks.length - 1].text.length < 36
      ) {
        blocks[blocks.length - 1].text = `${blocks[blocks.length - 1].text} ${clause}`;
        continue;
      }

      const isPreGoal =
        /(olha|preparou|bateu|ajeitou|chute|finaliz|chance|chegou)/i.test(clause) &&
        /É gol/i.test(nextClause);

      let pauseAfterMs = 85;
      if (isPreGoal) {
        pauseAfterMs = goalCelebrationDuration === 'longa' ? 170 : 120;
      } else if (/É gol/i.test(clause)) {
        pauseAfterMs =
          goalCelebrationDuration === 'longa'
            ? 190
            : goalCelebrationDuration === 'curta'
              ? 75
              : 130;
      } else if (i === normalizedClauses.length - 1) {
        pauseAfterMs = 0;
      }

      blocks.push({ text: clause, pauseAfterMs });
    }

    if (blocks.length > 0) {
      blocks[blocks.length - 1].pauseAfterMs = 0;
    }
    return blocks;
  }

  const rawSentences = cleaned.match(/[^.!?;…]+(?:[.!?;…]|\.\.\.)*\s*/g) ?? [cleaned];
  const merged: string[] = [];

  for (const part of rawSentences) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    if (merged.length > 0 && merged[merged.length - 1].length < 24 && trimmed.length < 52) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${trimmed}`;
    } else {
      merged.push(trimmed);
    }
  }

  const pauseMap: Record<NarrationEmotionProfile, number> = {
    normal: 75,
    dangerous_attack: 55,
    shot_finish: 105,
    goalkeeper_save: 75,
    goal: 120,
    decisive_goal: 140,
    card: 100,
    halftime: 145,
    match_end: 130,
  };

  return merged.map((text, idx) => ({
    text,
    pauseAfterMs: idx < merged.length - 1 ? pauseMap[profile] : 0,
  }));
}
