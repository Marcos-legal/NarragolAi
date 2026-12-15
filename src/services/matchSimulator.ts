import {
  EventSourceMode,
  MatchEvent,
  MatchEventType,
  NarratorSettings,
  Player,
  Team,
} from '../types/narragol';
import { generateNarration } from './narrationEngine';
import { resolveEmotionProfile } from './voiceDirection';

export interface SimulationInput {
  minute: number;
  half: 1 | 2;
  homeTeam: Team;
  awayTeam: Team;
  homeScore: number;
  awayScore: number;
  settings: NarratorSettings;
  forcedType?: MatchEventType;
  forcedTeamId?: 'home' | 'away';
}

export interface SimulationOutput {
  event: MatchEvent;
  scoredTeamId?: 'home' | 'away';
}

function pickRandom<T>(arr: T[]): T | undefined {
  if (arr.length === 0) return undefined;
  return arr[Math.floor(Math.random() * arr.length)];
}

function selectPlayerForEvent(team: Team, eventType: MatchEventType): Player | undefined {
  const players = team.players;
  if (!players || players.length === 0) return undefined;

  if (eventType === 'save') {
    const goalkeepers = players.filter((p) => p.position === 'GOL');
    return pickRandom(goalkeepers) || pickRandom(players);
  }

  const outfield = players.filter((p) => p.position !== 'GOL');
  const pool = outfield.length > 0 ? outfield : players;

  if (eventType === 'goal' || eventType === 'shot') {
    const attackers = pool.filter((p) => p.position === 'ATA' || p.position === 'MEI');
    const starBoostPool = [...attackers, ...attackers.filter((p) => p.isStar)];
    return pickRandom(starBoostPool) || pickRandom(pool);
  }

  if (eventType === 'tackle' || eventType === 'foul' || eventType === 'yellow_card') {
    const defenders = pool.filter((p) => p.position === 'DEF' || p.position === 'MEI');
    return pickRandom(defenders) || pickRandom(pool);
  }

  return pickRandom(pool);
}

function chooseWeightedEventType(enabledEvents: Record<MatchEventType, boolean>): MatchEventType {
  const weighted: Array<{ type: MatchEventType; weight: number }> = [
    { type: 'possession', weight: 20 },
    { type: 'pass', weight: 18 },
    { type: 'tackle', weight: 13 },
    { type: 'shot', weight: 16 },
    { type: 'save', weight: 10 },
    { type: 'corner', weight: 6 },
    { type: 'foul', weight: 6 },
    { type: 'yellow_card', weight: 3 },
    { type: 'red_card', weight: 1 },
    { type: 'substitution', weight: 3 },
    { type: 'goal', weight: 8 },
  ];

  const available = weighted.filter((item) => enabledEvents[item.type]);
  if (available.length === 0) return 'possession';

  const total = available.reduce((acc, item) => acc + item.weight, 0);
  let roll = Math.random() * total;
  for (const item of available) {
    roll -= item.weight;
    if (roll <= 0) return item.type;
  }
  return available[0].type;
}

export function buildMatchEvent(input: SimulationInput): SimulationOutput {
  const {
    minute,
    half,
    homeTeam,
    awayTeam,
    homeScore,
    awayScore,
    settings,
    forcedType,
    forcedTeamId,
  } = input;

  const eventType = forcedType || chooseWeightedEventType(settings.enabledEvents);
  const teamId: 'home' | 'away' =
    forcedTeamId || (Math.random() < 0.52 ? 'home' : 'away');

  const activeTeam = teamId === 'home' ? homeTeam : awayTeam;
  const opposingTeam = teamId === 'home' ? awayTeam : homeTeam;

  let scoredTeamId: 'home' | 'away' | undefined;
  let nextHomeScore = homeScore;
  let nextAwayScore = awayScore;

  if (eventType === 'goal') {
    scoredTeamId = teamId;
    if (teamId === 'home') nextHomeScore += 1;
    else nextAwayScore += 1;
  }

  // Agrupamento inteligente de lances próximos (posse + passe em sequência natural)
  const groupedEvents: MatchEventType[] =
    eventType === 'possession' && Math.random() < 0.65
      ? ['possession', 'pass']
      : [eventType];

  const isDangerousBuildup =
    (eventType === 'possession' || eventType === 'pass') &&
    (Math.random() < 0.4 || minute >= 75);

  const emotionProfile = resolveEmotionProfile({
    type: eventType,
    minute,
    homeScore,
    awayScore,
    scoringTeamId: scoredTeamId,
    isDangerousBuildup,
  });

  let primaryPlayer: Player | undefined;
  let assistPlayerName: string | undefined;
  let secondaryPlayerName: string | undefined;

  if (eventType !== 'match_start' && eventType !== 'halftime' && eventType !== 'match_end') {
    if (eventType === 'save') {
      const defenderTeam = opposingTeam;
      primaryPlayer = selectPlayerForEvent(defenderTeam, 'save');
      secondaryPlayerName = primaryPlayer?.name;
    } else {
      primaryPlayer = selectPlayerForEvent(activeTeam, eventType);

      if (eventType === 'goal' && activeTeam.players.length > 1) {
        const assistPool = activeTeam.players.filter(
          (p) => p.id !== primaryPlayer?.id && p.position !== 'GOL'
        );
        const assist = pickRandom(assistPool);
        assistPlayerName = assist?.name;
      }

      if (eventType === 'substitution' && activeTeam.players.length > 1) {
        const subPool = activeTeam.players.filter((p) => p.id !== primaryPlayer?.id);
        secondaryPlayerName = pickRandom(subPool)?.name;
      }
    }
  }

  const narrationText = generateNarration(
    {
      type: eventType,
      homeTeamName: homeTeam.name,
      awayTeamName: awayTeam.name,
      teamName: activeTeam.name,
      opponentName: opposingTeam.name,
      playerName: eventType === 'save' ? undefined : primaryPlayer?.name,
      playerNumber: eventType === 'save' ? undefined : primaryPlayer?.number,
      playerIsStar: eventType === 'save' ? false : primaryPlayer?.isStar,
      assistPlayerName,
      secondaryPlayerName,
      homeScore: nextHomeScore,
      awayScore: nextAwayScore,
      minute,
      emotionProfile,
      groupedEvents,
    },
    settings
  );

  const source: EventSourceMode = 'simulated_demo';

  const event: MatchEvent = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type: eventType,
    minute,
    half,
    teamId:
      eventType === 'match_start' || eventType === 'halftime' || eventType === 'match_end'
        ? undefined
        : eventType === 'save'
          ? opposingTeam.id
          : activeTeam.id,
    teamName:
      eventType === 'match_start' || eventType === 'halftime' || eventType === 'match_end'
        ? undefined
        : eventType === 'save'
          ? opposingTeam.name
          : activeTeam.name,
    playerId: primaryPlayer?.id,
    playerName: primaryPlayer?.name,
    playerNumber: primaryPlayer?.number,
    playerIsStar: primaryPlayer?.isStar,
    assistPlayerName,
    secondaryPlayerName,
    emotionProfile,
    groupedEventsCount: groupedEvents.length,
    narrationText,
    timestamp: new Date().toISOString(),
    source,
  };

  return { event, scoredTeamId };
}
