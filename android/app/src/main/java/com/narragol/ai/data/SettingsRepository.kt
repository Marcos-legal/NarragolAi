package com.narragol.ai.data

import android.content.Context
import com.narragol.ai.BuildConfig
import com.narragol.ai.model.CommentaryFrequency
import com.narragol.ai.model.GeminiVoiceName
import com.narragol.ai.model.GoalCelebrationDuration
import com.narragol.ai.model.IntensityLevel
import com.narragol.ai.model.NarratorSettings
import com.narragol.ai.model.NarratorStyle
import com.narragol.ai.model.Team
import com.narragol.ai.model.NarragolDefaults
import com.narragol.ai.model.VoiceEngineMode

/**
 * Persistencia local simples via SharedPreferences para configuracoes e times da base Android.
 */
class SettingsRepository(context: Context) {

    private val prefs = context.applicationContext.getSharedPreferences(
        "narragol_android_prefs_v1",
        Context.MODE_PRIVATE
    )

    fun loadSettings(): NarratorSettings {
        val styleId = prefs.getString("style", NarratorStyle.EMOCIONANTE.id)
        val intensityId = prefs.getString("intensity", IntensityLevel.ALTA.id)
        val engineId = prefs.getString("voiceEngineMode", VoiceEngineMode.AUTO.id)
        val geminiVoiceId = prefs.getString("geminiVoiceName", GeminiVoiceName.CHARON.apiName)
        val freqId = prefs.getString("commentaryFrequency", CommentaryFrequency.MEDIA.id)
        val goalDurId = prefs.getString("goalCelebrationDuration", GoalCelebrationDuration.MEDIA.id)

        val savedUrl = prefs.getString("backendBaseUrl", BuildConfig.DEFAULT_TTS_BACKEND_URL)
            ?.takeIf { it.isNotBlank() }
            ?: BuildConfig.DEFAULT_TTS_BACKEND_URL

        return NarratorSettings(
            style = NarratorStyle.entries.find { it.id == styleId } ?: NarratorStyle.EMOCIONANTE,
            intensity = IntensityLevel.entries.find { it.id == intensityId } ?: IntensityLevel.ALTA,
            rate = prefs.getFloat("rate", 1.0f).coerceIn(0.80f, 1.25f),
            pitch = prefs.getFloat("pitch", 1.0f).coerceIn(0.85f, 1.20f),
            volume = prefs.getFloat("volume", 0.9f).coerceIn(0f, 1f),
            voiceEngineMode = VoiceEngineMode.entries.find { it.id == engineId } ?: VoiceEngineMode.AUTO,
            geminiVoiceName = GeminiVoiceName.entries.find { it.apiName == geminiVoiceId }
                ?: GeminiVoiceName.CHARON,
            allowExternalTts = prefs.getBoolean("allowExternalTts", true),
            allowOfflineFallback = prefs.getBoolean("allowOfflineFallback", true),
            backendBaseUrl = savedUrl,
            commentaryFrequency = CommentaryFrequency.entries.find { it.id == freqId }
                ?: CommentaryFrequency.MEDIA,
            goalCelebrationDuration = GoalCelebrationDuration.entries.find { it.id == goalDurId }
                ?: GoalCelebrationDuration.MEDIA,
            specialGoalCalls = prefs.getBoolean("specialGoalCalls", true),
            starPlayerCalls = prefs.getBoolean("starPlayerCalls", true)
        )
    }

    fun saveSettings(settings: NarratorSettings) {
        prefs.edit()
            .putString("style", settings.style.id)
            .putString("intensity", settings.intensity.id)
            .putString("voiceEngineMode", settings.voiceEngineMode.id)
            .putString("geminiVoiceName", settings.geminiVoiceName.apiName)
            .putString("commentaryFrequency", settings.commentaryFrequency.id)
            .putString("goalCelebrationDuration", settings.goalCelebrationDuration.id)
            .putFloat("rate", settings.rate)
            .putFloat("pitch", settings.pitch)
            .putFloat("volume", settings.volume)
            .putBoolean("allowExternalTts", settings.allowExternalTts)
            .putBoolean("allowOfflineFallback", settings.allowOfflineFallback)
            .putString("backendBaseUrl", settings.backendBaseUrl.trim())
            .putBoolean("specialGoalCalls", settings.specialGoalCalls)
            .putBoolean("starPlayerCalls", settings.starPlayerCalls)
            .apply()
    }

    fun loadTeams(): Pair<Team, Team> {
        val defaults = NarragolDefaults.defaultTeams
        val homeName = prefs.getString("homeTeamName", defaults.first.name)
            ?.takeIf { it.isNotBlank() } ?: defaults.first.name
        val awayName = prefs.getString("awayTeamName", defaults.second.name)
            ?.takeIf { it.isNotBlank() } ?: defaults.second.name
        return Pair(
            defaults.first.copy(name = homeName),
            defaults.second.copy(name = awayName)
        )
    }

    fun saveTeamNames(homeName: String, awayName: String) {
        prefs.edit()
            .putString("homeTeamName", homeName.trim().ifBlank { "Time Mandante" })
            .putString("awayTeamName", awayName.trim().ifBlank { "Time Visitante" })
            .apply()
    }
}
