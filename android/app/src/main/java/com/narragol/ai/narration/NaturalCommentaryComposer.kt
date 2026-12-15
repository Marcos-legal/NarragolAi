package com.narragol.ai.narration

import com.narragol.ai.model.GoalCelebrationDuration
import com.narragol.ai.model.IntensityLevel
import com.narragol.ai.model.MatchEventType
import com.narragol.ai.model.NarrationEmotionProfile
import com.narragol.ai.model.NarratorSettings
import com.narragol.ai.model.NarratorStyle
import kotlin.random.Random

data class NarrationContext(
    val type: MatchEventType,
    val homeTeamName: String,
    val awayTeamName: String,
    val teamName: String? = null,
    val opponentName: String? = null,
    val playerName: String? = null,
    val playerNumber: Int? = null,
    val playerIsStar: Boolean = false,
    val assistPlayerName: String? = null,
    val secondaryPlayerName: String? = null,
    val homeScore: Int,
    val awayScore: Int,
    val minute: Int,
    val emotionProfile: NarrationEmotionProfile = NarrationEmotionProfile.NORMAL,
    val groupedEvents: List<MatchEventType> = emptyList()
)

/**
 * Porte conceitual de src/services/naturalCommentaryComposer.ts.
 * Inclui filtro anti-OCR para nomes de jogadores e rotacao sem repeticoes imediatas.
 */
class NaturalCommentaryComposer {

    private val recentSignatures = ArrayDeque<String>()
    private var lastTeamName: String? = null
    private var lastEventType: MatchEventType? = null
    private var buildupStreak: Int = 0

    companion object {
        private val LETTERS_REGEX = Regex("[a-zA-ZÀ-ÿ]{2,}")
        private val FORBIDDEN_SYMBOLS_REGEX = Regex("[{}\\[\\]<>@#\$%^*_=+\\\\|/]")
        private val DIGITS_ONLY_REGEX = Regex("^\\d+$")

        fun isReliablePlayerName(name: String?): Boolean {
            if (name.isNullOrBlank()) return false
            val trimmed = name.trim()
            if (trimmed.length !in 2..36) return false
            if (!LETTERS_REGEX.containsMatchIn(trimmed)) return false
            if (FORBIDDEN_SYMBOLS_REGEX.containsMatchIn(trimmed)) return false
            if (DIGITS_ONLY_REGEX.matches(trimmed)) return false
            return true
        }
    }

    fun resetContext() {
        recentSignatures.clear()
        lastTeamName = null
        lastEventType = null
        buildupStreak = 0
    }

    private fun pickFresh(options: List<String>): String {
        val fresh = options.filter { it !in recentSignatures }
        val pool = if (fresh.isNotEmpty()) fresh else options
        val chosen = pool[Random.nextInt(pool.size)]
        recentSignatures.addLast(chosen)
        if (recentSignatures.size > 24) {
            recentSignatures.removeFirst()
        }
        return chosen
    }

    private fun safePlayer(name: String?, fallback: String): String {
        return if (isReliablePlayerName(name)) name!!.trim() else fallback
    }

    private fun actorWithShirt(ctx: NarrationContext, fallback: String): Pair<String, String> {
        if (isReliablePlayerName(ctx.playerName)) {
            val clean = ctx.playerName!!.trim()
            val num = ctx.playerNumber
            val full = if (num != null && num in 1..99) "$clean, camisa $num" else clean
            return clean to full
        }
        val num = ctx.playerNumber
        if (num != null && num in 1..99) {
            val shirt = "o camisa $num"
            return shirt to shirt
        }
        return fallback to fallback
    }

    private fun buildScoreClause(ctx: NarrationContext): String {
        return if (ctx.homeScore == ctx.awayScore) {
            "Tudo igual agora, ${ctx.homeTeamName} ${ctx.homeScore}, ${ctx.awayTeamName} ${ctx.awayScore}."
        } else {
            "Placar atualizado: ${ctx.homeTeamName} ${ctx.homeScore}, ${ctx.awayTeamName} ${ctx.awayScore}."
        }
    }

