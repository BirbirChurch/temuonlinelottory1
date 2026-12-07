import React, { useMemo, useState } from 'react';
import { Coins, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { LotteryRound, Ticket } from '../types/lottery';
import { formatBirr } from '../utils/ethiopianCalendar';

interface ParticipantsTableViewProps {
  round: LotteryRound;
  tickets: Ticket[];
  onOpenNewTicket: () => void;
  onSelectTicket: (ticket: Ticket) => void;
  onDeleteTicket: (ticketNumber: number) => Promise<void>;
}

type ParticipantFilter = 'all' | 'paid' | 'partial' | 'bonus';

export const ParticipantsTableView: React.FC<ParticipantsTableViewProps> = ({
  round,
  tickets,
  onOpenNewTicket,
  onSelectTicket,
  onDeleteTicket,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ParticipantFilter>('all');
  const [confirmDeleteNum, setConfirmDeleteNum] = useState<number | null>(null);
  const [deletingNum, setDeletingNum] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (filter === 'paid' && t.remainingAmount > 0) return false;
      if (filter === 'partial' && t.remainingAmount <= 0) return false;
      if (filter === 'bonus' && t.bonusAmount <= 0) return false;

      if (!q) return true;
      return (
        t.buyerName.toLowerCase().includes(q) ||
        t.buyerPhone.toLowerCase().includes(q) ||
        String(t.ticketNumber).includes(q) ||
        `#${t.ticketNumber}`.includes(q)
      );
    });
  }, [tickets, search, filter]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, t) => ({
        paid: acc.paid + t.paidAmount,
        remaining: acc.remaining + t.remainingAmount,
        bonus: acc.bonus + t.bonusAmount,
      }),
      { paid: 0, remaining: 0, bonus: 0 }
    );
  }, [filtered]);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            ዕጣ የቆረጡ ተሳታፊዎች ዝርዝር ({tickets.length} / {round.totalSlots})
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            በስም፣ በስልክ ቁጥር ወይም በዕጣ ቁጥር በቀጥታ ይፈልጉ እና ቀሪ ክፍያ ወይም ቦነስ ያስተካክሉ።
          </p>
        </div>

        {round.status !== 'closed' && (
          <button
            type="button"
            onClick={onOpenNewTicket}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            አዲስ ተሳታፊ መዝግብ
          </button>
        )}
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
        <div className="relative w-full sm:flex-1 sm:min-w-[220px] sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="በስም፣ በስልክ (09...) ወይም በዕጣ ቁጥር ይፈልጉ..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'all', label: 'ሁሉም' },
              { id: 'paid', label: 'ሙሉ የተከፈለ' },
              { id: 'partial', label: 'ቀሪ ያለበት' },
              { id: 'bonus', label: 'ቦነስ የተሰጣቸው' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === item.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-500">
              {tickets.length === 0
                ? 'እስካሁን በዚህ ዙር የተመዘገበ ተሳታፊ የለም።'
                : 'ከፍለጋዎ ጋር የሚዛመድ ተሳታፊ አልተገኘም።'}
            </p>
            {tickets.length === 0 && round.status !== 'closed' && (
              <button
                type="button"
                onClick={onOpenNewTicket}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-semibold rounded-lg hover:bg-emerald-800"
              >
                <Plus className="w-3.5 h-3.5" />
                የመጀመሪያውን ተሳታፊ መዝግብ
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">ዕጣ #</th>
                  <th className="py-2.5 px-4">ተሳታፊ ስም</th>
                  <th className="py-2.5 px-4">ስልክ ቁጥር</th>
                  <th className="py-2.5 px-4 text-right">የተከፈለ ብር</th>
                  <th className="py-2.5 px-4 text-right">ቀሪ ብር</th>
                  <th className="py-2.5 px-4 text-right">ቦነስ</th>
                  <th className="py-2.5 px-4">ሁኔታ</th>
                  <th className="py-2.5 px-4">ቀን እና ሰዓት (ኢትዮጵያ)</th>
                  <th className="py-2.5 px-4 text-right">እርምጃ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((t) => {
                  const hasRemaining = t.remainingAmount > 0;
                  return (
                    <tr key={t.ticketNumber} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-4 font-mono font-bold text-slate-900 tabular-nums">
                        #{t.ticketNumber}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{t.buyerName}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-700 tabular-nums">
                        {t.buyerPhone}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                        {formatBirr(t.paidAmount)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono font-semibold tabular-nums ${
                          hasRemaining ? 'text-amber-700' : 'text-slate-400'
                        }`}
                      >
                        {formatBirr(t.remainingAmount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-slate-700 tabular-nums">
                        {t.bonusAmount > 0 ? formatBirr(t.bonusAmount) : '—'}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`font-medium ${
                            t.paymentStatus === 'paid'
                              ? 'text-emerald-700'
                              : t.paymentStatus === 'partial'
                              ? 'text-amber-700'
                              : 'text-red-700'
                          }`}
                        >
                          {t.paymentStatus === 'paid'
                            ? 'ሙሉ የተከፈለ'
                            : t.paymentStatus === 'partial'
                            ? 'በከፊል የተከፈለ'
                            : 'ያልተከፈለ (ተይዟል)'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {t.ethDate} · <span className="font-mono">{t.ethTime}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectTicket(t)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              hasRemaining
                                ? 'bg-amber-50 text-amber-800 border border-amber-300 hover:bg-amber-100'
                                : 'border border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {hasRemaining ? (
                              <Coins className="w-3 h-3" />
                            ) : (
                              <Pencil className="w-3 h-3" />
                            )}
                            {hasRemaining ? 'ቀሪ / ኤዲት' : 'ኤዲት'}
                          </button>

                          {confirmDeleteNum === t.ticketNumber ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingNum === t.ticketNumber}
                                onClick={async () => {
                                  setDeletingNum(t.ticketNumber);
                                  try {
                                    await onDeleteTicket(t.ticketNumber);
                                    setConfirmDeleteNum(null);
                                  } finally {
                                    setDeletingNum(null);
                                  }
                                }}
                                className="px-2 py-1 bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold rounded whitespace-nowrap"
                              >
                                አረጋግጥ
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteNum(null)}
                                className="px-1.5 py-1 text-[11px] text-slate-600 hover:text-slate-900"
                              >
                                ×
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteNum(t.ticketNumber)}
                              aria-label={`ዕጣ #${t.ticketNumber} ሰርዝ`}
                              title="ሰርዝ"
                              className="p-1.5 rounded border border-slate-200 text-slate-500 hover:text-red-700 hover:border-red-300 hover:bg-red-50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                  <td colSpan={3} className="py-2.5 px-4">
                    ድምር ({filtered.length} ተሳታፊዎች)
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-700 tabular-nums">
                    {formatBirr(totals.paid)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-amber-700 tabular-nums">
                    {formatBirr(totals.remaining)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-slate-900 tabular-nums">
                    {formatBirr(totals.bonus)}
                  </td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
