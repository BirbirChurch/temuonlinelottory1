import React, { useMemo, useState } from 'react';
import { Award, CheckCircle2, Dices, Pencil, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import type { LotteryRound, Ticket, Winner } from '../types/lottery';
import { formatBirr } from '../utils/ethiopianCalendar';

interface WinnersViewProps {
  round: LotteryRound;
  canEdit: boolean;
  tickets: Ticket[];
  winners: Winner[];
  onRegisterWinner: (params: {
    rank: number;
    ticketNumber: number;
    winnerName: string;
    winnerPhone: string;
    prizeAmount: number;
    bonusAmount: number;
  }) => Promise<void>;
  onUpdateWinner: (params: {
    winnerId: string;
    rank: number;
    ticketNumber: number;
    winnerName: string;
    winnerPhone: string;
    prizeAmount: number;
    bonusAmount: number;
    payoutStatus: 'pending' | 'paid';
  }) => Promise<void>;
  onMarkWinnerPaid: (winner: Winner) => Promise<void>;
  onDeleteWinner: (winnerId: string) => Promise<void>;
  onOpenRoundConfig: () => void;
}

export const WinnersView: React.FC<WinnersViewProps> = ({
  round,
  canEdit,
  tickets,
  winners,
  onRegisterWinner,
  onUpdateWinner,
  onMarkWinnerPaid,
  onDeleteWinner,
  onOpenRoundConfig,
}) => {
  const [editingWinner, setEditingWinner] = useState<Winner | null>(null);
  const [ticketNumInput, setTicketNumInput] = useState('');
  const [rankInput, setRankInput] = useState<string>(String(winners.length + 1));
  const [winnerNameInput, setWinnerNameInput] = useState('');
  const [winnerPhoneInput, setWinnerPhoneInput] = useState('');
  const [prizeAmountInput, setPrizeAmountInput] = useState<string>(
    winners.length === 0 ? String(round.grandPrize) : '0'
  );
  const [bonusAmountInput, setBonusAmountInput] = useState<string>('0');
  const [payoutStatusInput, setPayoutStatusInput] = useState<'pending' | 'paid'>('pending');
  const [paidOnlyDraw, setPaidOnlyDraw] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const ticketsByNumber = useMemo(() => {
    const map = new Map<number, Ticket>();
    for (const t of tickets) map.set(t.ticketNumber, t);
    return map;
  }, [tickets]);

  const wonTicketSet = useMemo(() => {
    return new Set(winners.map((w) => w.ticketNumber));
  }, [winners]);

  const handleTicketNumberChange = (val: string) => {
    setTicketNumInput(val);
    setError(null);
    const num = Number.parseInt(val, 10);
    if (Number.isInteger(num)) {
      const found = ticketsByNumber.get(num);
      if (found) {
        setWinnerNameInput(found.buyerName);
        setWinnerPhoneInput(found.buyerPhone);
      }
    }
  };

  const handleRandomDraw = () => {
    setError(null);
    const eligible = tickets.filter((t) => {
      if (wonTicketSet.has(t.ticketNumber)) return false;
      if (paidOnlyDraw && t.remainingAmount > 0) return false;
      return true;
    });
    if (eligible.length === 0) {
      setError(
        paidOnlyDraw
          ? 'ሙሉ ክፍያ የፈጸሙ ያልወጡ ዕጣዎች አልተገኙም።'
          : 'ለዕጣ የሚበቁ የተሸጡ ቁጥሮች አልተገኙም።'
      );
      return;
    }
    const chosen = eligible[Math.floor(Math.random() * eligible.length)];
    setTicketNumInput(String(chosen.ticketNumber));
    setWinnerNameInput(chosen.buyerName);
    setWinnerPhoneInput(chosen.buyerPhone);
    const nextRank = winners.length + 1;
    setRankInput(String(nextRank));
    if (nextRank === 1) {
      setPrizeAmountInput(String(round.grandPrize));
    }
  };

  const startMin = round.startNumber ?? 1;
  const endMax = startMin + round.totalSlots - 1;

  const startEditWinner = (w: Winner) => {
    setEditingWinner(w);
    setRankInput(String(w.rank));
    setTicketNumInput(String(w.ticketNumber));
    setWinnerNameInput(w.winnerName);
    setWinnerPhoneInput(w.winnerPhone || '');
    setPrizeAmountInput(String(w.prizeAmount));
    setBonusAmountInput(String(w.bonusAmount));
    setPayoutStatusInput(w.payoutStatus);
    setError(null);
  };

  const cancelEditWinner = () => {
    setEditingWinner(null);
    setTicketNumInput('');
    setWinnerNameInput('');
    setWinnerPhoneInput('');
    setRankInput(String(winners.length + 1));
    setPrizeAmountInput(winners.length === 0 ? String(round.grandPrize) : '0');
    setBonusAmountInput('0');
    setPayoutStatusInput('pending');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number.parseInt(ticketNumInput, 10);
    const rank = Number.parseInt(rankInput, 10);
    if (!Number.isInteger(num) || num < startMin || num > endMax) {
      setError(`እባክዎ ከ ${startMin} እስከ ${endMax} ያለ የዕጣ ቁጥር ያስገቡ።`);
      return;
    }
    const isDuplicateNum =
      wonTicketSet.has(num) && (!editingWinner || editingWinner.ticketNumber !== num);
    if (isDuplicateNum) {
      setError(`ዕጣ #${num} አስቀድሞ በዕድለኛነት ተመዝግቧል።`);
      return;
    }
    if (!winnerNameInput.trim()) {
      setError('እባክዎ የዕድለኛውን ስም ያስገቡ።');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (editingWinner) {
        await onUpdateWinner({
          winnerId: editingWinner.id,
          rank: Math.max(1, rank || editingWinner.rank),
          ticketNumber: num,
          winnerName: winnerNameInput.trim(),
          winnerPhone: winnerPhoneInput.trim(),
          prizeAmount: Math.max(0, Number(prizeAmountInput) || 0),
          bonusAmount: Math.max(0, Number(bonusAmountInput) || 0),
          payoutStatus: payoutStatusInput,
        });
        cancelEditWinner();
      } else {
        await onRegisterWinner({
          rank: Math.max(1, rank || winners.length + 1),
          ticketNumber: num,
          winnerName: winnerNameInput.trim(),
          winnerPhone: winnerPhoneInput.trim(),
          prizeAmount: Math.max(0, Number(prizeAmountInput) || 0),
          bonusAmount: Math.max(0, Number(bonusAmountInput) || 0),
        });
        setTicketNumInput('');
        setWinnerNameInput('');
        setWinnerPhoneInput('');
        setRankInput(String(winners.length + 2));
        setPrizeAmountInput('0');
        setBonusAmountInput('0');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ዕድለኛውን ማስቀመጥ አልተቻለም።');
    } finally {
      setSaving(false);
    }
  };

  const remainingSlots = Math.max(0, round.winnerCount - winners.length);

  return (
    <div className="space-y-5">
      {/* Header & Winner Capacity Control */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            ዕድለኞች መመዝገቢያ (የተወሰነ ብዛት: {round.winnerCount} ዕድለኞች)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            የተመዘገቡ: <span className="font-mono font-semibold">{winners.length}</span> · ቀሪ:{' '}
            <span className="font-mono font-semibold">{remainingSlots}</span> · ዋና ሽልማት:{' '}
            <span className="font-mono font-semibold">{formatBirr(round.grandPrize)}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenRoundConfig}
          className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          ስንት ሰው ዕድለኛ እንደሆነ ወስን ({round.winnerCount})
        </button>
      </div>

      {/* Draw & Registration / Edit Form */}
      {(canEdit || editingWinner) && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900">
              {editingWinner
                ? `ዕድለኛ #${editingWinner.ticketNumber} (${editingWinner.winnerName}) — ማስተካከያ (ኤዲት)`
                : 'አዲስ ዕድለኛ አውጣ ወይም መዝግብ'}
            </h3>
            <div className="flex flex-wrap items-center gap-3">
              {editingWinner ? (
                <button
                  type="button"
                  onClick={cancelEditWinner}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <X className="w-3.5 h-3.5" />
                  ኤዲት ተው
                </button>
              ) : (
                <>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paidOnlyDraw}
                      onChange={(e) => setPaidOnlyDraw(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    ሙሉ የከፈሉት ብቻ በዕጣ ይሳተፉ
                  </label>
                  <button
                    type="button"
                    onClick={handleRandomDraw}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Dices className="w-4 h-4" />
                    በዕጣ አውጣ (Random Draw)
                  </button>
                </>
              )}
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">ደረጃ (Rank)</label>
              <input
                type="number"
                min={1}
                max={round.winnerCount}
                required
                value={rankInput}
                onChange={(e) => setRankInput(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">የዕጣ ቁጥር</label>
              <input
                type="number"
                min={startMin}
                max={endMax}
                required
                value={ticketNumInput}
                onChange={(e) => handleTicketNumberChange(e.target.value)}
                placeholder="ቁጥር"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">የዕድለኛ ስም</label>
              <input
                type="text"
                required
                value={winnerNameInput}
                onChange={(e) => setWinnerNameInput(e.target.value)}
                placeholder="ሙሉ ስም"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">ስልክ</label>
              <input
                type="tel"
                value={winnerPhoneInput}
                onChange={(e) => setWinnerPhoneInput(e.target.value)}
                placeholder="09..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">ሽልማት (ብር)</label>
              <input
                type="number"
                min={0}
                step="any"
                required
                value={prizeAmountInput}
                onChange={(e) => setPrizeAmountInput(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">ቦነስ (ብር)</label>
              <input
                type="number"
                min={0}
                step="any"
                value={bonusAmountInput}
                onChange={(e) => setBonusAmountInput(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex items-center gap-2">
              {editingWinner && (
                <select
                  value={payoutStatusInput}
                  onChange={(e) => setPayoutStatusInput(e.target.value as 'pending' | 'paid')}
                  className="px-2 py-2 border border-slate-300 rounded-lg text-xs bg-white text-slate-900"
                >
                  <option value="pending">ያልተከፈለ</option>
                  <option value="paid">ተከፍሏል</option>
                </select>
              )}
              <button
                type="submit"
                disabled={saving}
                className="w-full inline-flex items-center justify-center gap-1 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                {editingWinner ? 'አስቀምጥ' : 'መዝግብ'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Registered Winners Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {winners.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Award className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-500">
              እስካሁን በዚህ ዙር የተመዘገበ ዕድለኛ የለም።
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">ደረጃ</th>
                  <th className="py-2.5 px-4">ዕጣ #</th>
                  <th className="py-2.5 px-4">ዕድለኛ ስም</th>
                  <th className="py-2.5 px-4">ስልክ</th>
                  <th className="py-2.5 px-4 text-right">ሽልማት</th>
                  <th className="py-2.5 px-4 text-right">ቦነስ</th>
                  <th className="py-2.5 px-4">ቀን (ኢትዮጵያ)</th>
                  <th className="py-2.5 px-4">ክፍያ</th>
                  <th className="py-2.5 px-4 text-right">እርምጃ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {winners.map((w) => (
                  <tr key={w.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-bold text-slate-900">{w.rank}ኛ ዕድለኛ</td>
                    <td className="py-2.5 px-4 font-mono font-bold text-emerald-700 tabular-nums">
                      #{w.ticketNumber}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{w.winnerName}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{w.winnerPhone || '—'}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {formatBirr(w.prizeAmount)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-700 tabular-nums">
                      {w.bonusAmount > 0 ? formatBirr(w.bonusAmount) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {w.ethDate} · <span className="font-mono">{w.ethTime}</span>
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`font-semibold ${
                          w.payoutStatus === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {w.payoutStatus === 'paid' ? 'ተከፍሏል' : 'ያልተከፈለ'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {w.payoutStatus !== 'paid' && canEdit && (
                          <button
                            type="button"
                            onClick={() => void onMarkWinnerPaid(w)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold rounded transition-colors whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            ክፈል
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => startEditWinner(w)}
                            className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 text-slate-700 hover:bg-slate-100 text-[11px] font-semibold rounded transition-colors whitespace-nowrap"
                          >
                            <Pencil className="w-3 h-3" />
                            ኤዲት
                          </button>
                        )}
                        {confirmDeleteId === w.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                void onDeleteWinner(w.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1 bg-red-600 text-white text-[11px] font-semibold rounded whitespace-nowrap"
                            >
                              አረጋግጥ
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-1 text-[11px] text-slate-500 hover:text-slate-900"
                            >
                              ×
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(w.id)}
                            aria-label="Delete winner"
                            title="ሰርዝ"
                            className="p-1.5 rounded border border-slate-200 text-slate-500 hover:text-red-700 hover:border-red-300 hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