    private fun buildGoalCalls(
        duration: GoalCelebrationDuration,
        isDecisive: Boolean,
        team: String,
        scorer: String
    ): List<String> {
        if (isDecisive) {
            return when (duration) {
                GoalCelebrationDuration.CURTA -> listOf(
                    "Olha a batida de $scorer... E gol! E gol do $team na reta final!",
                    "Soltou o pe $scorer... E gol! Que momento decisivo para o $team!"
                )
                GoalCelebrationDuration.LONGA -> listOf(
                    "Olha a chance clara... bateu $scorer... E gol! E gol! E gol! Que explosao do $team nos minutos finais! Que momento da partida!",
                    "Ajeitou na entrada da area... finalizou $scorer... E gol! E gol! E gol! Uma virada de roteiro incrivel para o $team!"
                )
                GoalCelebrationDuration.MEDIA -> listOf(
                    "Olha a batida de $scorer... E gol! E gol! E gol do $team no apagar das luzes!",
                    "Na hora decisiva... bateu $scorer... E gol! E gol! O $team explode em campo!"
                )
            }
        }

        return when (duration) {
            GoalCelebrationDuration.CURTA -> listOf(
                "Olha a finalizacao de $scorer... E gol! E gol do $team!",
                "Bateu firme $scorer... E gol! Esta la dentro para o $team!"
            )
            GoalCelebrationDuration.LONGA -> listOf(
                "Ajeitou, bateu $scorer... E gol! E gol! E gol! Uma finalizacao incrivel para o $team! Que momento da partida!",
                "Chegou inteiro $scorer... soltou a bomba... E gol! E gol! E gol! Bola no fundo da rede para alegria do $team!"
            )
            GoalCelebrationDuration.MEDIA -> listOf(
                "Olha o chute de $scorer... E gol! E gol! E gol! Bela finalizacao para o $team!",
                "Limpou a marcacao $scorer, bateu... E gol! E gol! Esta na rede pelo $team!",
                "Bateu com categoria $scorer... E gol! E gol! Uma pintura para o $team!"
            )
        }
    }

    private fun styleTransition(style: NarratorStyle, intensity: IntensityLevel): String {
        if (intensity == IntensityLevel.BAIXA) return ""
        val list = when (style) {
            NarratorStyle.EMOCIONANTE -> listOf("", "Atencao no lance.", "Olha so.")
            NarratorStyle.PROFISSIONAL -> listOf("", "Boa leitura de jogo.", "")
            NarratorStyle.VIBRANTE -> listOf("", "Vai para cima.", "Olha o ritmo do jogo.")
            NarratorStyle.DESCONTRAIDO -> listOf("", "Olha ele por ali.", "")
            NarratorStyle.RADIO -> listOf("", "Bola viva em campo.", "")
        }
        return list[Random.nextInt(list.size)]
    }

