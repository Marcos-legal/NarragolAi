import { MatchEventType } from '../types/narragol';

/**
 * Contrato preparado para futura integração com o aplicativo nativo Android (Kotlin).
 * Na versão Web atual, nenhum serviço nativo é executado e todas as partidas usam
 * exclusivamente o simulador local de demonstração.
 */
export interface DetectedNativeEventPayload {
  type: MatchEventType;
  minute: number;
  half: 1 | 2;
  teamSide?: 'home' | 'away';
  detectedPlayerName?: string;
  detectedHomeScore?: number;
  detectedAwayScore?: number;
  confidence: number;
}

export interface AndroidCaptureCapabilities {
  isNativeAndroidHost: boolean;
  mediaProjectionAuthorized: boolean;
  audioPlaybackCaptureSupported: boolean;
  foregroundServiceRunning: boolean;
}

export function getWebRuntimeCapabilities(): AndroidCaptureCapabilities {
  return {
    isNativeAndroidHost: false,
    mediaProjectionAuthorized: false,
    audioPlaybackCaptureSupported: false,
    foregroundServiceRunning: false,
  };
}
