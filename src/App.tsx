import React, { useEffect, useState } from 'react';
import { Home, Play, Users, Sliders, History, FlaskConical, Activity } from 'lucide-react';
import {
  AppScreen,
  MatchHistoryItem,
  NarratorSettings,
  SpeechStatus,
  Team,
} from './types/narragol';
import { storageService } from './services/storageService';
import { humanVoiceEngine } from './services/humanVoiceEngine';
import { Logo } from './components/Logo';
import { HomeView } from './components/HomeView';
import { TeamsView } from './components/TeamsView';
import { SettingsView } from './components/SettingsView';
import { LiveMatchView } from './components/LiveMatchView';
import { HistoryView } from './components/HistoryView';
import { AndroidArchitectureView } from './components/AndroidArchitectureView';
import { VoiceLabView } from './components/VoiceLabView';
import { DiagnosticsView } from './components/DiagnosticsView';

export function App() {
  const [screen, setScreen] = useState<AppScreen>('home');
  const [teams, setTeams] = useState<{ home: Team; away: Team }>(() =>
    storageService.loadTeams()
  );
  const [settings, setSettings] = useState<NarratorSettings>(() =>
    storageService.loadSettings()
  );
  const [history, setHistory] = useState<MatchHistoryItem[]>(() =>
    storageService.loadHistory()
  );
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>(() =>
    humanVoiceEngine.getStatus()
  );

  useEffect(() => {
    return humanVoiceEngine.subscribe(setSpeechStatus);
  }, []);

  useEffect(() => {
    void humanVoiceEngine.refreshAssetsDiagnostics(settings);
  }, [settings.voiceEngineMode, settings.kokoroVoiceId, settings.piperVoiceId]);

  const handleSaveTeams = (updated: { home: Team; away: Team }) => {
    setTeams(updated);
    storageService.saveTeams(updated);
  };

  const handleSaveSettings = (updated: NarratorSettings) => {
    setSettings(updated);
    storageService.saveSettings(updated);
  };

  const handleResetSettings = () => {
    const fresh = storageService.resetSettings();
    setSettings(fresh);
  };

  const handleUpdateVolume = (volume: number) => {
    const updated = { ...settings, volume };
    handleSaveSettings(updated);
    humanVoiceEngine.updateLiveVolume(volume);
  };

  const handleSaveMatchToHistory = (item: MatchHistoryItem) => {
    const updated = storageService.saveHistoryItem(item);
    setHistory(updated);
  };

  const handleDeleteHistoryItem = (id: string) => {
    const updated = storageService.deleteHistoryItem(id);
    setHistory(updated);
  };

  const handleClearHistory = () => {
    const updated = storageService.clearHistory();
    setHistory(updated);
  };

  const desktopLinks: Array<{ id: AppScreen; label: string }> = [
    { id: 'home', label: 'Início' },
    { id: 'teams', label: 'Times' },
    { id: 'settings', label: 'Narrador' },
    { id: 'voicelab', label: 'Testes de Voz' },
    { id: 'diagnostics', label: 'Diagnóstico' },
    { id: 'history', label: 'Histórico' },
    { id: 'architecture', label: 'Android' },
  ];

  const mobileNavItems: Array<{ id: AppScreen; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Início', icon: <Home className="h-4 w-4" /> },
    { id: 'live', label: 'Partida', icon: <Play className="h-4 w-4" /> },
    { id: 'teams', label: 'Times', icon: <Users className="h-4 w-4" /> },
    { id: 'settings', label: 'Narrador', icon: <Sliders className="h-4 w-4" /> },
    { id: 'voicelab', label: 'Testes', icon: <FlaskConical className="h-4 w-4" /> },
    { id: 'diagnostics', label: 'Diag.', icon: <Activity className="h-4 w-4" /> },
    { id: 'history', label: 'Histórico', icon: <History className="h-4 w-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#090B0E] pb-20 text-zinc-100 sm:pb-10">
      {/* Topbar: contrato de 3 zonas */}
      <header className="sticky top-0 z-30 border-b border-[#27303F] bg-[#090B0E]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-4 py-3">
          <button
            type="button"
            onClick={() => setScreen('home')}
            className="shrink-0 text-left focus:outline-none"
          >
            <Logo compact />
          </button>

          <nav className="hidden items-center gap-4 sm:flex">
            {desktopLinks.map((item) => {
              const active = screen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScreen(item.id)}
                  className={`text-sm font-semibold transition-colors whitespace-nowrap shrink-0 underline-offset-4 ${
                    active
                      ? 'text-emerald-400 underline'
                      : 'text-zinc-300 hover:text-white hover:underline'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setScreen('live')}
              className={`flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-extrabold transition whitespace-nowrap shrink-0 ${
                screen === 'live'
                  ? 'bg-emerald-400 text-zinc-950'
                  : 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
              }`}
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Partida ao Vivo
            </button>
          </div>
        </div>
      </header>

      {/* Conteúdo principal */}
      <main className="mx-auto max-w-6xl px-4 py-6">
        {screen === 'home' && (
          <HomeView
            onNavigate={setScreen}
            teams={teams}
            settings={settings}
            speechStatus={speechStatus}
            historyCount={history.length}
          />
        )}

        {screen === 'live' && (
          <LiveMatchView
            teams={teams}
            settings={settings}
            speechStatus={speechStatus}
            onUpdateVolume={handleUpdateVolume}
            onSaveMatchToHistory={handleSaveMatchToHistory}
            onOpenHistory={() => setScreen('history')}
            onOpenDiagnostics={() => setScreen('diagnostics')}
          />
        )}

        {screen === 'teams' && <TeamsView teams={teams} onSaveTeams={handleSaveTeams} />}

        {screen === 'settings' && (
          <SettingsView
            settings={settings}
            onSaveSettings={handleSaveSettings}
            onResetSettings={handleResetSettings}
            onOpenVoiceLab={() => setScreen('voicelab')}
            onOpenDiagnostics={() => setScreen('diagnostics')}
            speechStatus={speechStatus}
          />
        )}

        {screen === 'voicelab' && (
          <VoiceLabView
            settings={settings}
            onSaveSettings={handleSaveSettings}
            onOpenDiagnostics={() => setScreen('diagnostics')}
            speechStatus={speechStatus}
          />
        )}

        {screen === 'diagnostics' && (
          <DiagnosticsView
            settings={settings}
            onSaveSettings={handleSaveSettings}
            speechStatus={speechStatus}
          />
        )}

        {screen === 'history' && (
          <HistoryView
            history={history}
            onDeleteItem={handleDeleteHistoryItem}
            onClearAll={handleClearHistory}
          />
        )}

        {screen === 'architecture' && <AndroidArchitectureView />}
      </main>

      {/* Bottom Bar Mobile para celulares Android */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-7 border-t border-[#27303F] bg-[#10141B]/95 backdrop-blur-md sm:hidden">
        {mobileNavItems.map((item) => {
          const active = screen === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setScreen(item.id)}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-1 text-[10px] font-bold whitespace-nowrap ${
                active ? 'text-emerald-400' : 'text-zinc-400'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default App;
