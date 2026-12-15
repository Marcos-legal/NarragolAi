import React from 'react';
import {
  Smartphone,
  ShieldCheck,
  Eye,
  Volume2,
  Layers,
  AlertCircle,
  Lock,
  Cloud,
} from 'lucide-react';
import { getWebRuntimeCapabilities } from '../services/androidBridgeContract';

export const AndroidArchitectureView: React.FC = () => {
  const caps = getWebRuntimeCapabilities();

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-extrabold text-white">
          Arquitetura HumanVoiceEngine & Integração Android (Kotlin + Backend Seguro)
        </h2>
        <p className="text-xs text-zinc-400">
          Visão técnica da integração oficial Gemini 3.8 TTS via servidor seguro e da camada nativa Android.
        </p>
      </div>

      {/* Aviso explícito e honesto */}
      <div className="rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 text-xs text-amber-200">
        <div className="mb-1.5 flex items-center gap-2 font-black text-amber-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          Estado Atual neste Ambiente (Web / Node.js) vs Aparelho Android Real
        </div>
        <p className="leading-relaxed">
          Esta aplicação Web executa o <strong>HumanVoiceEngine</strong> completo com rotas seguras
          em Node/Express (<code>/api/tts/stream</code> e <code>/api/tts/synthesize</code>) usando o SDK
          oficial <code>@google/genai</code> (<code>v1beta</code>, modelos{' '}
          <code>gemini-3.8-flash-tts</code> e <code>gemini-3.8-flash-lite-tts</code>) com fallback
          offline automático. Neste workspace não existe SDK Android, Gradle ou dispositivo físico
          conectado; portanto, a captura de tela via <code>MediaProjection</code>, OCR em tempo real
          e reprodução nativa via <code>AudioTrack</code> ainda precisam ser compilados e testados no
          Android Studio em um aparelho Android real.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <span className="rounded bg-black/30 px-2.5 py-1.5">
            Host Android: {caps.isNativeAndroidHost ? 'Sim' : 'Não (Web)'}
          </span>
          <span className="rounded bg-black/30 px-2.5 py-1.5">
            MediaProjection: {caps.mediaProjectionAuthorized ? 'Ativo' : 'Indisponível na Web'}
          </span>
          <span className="rounded bg-black/30 px-2.5 py-1.5">
            AudioCapture: {caps.audioPlaybackCaptureSupported ? 'Ativo' : 'Indisponível na Web'}
          </span>
          <span className="rounded bg-black/30 px-2.5 py-1.5">
            ForegroundService: {caps.foregroundServiceRunning ? 'Ativo' : 'Indisponível na Web'}
          </span>
        </div>
      </div>

      {/* Arquitetura do HumanVoiceEngine */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-400">
            <Cloud className="h-4 w-4 shrink-0" />
            1. Prioridade de Vozes (HumanVoiceEngine)
          </div>
          <p className="text-xs leading-relaxed text-zinc-300">
            1) <code>gemini-3.8-flash-tts</code> (Voice Design, atuação esportiva em{' '}
            <code>speechMetadata.style</code> e tags naturais <code>&lt;breath&gt;</code>/
            <code>&lt;gasp&gt;</code>). 2) <code>gemini-3.8-flash-lite-tts</code> (alternativa
            econômica de baixa latência). 3) <code>android.speech.tts.TextToSpeech</code> (ou modelos
            offline locais) como alternativa garantida sem internet.
          </p>
        </div>

        <div className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-400">
            <Lock className="h-4 w-4 shrink-0" />
            2. Segurança da Chave & Cota Gratuita
          </div>
          <p className="text-xs leading-relaxed text-zinc-300">
            A <code>GEMINI_API_KEY</code> permanece exclusivamente no servidor backend (variável de
            ambiente). O app Android nunca armazena chave no código ou APK e se comunica apenas com
            os endpoints proxy do servidor usando token de sessão / Play Integrity. Erros{' '}
            <code>429 RESOURCE_EXHAUSTED</code> acionam fallback imediato sem cobrança automática.
          </p>
        </div>

        <div className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-400">
            <Volume2 className="h-4 w-4 shrink-0" />
            3. Streaming 24 kHz & Qualidade de Áudio
          </div>
          <p className="text-xs leading-relaxed text-zinc-300">
            Streaming via <code>generateContentStream</code> envia PCM bruto 24 kHz 16-bit LE
            progressivo para <code>AudioTrack</code> no Android (ou <code>AudioContext</code> na
            Web), evitando cortes e sobreposições, mantendo o volume do jogo intocado sem autorização.
          </p>
        </div>

        <div className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-400">
            <Eye className="h-4 w-4 shrink-0" />
            4. Privacidade na Captura de Tela (Android)
          </div>
          <p className="text-xs leading-relaxed text-zinc-300">
            <code>MediaProjection</code> e OCR de placar/tempo rodam 100% no dispositivo. Apenas o
            texto curto da narração é enviado ao endpoint de TTS; nenhuma imagem ou áudio do jogo é
            transmitida para serviços externos.
          </p>
        </div>
      </div>

      {/* Referência Kotlin */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Layers className="h-4 w-4 text-emerald-400" />
          Contrato Kotlin Equivalente (HumanVoiceEngine Android → Backend Proxy)
        </div>
        <pre className="overflow-x-auto rounded-xl border border-[#27303F] bg-[#090B0E] p-3.5 text-[11px] leading-relaxed text-emerald-300">
{`class HumanVoiceEngine(
    private val backendBaseUrl: String, // Ex: https://seu-backend-seguro (sem API Key no APK)
    private val offlineTts: TextToSpeech
) {
    suspend fun speak(request: NarrationRequest) {
        val playedFlash = streamFromBackend(
            endpoint = "$backendBaseUrl/api/tts/stream",
            model = "gemini-3.8-flash-tts",
            voiceName = request.voiceName, // "Charon"
            text = request.spokenText,
            styleDirection = request.styleDirection
        )
        if (playedFlash) return

        val playedLite = streamFromBackend(
            endpoint = "$backendBaseUrl/api/tts/stream",
            model = "gemini-3.8-flash-lite-tts",
            voiceName = request.voiceName,
            text = request.plainSpokenText,
            styleDirection = request.styleDirection
        )
        if (playedLite) return

        // Fallback offline garantido quando sem rede, sem cota ou sem chave no servidor
        offlineTts.speak(request.plainSpokenText, TextToSpeech.QUEUE_FLUSH, null, request.id)
    }
}`}
        </pre>

        <div className="flex items-start gap-2 text-xs text-zinc-400 pt-1">
          <Smartphone className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
          <span className="flex-1">
            <ShieldCheck className="inline h-3.5 w-3.5 text-emerald-400 mr-1" />
            Na compilação final Android, recomenda-se usar <code>AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY</code>{' '}
            ou <code>USAGE_MEDIA</code> sem audio-focus ducking automático, salvo permissão expressa
            do usuário.
          </span>
        </div>
      </section>
    </div>
  );
};