    fun compose(ctx: NarrationContext, settings: NarratorSettings): String {
        val team = ctx.teamName ?: ctx.homeTeamName
        val opponent = ctx.opponentName ?: ctx.awayTeamName
        val (shortName, fullName) = actorWithShirt(ctx, "o jogador do $team")
        val keeper = safePlayer(ctx.secondaryPlayerName, "o goleiro do $opponent")
        val profile = ctx.emotionProfile
        val isGrouped = ctx.groupedEvents.size > 1

        val starClause = if (
            settings.starPlayerCalls &&
            ctx.playerIsStar &&
            isReliablePlayerName(ctx.playerName)
        ) {
            " $shortName assume o protagonismo."
        } else {
            ""
        }

        val lateContext = if (
            ctx.minute >= 80 &&
            ctx.type != MatchEventType.HALFTIME &&
            ctx.type != MatchEventType.MATCH_END
        ) {
            " Reta final de jogo, cada posse pesa."
        } else {
            ""
        }

        val continuingSameTeam = lastTeamName == team && (
            lastEventType == MatchEventType.POSSESSION ||
                lastEventType == MatchEventType.PASS ||
                lastEventType == MatchEventType.TACKLE ||
                lastEventType == MatchEventType.CORNER
            )

        val composedText = when (ctx.type) {
            MatchEventType.MATCH_START -> {
                resetContext()
                val options = when (settings.style) {
                    NarratorStyle.EMOCIONANTE -> listOf(
                        "Apita o arbitro. Bola rolando para ${ctx.homeTeamName} e ${ctx.awayTeamName}.",
                        "Comeca a partida. ${ctx.homeTeamName} e ${ctx.awayTeamName} ja estao em campo."
                    )
                    NarratorStyle.PROFISSIONAL -> listOf(
                        "Comeca o jogo entre ${ctx.homeTeamName} e ${ctx.awayTeamName}. Acompanhe cada lance.",
                        "Bola em jogo para ${ctx.homeTeamName} contra ${ctx.awayTeamName}."
                    )
                    NarratorStyle.VIBRANTE -> listOf(
                        "Autoriza o arbitro. Ja joga ${ctx.homeTeamName} contra ${ctx.awayTeamName}.",
                        "Tudo pronto em campo. Bola rolando para ${ctx.homeTeamName} e ${ctx.awayTeamName}."
                    )
                    NarratorStyle.DESCONTRAIDO -> listOf(
                        "Tudo certo por aqui. Comecou ${ctx.homeTeamName} e ${ctx.awayTeamName}.",
                        "Partiu futebol. ${ctx.homeTeamName} e ${ctx.awayTeamName} ja se enfrentam."
                    )
                    NarratorStyle.RADIO -> listOf(
                        "Apita o arbitro no centro do gramado. Bola rolando para ${ctx.homeTeamName} e ${ctx.awayTeamName}.",
                        "Primeiro tempo em andamento entre ${ctx.homeTeamName} e ${ctx.awayTeamName}."
                    )
                }
                pickFresh(options)
            }

            MatchEventType.POSSESSION -> {
                val base = when {
                    profile == NarrationEmotionProfile.DANGEROUS_ATTACK ||
                        (continuingSameTeam && buildupStreak >= 2) -> pickFresh(
                        listOf(
                            "Recebeu, dominou e partiu pra cima o $team. $shortName acelera perto da area.$lateContext",
                            "Cresce o $team no ataque. $shortName encontra brecha na marcacao do $opponent.",
                            "Continua pressionando o $team. A defesa do $opponent recua para fechar o corredor."
                        )
                    )
                    isGrouped -> pickFresh(
                        listOf(
                            "Vai trabalhando a equipe do $team pelo meio, encontra espaco com $shortName pela direita.",
                            "Boa troca de passes. O $team avanca pelo meio e procura espaco na defesa.",
                            "Sai jogando com calma o $team. $fullName gira o jogo e busca saida pela ponta."
                        )
                    )
                    else -> pickFresh(
                        listOf(
                            "Boa troca de passes do $team. O time avanca pelo meio e procura espaco.",
                            "Gira a bola com paciencia o $team. $fullName segura a posse no setor ofensivo.",
                            "$team valoriza a bola no meio-campo, tentando atrair a marcacao do $opponent."
                        )
                    )
                }
                "$base$starClause".trim()
            }

            MatchEventType.PASS -> {
                val lead = styleTransition(settings.style, settings.intensity)
                val core = if (profile == NarrationEmotionProfile.DANGEROUS_ATTACK || continuingSameTeam) {
                    pickFresh(
                        listOf(
                            "Recebeu na frente $shortName, dominou e partiu pra cima da marcacao do $opponent.",
                            "Passe em profundidade de $shortName. Tem espaco aberto no ataque do $team.",
                            "Que enfiada de bola de $fullName. Deixou a linha defensiva do $opponent para tras."
                        )
                    )
                } else {
                    pickFresh(
                        listOf(
                            "Toque curto de $shortName. O $team mantem a posse e ganha terreno.",
                            "Boa bola esticada por $fullName para o companheiro livre.",
                            "$shortName encontra o passe por dentro e coloca o $team no campo de ataque."
                        )
                    )
                }
                val prefix = if (lead.isNotEmpty()) "$lead " else ""
                "$prefix$core$starClause".trim()
            }

            MatchEventType.TACKLE -> pickFresh(
                listOf(
                    "Chegou firme $fullName na marcacao. Desarme limpo para recuperar a bola ao $team.",
                    "Corte preciso de $shortName. Travou a jogada do $opponent na hora certa.",
                    "Bela leitura defensiva de $shortName, tomando a frente e retomando a posse."
                )
            )

            MatchEventType.SHOT -> {
                val lead = if (continuingSameTeam) "Olha o chute..." else styleTransition(settings.style, settings.intensity)
                val core = pickFresh(
                    listOf(
                        "Preparou $shortName, bateu... passou tirando tinta da trave!",
                        "$fullName ajeitou o corpo e arriscou de fora da area. Muito perto do gol.",
                        "Limpou a marcacao $shortName... finalizou forte! Faltou muito pouco para entrar.",
                        "Bateu de primeira $shortName... a bola subiu um pouco e saiu pela linha de fundo."
                    )
                )
                val prefix = if (lead.isNotEmpty()) "$lead " else ""
                "$prefix$core$starClause".trim()
            }

            MatchEventType.SAVE -> pickFresh(
                listOf(
                    "Olha a oportunidade! Preparou, bateu... Que defesa espetacular de $keeper!",
                    "Espalmou $keeper no cantinho! Salvou o $opponent em um lance a queima-roupa!",
                    "Bateu forte o ataque do $team... $keeper voou na bola para evitar o gol!",
                    "Reflexo incrivel de $keeper! Segurou firme no momento mais dificil do lance."
                )
            )

            MatchEventType.CORNER -> pickFresh(
                listOf(
                    "Escanteio para o $team. Vai subir a defesa inteira para a cobranca na area.",
                    "Cortou pela linha de fundo o $opponent. Boa oportunidade na bola parada para o $team.",
                    "$shortName ja se prepara para bater o escanteio. Atencao na area do $opponent."
                )
            )

            MatchEventType.FOUL -> pickFresh(
                listOf(
                    "Falta marcada para o $opponent. $shortName chegou atrasado na disputa.",
                    "O arbitro para o jogo e assinala falta apos chegada mais forte de $shortName.",
                    "Parou com falta o $team. O $opponent ja se organiza para a cobranca."
                )
            )

            MatchEventType.YELLOW_CARD -> pickFresh(
                listOf(
                    "Cartao amarelo para $fullName. O arbitro adverte pela entrada mais dura.",
                    "Fica pendurado $shortName. Cartao amarelo mostrado apos a falta no meio."
                )
            )

            MatchEventType.RED_CARD -> pickFresh(
                listOf(
                    "Cartao vermelho para $fullName! O $team fica com um jogador a menos a partir de agora.",
                    "Expulso $shortName! O lance muda completamente o cenario da partida para o $team."
                )
            )

            MatchEventType.SUBSTITUTION -> {
                val leaving = safePlayer(ctx.secondaryPlayerName, "o companheiro")
                if (isReliablePlayerName(ctx.playerName)) {
                    "Mudanca no $team: sai $leaving e entra ${ctx.playerName!!.trim()} para renovar o folego."
                } else {
                    "Mexida no banco do $team, buscando mais energia em campo."
                }
            }

            MatchEventType.GOAL -> {
                val isDecisive = profile == NarrationEmotionProfile.DECISIVE_GOAL
                val scorerName = safePlayer(ctx.playerName, "o ataque do $team")
                val assistClause = if (isReliablePlayerName(ctx.assistPlayerName)) {
                    " Belo passe de ${ctx.assistPlayerName!!.trim()} na origem da jogada."
                } else {
                    ""
                }
                val starGoalClause = if (
                    settings.starPlayerCalls &&
                    ctx.playerIsStar &&
                    isReliablePlayerName(ctx.playerName)
                ) {
                    " Mais uma grande jogada de $scorerName."
                } else {
                    ""
                }
                val scoreClause = " ${buildScoreClause(ctx)}"

                if (!settings.specialGoalCalls) {
                    val scorerLine = if (isReliablePlayerName(ctx.playerName)) {
                        "Finalizacao de $scorerName."
                    } else {
                        ""
                    }
                    "Gol do $team. $scorerLine$assistClause$scoreClause".trim()
                } else {
                    val calls = buildGoalCalls(settings.goalCelebrationDuration, isDecisive, team, scorerName)
                    val mainCall = pickFresh(calls)
                    "$mainCall$assistClause$starGoalClause$scoreClause".trim()
                }
            }

            MatchEventType.HALFTIME -> {
                if (ctx.homeScore == ctx.awayScore) {
                    "Fim do primeiro tempo. Tudo igual no intervalo: ${ctx.homeTeamName} ${ctx.homeScore}, ${ctx.awayTeamName} ${ctx.awayScore}."
                } else {
                    val leader = if (ctx.homeScore > ctx.awayScore) ctx.homeTeamName else ctx.awayTeamName
                    "Fim do primeiro tempo. O $leader vai levando a melhor: ${ctx.homeTeamName} ${ctx.homeScore}, ${ctx.awayTeamName} ${ctx.awayScore}."
                }
            }

            MatchEventType.MATCH_END -> {
                if (ctx.homeScore == ctx.awayScore) {
                    "Apita o arbitro pela ultima vez. Fim de jogo e empate no placar: ${ctx.homeTeamName} ${ctx.homeScore}, ${ctx.awayTeamName} ${ctx.awayScore}."
                } else {
                    val winner = if (ctx.homeScore > ctx.awayScore) ctx.homeTeamName else ctx.awayTeamName
                    "Apita o arbitro! Fim de partida e vitoria do $winner. Placar final: ${ctx.homeTeamName} ${ctx.homeScore}, ${ctx.awayTeamName} ${ctx.awayScore}."
                }
            }
        }

        buildupStreak = if (
            ctx.type == MatchEventType.POSSESSION ||
            ctx.type == MatchEventType.PASS ||
            ctx.type == MatchEventType.TACKLE
        ) {
            if (lastTeamName == team) buildupStreak + 1 else 1
        } else {
            0
        }
        lastTeamName = team
        lastEventType = ctx.type

        return composedText
    }
}
