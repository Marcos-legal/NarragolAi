import {
  GoalCelebrationDuration,
  IntensityLevel,
  MatchEventType,
  NarrationEmotionProfile,
  NarratorSettings,
  NarratorStyle,
} from '../types/narragol';

export interface NarrationContext {
  type: MatchEventType;
  homeTeamName: string;
  awayTeamName: string;
  teamName?: string;
  opponentName?: string;
  playerName?: string;
  playerNumber?: number;
  playerIsStar?: boolean;
  assistPlayerName?: string;
  secondaryPlayerName?: string;
  homeScore: number;
  awayScore: number;
  minute: number;
  emotionProfile?: NarrationEmotionProfile;
  groupedEvents?: MatchEventType[];
}

/**
 * Garante que o nome do jogador só seja narrado quando estiver bem formado e legível,
 * evitando leitura truncada ou estranha de siglas/caracteres inválidos vindos de OCR ou cadastro.
 */
export function isReliablePlayerName(name?: string): boolean {
  if (!name) return false;
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 36) return false;
  if (!/[a-zA-ZÀ-ÿ]{2,}/.test(trimmed)) return false;
  if (/[{}[\]<>@#$%^*_=+\\|/]/.test(trimmed)) return false;
  if (/^\d+$/.test(trimmed)) return false;
  return true;
}

class NaturalCommentaryComposer {
  private recentSignatures: string[] = [];
  private lastTeamName: string | null = null;
  private lastEventType: MatchEventType | null = null;
  private buildupStreak = 0;

  public resetContext(): void {
    this.recentSignatures = [];
    this.lastTeamName = null;
    this.lastEventType = null;
    this.buildupStreak = 0;
  }

  private pickFresh(options: string[]): string {
    const fresh = options.filter((opt) => !this.recentSignatures.includes(opt));
    const pool = fresh.length > 0 ? fresh : options;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    this.recentSignatures.push(chosen);
    if (this.recentSignatures.length > 24) {
      this.recentSignatures.shift();
    }
    return chosen;
  }

  private safePlayer(name?: string, fallback?: string): string {
    if (isReliablePlayerName(name)) {
      return name!.trim();
    }
    return fallback || 'o atacante';
  }

  private actorWithShirt(
    ctx: NarrationContext,
    fallback: string
  ): { shortName: string; fullName: string } {
    if (isReliablePlayerName(ctx.playerName)) {
      const clean = ctx.playerName!.trim();
      const full =
        ctx.playerNumber && ctx.playerNumber > 0 && ctx.playerNumber <= 99
          ? `${clean}, camisa ${ctx.playerNumber}`
          : clean;
      return { shortName: clean, fullName: full };
    }
    if (ctx.playerNumber && ctx.playerNumber > 0 && ctx.playerNumber <= 99) {
      const shirt = `o camisa ${ctx.playerNumber}`;
      return { shortName: shirt, fullName: shirt };
    }
    return { shortName: fallback, fullName: fallback };
  }

  private buildScoreClause(ctx: NarrationContext): string {
    const { homeTeamName, awayTeamName, homeScore, awayScore } = ctx;
    if (homeScore === awayScore) {
      return `Tudo igual agora, ${homeTeamName} ${homeScore}, ${awayTeamName} ${awayScore}.`;
    }
    return `Placar atualizado: ${homeTeamName} ${homeScore}, ${awayTeamName} ${awayScore}.`;
  }

  private buildGoalCalls(
    duration: GoalCelebrationDuration,
    isDecisive: boolean,
    team: string,
    scorer: string
  ): string[] {
    if (isDecisive) {
      if (duration === 'curta') {
        return [
          `Olha a batida de ${scorer}... É gol! É gol do ${team} na reta final!`,
          `Soltou o pé ${scorer}... É gol! Que momento decisivo para o ${team}!`,
        ];
      }
      if (duration === 'longa') {
        return [
          `Olha a chance clara... bateu ${scorer}... É gol! É gol! É gol! Que explosão do ${team} nos minutos finais! Que momento da partida!`,
          `Ajeitou na entrada da área... finalizou ${scorer}... É gol! É gol! É gol! Uma virada de roteiro incrível para o ${team}!`,
        ];
      }
      return [
        `Olha a batida de ${scorer}... É gol! É gol! É gol do ${team} no apagar das luzes!`,
        `Na hora decisiva... bateu ${scorer}... É gol! É gol! O ${team} explode em campo!`,
      ];
    }

    if (duration === 'curta') {
      return [
        `Olha a finalização de ${scorer}... É gol! É gol do ${team}!`,
        `Bateu firme ${scorer}... É gol! Está lá dentro para o ${team}!`,
      ];
    }

    if (duration === 'longa') {
      return [
        `Ajeitou, bateu ${scorer}... É gol! É gol! É gol! Uma finalização incrível para o ${team}! Que momento da partida!`,
        `Chegou inteiro ${scorer}... soltou a bomba... É gol! É gol! É gol! Bola no fundo da rede para alegria do ${team}!`,
      ];
    }

    return [
      `Olha o chute de ${scorer}... É gol! É gol! É gol! Bela finalização para o ${team}!`,
      `Limpou a marcação ${scorer}, bateu... É gol! É gol! Está na rede pelo ${team}!`,
      `Bateu com categoria ${scorer}... É gol! É gol! Uma pintura para o ${team}!`,
    ];
  }

  private styleTransition(style: NarratorStyle, intensity: IntensityLevel): string {
    if (intensity === 'baixa') return '';
    const map: Record<NarratorStyle, string[]> = {
      emocionante: ['', 'Atenção no lance.', 'Olha só.'],
      profissional: ['', 'Boa leitura de jogo.', ''],
      vibrante: ['', 'Vai para cima.', 'Olha o ritmo do jogo.'],
      descontraido: ['', 'Olha ele por ali.', ''],
      radio: ['', 'Bola viva em campo.', ''],
    };
    const list = map[style];
    return list[Math.floor(Math.random() * list.length)];
  }

  public compose(ctx: NarrationContext, settings: NarratorSettings): string {
    const {
      style,
      intensity,
      specialGoalCalls,
      starPlayerCalls,
      goalCelebrationDuration,
    } = settings;

    const team = ctx.teamName || ctx.homeTeamName;
    const opponent = ctx.opponentName || ctx.awayTeamName;
    const { shortName, fullName } = this.actorWithShirt(ctx, `o jogador do ${team}`);
    const keeper = this.safePlayer(ctx.secondaryPlayerName, `o goleiro do ${opponent}`);
    const profile = ctx.emotionProfile || 'normal';
    const isGrouped = Boolean(ctx.groupedEvents && ctx.groupedEvents.length > 1);

    const starClause =
      starPlayerCalls && ctx.playerIsStar && isReliablePlayerName(ctx.playerName)
        ? ` ${shortName} assume o protagonismo.`
        : '';

    const lateContext =
      ctx.minute >= 80 && ctx.type !== 'halftime' && ctx.type !== 'match_end'
        ? ' Reta final de jogo, cada posse pesa.'
        : '';

    const continuingSameTeam = Boolean(
      team &&
        this.lastTeamName === team &&
        (this.lastEventType === 'possession' ||
          this.lastEventType === 'pass' ||
          this.lastEventType === 'tackle' ||
          this.lastEventType === 'corner')
    );

    let composedText = '';

    switch (ctx.type) {
      case 'match_start': {
        this.resetContext();
        const templates: Record<NarratorStyle, string[]> = {
          emocionante: [
            `Apita o árbitro. Bola rolando para ${ctx.homeTeamName} e ${ctx.awayTeamName}.`,
            `Começa a partida. ${ctx.homeTeamName} e ${ctx.awayTeamName} já estão em campo.`,
          ],
          profissional: [
            `Começa o jogo entre ${ctx.homeTeamName} e ${ctx.awayTeamName}. Acompanhe cada lance.`,
            `Bola em jogo para ${ctx.homeTeamName} contra ${ctx.awayTeamName}.`,
          ],
          vibrante: [
            `Autoriza o árbitro. Já joga ${ctx.homeTeamName} contra ${ctx.awayTeamName}.`,
            `Tudo pronto em campo. Bola rolando para ${ctx.homeTeamName} e ${ctx.awayTeamName}.`,
          ],
          descontraido: [
            `Tudo certo por aqui. Começou ${ctx.homeTeamName} e ${ctx.awayTeamName}.`,
            `Partiu futebol. ${ctx.homeTeamName} e ${ctx.awayTeamName} já se enfrentam.`,
          ],
          radio: [
            `Apita o árbitro no centro do gramado. Bola rolando para ${ctx.homeTeamName} e ${ctx.awayTeamName}.`,
            `Primeiro tempo em andamento entre ${ctx.homeTeamName} e ${ctx.awayTeamName}.`,
          ],
        };
        composedText = this.pickFresh(templates[style]);
        break;
      }

      case 'possession': {
        if (profile === 'dangerous_attack' || (continuingSameTeam && this.buildupStreak >= 2)) {
          composedText = `${this.pickFresh([
            `Recebeu, dominou e partiu pra cima o ${team}. ${shortName} acelera perto da área.${lateContext}`,
            `Cresce o ${team} no ataque. ${shortName} encontra brecha na marcação do ${opponent}.`,
            `Continua pressionando o ${team}. A defesa do ${opponent} recua para fechar o corredor.`,
          ])}${starClause}`.trim();
          break;
        }

        if (isGrouped) {
          composedText = `${this.pickFresh([
            `Vai trabalhando a equipe do ${team} pelo meio, encontra espaço com ${shortName} pela direita.`,
            `Boa troca de passes. O ${team} avança pelo meio e procura espaço na defesa.`,
            `Sai jogando com calma o ${team}. ${fullName} gira o jogo e busca saída pela ponta.`,
          ])}${starClause}`.trim();
          break;
        }

        composedText = `${this.pickFresh([
          `Boa troca de passes do ${team}. O time avança pelo meio e procura espaço.`,
          `Gira a bola com paciência o ${team}. ${fullName} segura a posse no setor ofensivo.`,
          `${team} valoriza a bola no meio-campo, tentando atrair a marcação do ${opponent}.`,
        ])}${starClause}`.trim();
        break;
      }

      case 'pass': {
        const lead = this.styleTransition(style, intensity);
        if (profile === 'dangerous_attack' || continuingSameTeam) {
          const core = this.pickFresh([
            `Recebeu na frente ${shortName}, dominou e partiu pra cima da marcação do ${opponent}.`,
            `Passe em profundidade de ${shortName}. Tem espaço aberto no ataque do ${team}.`,
            `Que enfiada de bola de ${fullName}. Deixou a linha defensiva do ${opponent} para trás.`,
          ]);
          composedText = `${lead ? `${lead} ` : ''}${core}${starClause}`.trim();
          break;
        }

        const core = this.pickFresh([
          `Toque curto de ${shortName}. O ${team} mantém a posse e ganha terreno.`,
          `Boa bola esticada por ${fullName} para o companheiro livre.`,
          `${shortName} encontra o passe por dentro e coloca o ${team} no campo de ataque.`,
        ]);
        composedText = `${lead ? `${lead} ` : ''}${core}${starClause}`.trim();
        break;
      }

      case 'tackle': {
        composedText = this.pickFresh([
          `Chegou firme ${fullName} na marcação. Desarme limpo para recuperar a bola ao ${team}.`,
          `Corte preciso de ${shortName}. Travou a jogada do ${opponent} na hora certa.`,
          `Bela leitura defensiva de ${shortName}, tomando a frente e retomando a posse.`,
        ]);
        break;
      }

      case 'shot': {
        const lead = continuingSameTeam ? 'Olha o chute...' : this.styleTransition(style, intensity);
        const core = this.pickFresh([
          `Preparou ${shortName}, bateu... passou tirando tinta da trave!`,
          `${fullName} ajeitou o corpo e arriscou de fora da área. Muito perto do gol.`,
          `Limpou a marcação ${shortName}... finalizou forte! Faltou muito pouco para entrar.`,
          `Bateu de primeira ${shortName}... a bola subiu um pouco e saiu pela linha de fundo.`,
        ]);
        composedText = `${lead ? `${lead} ` : ''}${core}${starClause}`.trim();
        break;
      }

      case 'save': {
        composedText = this.pickFresh([
          `Olha a oportunidade! Preparou, bateu... Que defesa espetacular de ${keeper}!`,
          `Espalmou ${keeper} no cantinho! Salvou o ${opponent} em um lance à queima-roupa!`,
          `Bateu forte o ataque do ${team}... ${keeper} voou na bola para evitar o gol!`,
          `Reflexo incrível de ${keeper}! Segurou firme no momento mais difícil do lance.`,
        ]);
        break;
      }

      case 'corner': {
        composedText = this.pickFresh([
          `Escanteio para o ${team}. Vai subir a defesa inteira para a cobrança na área.`,
          `Cortou pela linha de fundo o ${opponent}. Boa oportunidade na bola parada para o ${team}.`,
          `${shortName} já se prepara para bater o escanteio. Atenção na área do ${opponent}.`,
        ]);
        break;
      }

      case 'foul': {
        composedText = this.pickFresh([
          `Falta marcada para o ${opponent}. ${shortName} chegou atrasado na disputa.`,
          `O árbitro para o jogo e assinala falta após chegada mais forte de ${shortName}.`,
          `Parou com falta o ${team}. O ${opponent} já se organiza para a cobrança.`,
        ]);
        break;
      }

      case 'yellow_card': {
        composedText = this.pickFresh([
          `Cartão amarelo para ${fullName}. O árbitro adverte pela entrada mais dura.`,
          `Fica pendurado ${shortName}. Cartão amarelo mostrado após a falta no meio.`,
        ]);
        break;
      }

      case 'red_card': {
        composedText = this.pickFresh([
          `Cartão vermelho para ${fullName}! O ${team} fica com um jogador a menos a partir de agora.`,
          `Expulso ${shortName}! O lance muda completamente o cenário da partida para o ${team}.`,
        ]);
        break;
      }

      case 'substitution': {
        const leaving = isReliablePlayerName(ctx.secondaryPlayerName)
          ? ctx.secondaryPlayerName!.trim()
          : 'o companheiro';
        if (isReliablePlayerName(ctx.playerName)) {
          composedText = `Mudança no ${team}: sai ${leaving} e entra ${ctx.playerName!.trim()} para renovar o fôlego.`;
        } else {
          composedText = `Mexida no banco do ${team}, buscando mais energia em campo.`;
        }
        break;
      }

      case 'goal': {
        const isDecisive = profile === 'decisive_goal';
        const scorerName = isReliablePlayerName(ctx.playerName)
          ? ctx.playerName!.trim()
          : `o ataque do ${team}`;
        const assistClause = isReliablePlayerName(ctx.assistPlayerName)
          ? ` Belo passe de ${ctx.assistPlayerName!.trim()} na origem da jogada.`
          : '';
        const starGoalClause =
          starPlayerCalls && ctx.playerIsStar && isReliablePlayerName(ctx.playerName)
            ? ` Mais uma grande jogada de ${scorerName}.`
            : '';
        const scoreClause = ` ${this.buildScoreClause(ctx)}`;

        if (!specialGoalCalls) {
          composedText = `Gol do ${team}. ${
            isReliablePlayerName(ctx.playerName) ? `Finalização de ${scorerName}.` : ''
          }${assistClause}${scoreClause}`.trim();
          break;
        }

        const calls = this.buildGoalCalls(goalCelebrationDuration, isDecisive, team, scorerName);
        const mainCall = this.pickFresh(calls);
        composedText = `${mainCall}${assistClause}${starGoalClause}${scoreClause}`.trim();
        break;
      }

      case 'halftime': {
        if (ctx.homeScore === ctx.awayScore) {
          composedText = `Fim do primeiro tempo. Tudo igual no intervalo: ${ctx.homeTeamName} ${ctx.homeScore}, ${ctx.awayTeamName} ${ctx.awayScore}.`;
        } else {
          const leader = ctx.homeScore > ctx.awayScore ? ctx.homeTeamName : ctx.awayTeamName;
          composedText = `Fim do primeiro tempo. O ${leader} vai levando a melhor: ${ctx.homeTeamName} ${ctx.homeScore}, ${ctx.awayTeamName} ${ctx.awayScore}.`;
        }
        break;
      }

      case 'match_end': {
        if (ctx.homeScore === ctx.awayScore) {
          composedText = `Apita o árbitro pela última vez. Fim de jogo e empate no placar: ${ctx.homeTeamName} ${ctx.homeScore}, ${ctx.awayTeamName} ${ctx.awayScore}.`;
        } else {
          const winner = ctx.homeScore > ctx.awayScore ? ctx.homeTeamName : ctx.awayTeamName;
          composedText = `Apita o árbitro! Fim de partida e vitória do ${winner}. Placar final: ${ctx.homeTeamName} ${ctx.homeScore}, ${ctx.awayTeamName} ${ctx.awayScore}.`;
        }
        break;
      }
    }

    if (ctx.type === 'possession' || ctx.type === 'pass' || ctx.type === 'tackle') {
      this.buildupStreak = this.lastTeamName === team ? this.buildupStreak + 1 : 1;
    } else {
      this.buildupStreak = 0;
    }
    this.lastTeamName = team;
    this.lastEventType = ctx.type;

    return composedText;
  }
}

export const naturalCommentaryComposer = new NaturalCommentaryComposer();
