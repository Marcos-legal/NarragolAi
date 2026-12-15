import React, { useState } from 'react';
import { Plus, Trash2, Star, Edit3, Check, X, Upload, Shield } from 'lucide-react';
import { Player, PlayerPosition, Team } from '../types/narragol';

interface TeamsViewProps {
  teams: { home: Team; away: Team };
  onSaveTeams: (teams: { home: Team; away: Team }) => void;
}

const POSITIONS: PlayerPosition[] = ['GOL', 'DEF', 'MEI', 'ATA'];
const TEAM_COLORS = ['#00E676', '#3B82F6', '#EF4444', '#F59E0B', '#A855F7', '#EC4899', '#E4E4E7'];

export const TeamsView: React.FC<TeamsViewProps> = ({ teams, onSaveTeams }) => {
  const [selectedSide, setSelectedSide] = useState<'home' | 'away'>('home');
  const [playerName, setPlayerName] = useState('');
  const [playerNumber, setPlayerNumber] = useState('10');
  const [playerPosition, setPlayerPosition] = useState<PlayerPosition>('ATA');
  const [playerIsStar, setPlayerIsStar] = useState(false);
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const activeTeam = teams[selectedSide];

  const updateTeamField = <K extends keyof Team>(field: K, value: Team[K]) => {
    const updated = {
      ...teams,
      [selectedSide]: {
        ...activeTeam,
        [field]: value,
      },
    };
    onSaveTeams(updated);
  };

  const handleCrestUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      setFormError('Escolha uma imagem de escudo com até 512 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFormError(null);
        updateTeamField('crestDataUrl', reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const resetPlayerForm = () => {
    setPlayerName('');
    setPlayerNumber('10');
    setPlayerPosition('ATA');
    setPlayerIsStar(false);
    setEditingPlayerId(null);
    setFormError(null);
  };

  const handleSubmitPlayer = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = playerName.trim();
    const num = Number(playerNumber);

    if (!trimmedName) {
      setFormError('Informe o nome do jogador.');
      return;
    }
    if (!Number.isInteger(num) || num < 1 || num > 99) {
      setFormError('O número da camisa deve estar entre 1 e 99.');
      return;
    }

    if (editingPlayerId) {
      const updatedPlayers = activeTeam.players.map((p) =>
        p.id === editingPlayerId
          ? { ...p, name: trimmedName, number: num, position: playerPosition, isStar: playerIsStar }
          : p
      );
      updateTeamField('players', updatedPlayers);
      resetPlayerForm();
      return;
    }

    const newPlayer: Player = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      number: num,
      position: playerPosition,
      isStar: playerIsStar,
    };

    updateTeamField('players', [...activeTeam.players, newPlayer]);
    resetPlayerForm();
  };

  const startEditingPlayer = (player: Player) => {
    setEditingPlayerId(player.id);
    setPlayerName(player.name);
    setPlayerNumber(String(player.number));
    setPlayerPosition(player.position);
    setPlayerIsStar(player.isStar);
    setFormError(null);
  };

  const deletePlayer = (id: string) => {
    if (editingPlayerId === id) resetPlayerForm();
    updateTeamField(
      'players',
      activeTeam.players.filter((p) => p.id !== id)
    );
  };

  const toggleStar = (id: string) => {
    updateTeamField(
      'players',
      activeTeam.players.map((p) => (p.id === id ? { ...p, isStar: !p.isStar } : p))
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-extrabold text-white">
            Cadastro de Times e Jogadores
          </h2>
          <p className="text-xs text-zinc-400">
            A narração utiliza exclusivamente os nomes que você cadastrar aqui.
          </p>
        </div>

        {/* Seletor Mandante / Visitante */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#27303F] bg-[#12161D] p-1">
          <button
            type="button"
            onClick={() => {
              setSelectedSide('home');
              resetPlayerForm();
            }}
            className={`min-h-[44px] rounded-lg px-4 text-xs font-bold transition whitespace-nowrap ${
              selectedSide === 'home'
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            Mandante ({teams.home.players.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedSide('away');
              resetPlayerForm();
            }}
            className={`min-h-[44px] rounded-lg px-4 text-xs font-bold transition whitespace-nowrap ${
              selectedSide === 'away'
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            Visitante ({teams.away.players.length})
          </button>
        </div>
      </div>

      {/* Dados do Time */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
          <div className="flex items-center gap-3 sm:col-span-4">
            <div
              className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-[#1A2029]"
              style={{ borderColor: activeTeam.primaryColor }}
            >
              {activeTeam.crestDataUrl ? (
                <img
                  src={activeTeam.crestDataUrl}
                  alt={`Escudo ${activeTeam.name}`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain p-1"
                />
              ) : (
                <div className="flex flex-col items-center">
                  <Shield className="h-6 w-6" style={{ color: activeTeam.primaryColor }} />
                  <span className="text-[10px] font-black text-zinc-300">
                    {activeTeam.shortName || 'TIM'}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#27303F] bg-[#1A2029] px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-emerald-400">
                <Upload className="h-3.5 w-3.5" />
                Escudo (opcional)
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleCrestUpload}
                  className="hidden"
                />
              </label>
              {activeTeam.crestDataUrl && (
                <button
                  type="button"
                  onClick={() => updateTeamField('crestDataUrl', undefined)}
                  className="block text-xs text-rose-400 hover:underline"
                >
                  Remover escudo
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:col-span-8 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-zinc-400">
                Nome do {selectedSide === 'home' ? 'Time Mandante' : 'Time Visitante'}
              </label>
              <input
                type="text"
                maxLength={32}
                value={activeTeam.name}
                onChange={(e) => updateTeamField('name', e.target.value)}
                placeholder="Ex: Clube Atlético do Bairro"
                className="min-h-[44px] w-full rounded-lg border border-[#27303F] bg-[#090B0E] px-3 text-sm text-white outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-400">Sigla</label>
              <input
                type="text"
                maxLength={4}
                value={activeTeam.shortName}
                onChange={(e) => updateTeamField('shortName', e.target.value.toUpperCase())}
                placeholder="MAN"
                className="min-h-[44px] w-full rounded-lg border border-[#27303F] bg-[#090B0E] px-3 text-sm font-bold uppercase text-white outline-none focus:border-emerald-400"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1.5 block text-xs font-semibold text-zinc-400">
                Cor principal no placar
              </label>
              <div className="flex flex-wrap gap-2">
                {TEAM_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => updateTeamField('primaryColor', color)}
                    className={`h-8 w-8 rounded-full border-2 transition ${
                      activeTeam.primaryColor === color ? 'scale-110 border-white' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: color }}
                    aria-label={`Cor ${color}`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Formulário de jogador */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5">
        <h3 className="mb-3 text-sm font-bold text-white">
          {editingPlayerId ? 'Editar jogador' : `Adicionar jogador ao ${activeTeam.name}`}
        </h3>

        <form onSubmit={handleSubmitPlayer} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <label className="mb-1 block text-xs text-zinc-400">Nome do jogador</label>
            <input
              type="text"
              maxLength={28}
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="Digite o nome"
              className="min-h-[44px] w-full rounded-lg border border-[#27303F] bg-[#090B0E] px-3 text-sm text-white outline-none focus:border-emerald-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:col-span-4">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Camisa</label>
              <input
                type="number"
                min={1}
                max={99}
                value={playerNumber}
                onChange={(e) => setPlayerNumber(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-[#27303F] bg-[#090B0E] px-3 text-sm font-mono-tabular text-white outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-zinc-400">Posição</label>
              <select
                value={playerPosition}
                onChange={(e) => setPlayerPosition(e.target.value as PlayerPosition)}
                className="min-h-[44px] w-full rounded-lg border border-[#27303F] bg-[#090B0E] px-2 text-sm text-white outline-none focus:border-emerald-400"
              >
                {POSITIONS.map((pos) => (
                  <option key={pos} value={pos}>
                    {pos}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-end gap-2 sm:col-span-3">
            <button
              type="button"
              onClick={() => setPlayerIsStar((prev) => !prev)}
              className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition whitespace-nowrap ${
                playerIsStar
                  ? 'border-amber-400/60 bg-amber-400/15 text-amber-300'
                  : 'border-[#27303F] bg-[#090B0E] text-zinc-400 hover:text-white'
              }`}
              title="Marcar jogador como estrela"
            >
              <Star className={`h-4 w-4 ${playerIsStar ? 'fill-amber-400 text-amber-400' : ''}`} />
              Estrela
            </button>

            <button
              type="submit"
              className="flex min-h-[44px] items-center justify-center gap-1 rounded-lg bg-emerald-500 px-4 text-xs font-black text-zinc-950 hover:bg-emerald-400 whitespace-nowrap"
            >
              {editingPlayerId ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {editingPlayerId ? 'Salvar' : 'Add'}
            </button>

            {editingPlayerId && (
              <button
                type="button"
                onClick={resetPlayerForm}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#27303F] px-3 text-zinc-400 hover:text-white"
                aria-label="Cancelar edição"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </form>

        {formError && <p className="mt-2 text-xs font-medium text-rose-400">{formError}</p>}
      </section>

      {/* Lista de jogadores */}
      <section className="rounded-2xl border border-[#27303F] bg-[#12161D] p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">
            Elenco de {activeTeam.name} ({activeTeam.players.length})
          </h3>
        </div>

        {activeTeam.players.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#27303F] p-6 text-center text-xs text-zinc-400">
            Nenhum jogador cadastrado para esta equipe. Adicione jogadores acima para que seus nomes
            apareçam na narração automática.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {activeTeam.players.map((player) => (
              <div
                key={player.id}
                className="flex items-center justify-between rounded-xl border border-[#27303F] bg-[#1A2029] px-3.5 py-2.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-mono-tabular text-xs font-black text-zinc-950"
                    style={{ backgroundColor: activeTeam.primaryColor }}
                  >
                    {player.number}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 truncate text-sm font-bold text-white">
                      <span className="truncate">{player.name}</span>
                      {player.isStar && (
                        <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                      )}
                    </div>
                    <span className="text-xs font-medium text-zinc-400">
                      Posição: {player.position}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => toggleStar(player.id)}
                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-amber-400"
                    title="Alternar estrela"
                  >
                    <Star
                      className={`h-4 w-4 ${player.isStar ? 'fill-amber-400 text-amber-400' : ''}`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => startEditingPlayer(player)}
                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
                    title="Editar jogador"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deletePlayer(player.id)}
                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                    title="Excluir jogador"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
