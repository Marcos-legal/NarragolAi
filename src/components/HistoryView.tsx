import React, { useState } from 'react';
import { Trash2, ChevronDown, ChevronUp, Calendar, Clock, Trophy } from 'lucide-react';
import { EVENT_LABELS, MatchHistoryItem, NARRATOR_STYLES } from '../types/narragol';

interface HistoryViewProps {
  history: MatchHistoryItem[];
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  history,
  onDeleteItem,
  onClearAll,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-extrabold text-white">Histórico de Partidas</h2>
          <p className="text-xs text-zinc-400">
            Partidas demonstrativas salvas automaticamente no armazenamento local.
          </p>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 text-xs font-bold text-rose-300 hover:bg-rose-500/20 whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Limpar tudo
          </button>
        )}
      </div>

      {history.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#27303F] bg-[#12161D] p-8 text-center">
          <Trophy className="mx-auto mb-2 h-8 w-8 text-zinc-600" />
          <p className="text-sm font-bold text-zinc-300">Nenhuma partida registrada ainda</p>
          <p className="mt-1 text-xs text-zinc-500">
            Inicie e encerre uma partida demonstrativa para consultar placares e lances aqui.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {history.map((item) => {
            const isOpen = expandedId === item.id;
            const styleName =
              NARRATOR_STYLES.find((s) => s.id === item.narratorStyle)?.label || item.narratorStyle;

            return (
              <div
                key={item.id}
                className="overflow-hidden rounded-2xl border border-[#27303F] bg-[#12161D]"
              >
                <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-black text-white sm:text-base">
                      <span>{item.homeTeamName}</span>
                      <span className="rounded-lg bg-[#090B0E] px-2.5 py-0.5 font-mono-tabular text-amber-400 ring-1 ring-[#27303F]">
                        {item.homeScore} x {item.awayScore}
                      </span>
                      <span>{item.awayTeamName}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {formatDate(item.dateISO)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="flex items-center gap-1 font-mono-tabular">
                        <Clock className="h-3.5 w-3.5" />
                        {item.durationFormatted} ({item.totalMinutesSimulated}&apos; sim.)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{styleName}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : item.id)}
                      className="flex min-h-[40px] items-center gap-1 rounded-lg border border-[#27303F] bg-[#1A2029] px-3 text-xs font-bold text-zinc-200 hover:border-emerald-400 whitespace-nowrap"
                    >
                      {isOpen ? (
                        <>
                          Ocultar lances <ChevronUp className="h-4 w-4" />
                        </>
                      ) : (
                        <>
                          Ver lances ({item.events.length}) <ChevronDown className="h-4 w-4" />
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteItem(item.id)}
                      className="flex h-[40px] w-[40px] items-center justify-center rounded-lg border border-[#27303F] bg-[#1A2029] text-zinc-400 hover:text-rose-400"
                      title="Excluir registro"
                      aria-label="Excluir registro"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="border-t border-[#27303F] bg-[#0D1016] p-4">
                    <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                      {item.events.map((ev) => (
                        <div
                          key={ev.id}
                          className="rounded-lg border border-[#27303F] bg-[#151A22] px-3 py-2 text-xs"
                        >
                          <div className="mb-0.5 flex items-center justify-between">
                            <span className="font-bold text-emerald-400">
                              <span className="font-mono-tabular">{ev.minute}&apos;</span> ·{' '}
                              {EVENT_LABELS[ev.type]}
                            </span>
                            {ev.playerName && (
                              <span className="text-amber-300">{ev.playerName}</span>
                            )}
                          </div>
                          <p className="text-zinc-300">{ev.narrationText}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
