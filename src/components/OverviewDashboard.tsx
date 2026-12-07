import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  CheckCircle2,
  Coins,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { LOTTERY_LIMITS, type DashboardTab, type LotteryRound, type Ticket, type Transaction, type Winner } from '../types/lottery';
import { formatBirr } from '../utils/ethiopianCalendar';
import { parseNumberExpression } from '../utils/numberExpression';

interface OverviewDashboardProps {
  round: LotteryRound;
  tickets: Ticket[];
  winners: Winner[];
  transactions: Transaction[];
  onNavigateTab: (tab: DashboardTab) => void;
  onSelectAvailableNumber: (num: number) => void;
  onSelectExpressionRegister: (expression: string) => void;
  onSelectExistingTicket: (ticket: Ticket) => void;
  onDeleteTicket: (ticketNumber: number) => Promise<void>;
  onOpenRoundConfig: () => void;
}

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  round,
  tickets,
  winners,
  transactions,
  onNavigateTab,
  onSelectAvailableNumber,
  onSelectExpressionRegister,
  onSelectExistingTicket,
  onDeleteTicket,
  onOpenRoundConfig,
}) => {
  const [quickNumber, setQuickNumber] = useState('');
  const [quickSearch, setQuickSearch] = useState('');
  const [confirmDeleteNum, setConfirmDeleteNum] = useState<number | null>(null);

  const ticketsByNumber = useMemo(() => {
    const map = new Map<number, Ticket>();
    for (const t of tickets) map.set(t.ticketNumber, t);
    return map;
  }, [tickets]);

  const metrics = useMemo(() => {
    const sold = tickets.length;
    const available = Math.max(0, round.totalSlots - sold);
    const totalRemaining = tickets.reduce((s, t) => s + t.remainingAmount, 0);
    const ticketBonuses = tickets.reduce((s, t) => s + t.bonusAmount, 0);

    let income = 0;
    let expense = 0;
    let bonusLedger = 0;
    for (const tx of transactions) {
      if (tx.type === 'income') {
        income += tx.amount;
      } else {
        if (tx.category === 'bonus') bonusLedger += tx.amount;
        else expense += tx.amount;
      }
    }
    const bonuses = Math.max(bonusLedger, ticketBonuses);
    const netCash = income - bonuses - expense;
    const progressPct =
      round.totalSlots > 0 ? Math.min(100, Math.round((sold / round.totalSlots) * 100)) : 0;

    return {
      sold,
      available,
      totalRemaining,
      income,
      expense,
      bonuses,
      netCash,
      progressPct,
    };
  }, [round.totalSlots, tickets, transactions]);

  const partialTickets = useMemo(() => {
    return tickets.filter((t) => t.remainingAmount > 0).slice(0, 6);
  }, [tickets]);

  const searchMatches = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return [];
    return tickets
      .filter(
        (t) =>
          t.buyerName.toLowerCase().includes(q) ||
          t.buyerPhone.toLowerCase().includes(q) ||
          String(t.ticketNumber) === q
      )
      .slice(0, 6);
  }, [tickets, quickSearch]);

  const startMin = round.startNumber ?? 1;
  const endMax = startMin + round.totalSlots - 1;
  const parsedQuick = useMemo(
    () => parseNumberExpression(quickNumber, startMin, endMax, LOTTERY_LIMITS.MAX_BULK_REGISTER),
    [quickNumber, startMin, endMax]
  );
  const quickTakenList = useMemo(
    () => parsedQuick.numbers.map((n) => ticketsByNumber.get(n)).filter((t): t is Ticket => Boolean(t)),
    [parsedQuick.numbers, ticketsByNumber]
  );
  const quickAvailableCount = parsedQuick.numbers.length - quickTakenList.length;
  const isSingleQuick = parsedQuick.valid && parsedQuick.numbers.length === 1;
  const singleQuickTaken = isSingleQuick ? quickTakenList[0] : undefined;

  return (
    <div className="space-y-6">
      {/* 4-column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500 mb-1">የተሸጠ / ያልተያዘ ዕጣ</p>
          <p className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {metrics.sold} <span className="text-sm font-normal text-slate-500">/ {round.totalSlots}</span>
          </p>
          <div className="mt-3 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 transition-all"
              style={{ width: `${metrics.progressPct}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5 tabular-nums">
            ያልተያዘ ቀሪ: {metrics.available} ዕጣ ({metrics.progressPct}% ተይዟል)
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500 mb-1">የተከፈለ ብር (ጠቅላላ ገቢ)</p>
          <p className="text-2xl font-bold font-mono text-emerald-700 tabular-nums">
            {formatBirr(metrics.income)}
          </p>
          <p className="text-[11px] text-amber-700 mt-3 font-medium tabular-nums">
            ከተሳታፊዎች የሚቀር ቀሪ ብር: {formatBirr(metrics.totalRemaining)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500 mb-1">የወጣ ወጪ እና ቦነስ</p>
          <p className="text-2xl font-bold font-mono text-red-700 tabular-nums">
            {formatBirr(metrics.expense + metrics.bonuses)}
          </p>
          <p className="text-[11px] text-slate-500 mt-3 tabular-nums">
            ቦነስ: {formatBirr(metrics.bonuses)} · ወጪ/ሽልማት: {formatBirr(metrics.expense)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500 mb-1">የተጣራ ቀሪ ሂሳብ (Net)</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums ${
              metrics.netCash >= 0 ? 'text-slate-900' : 'text-red-700'
            }`}
          >
            {formatBirr(metrics.netCash)}
          </p>
          <p className="text-[11px] text-slate-500 mt-3 tabular-nums">
            ዕድለኞች: {winners.length} / {round.winnerCount} · ዋና ሽልማት {formatBirr(round.grandPrize)}
          </p>
        </div>
      </div>

      {/* Main 2-column Control Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Quick Number Availability Checker + Search Buyer */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">ፈጣን ቁጥር ማስመረጫ እና መፈለጊያ</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                ቁጥሩ መያዙን ወይም ነፃ መሆኑን ወዲያውኑ ያረጋግጡ፣ ወይም ተሳታፊ በስምና በስልክ ይፈልጉ።
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('grid')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
            >
              ሙሉ ሰንጠረዥ ክፈት
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-3 pt-1">
            <label className="block text-xs font-medium text-slate-700">
              1. ቁጥር ማስመረጫ ({startMin}–{endMax} · 1-10 · 1/11/42 · 1,11,42)
            </label>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={quickNumber}
                onChange={(e) => setQuickNumber(e.target.value)}
                placeholder="ለምሳሌ 45 ወይም 1-10 ወይም 1/11/42"
                className="w-full sm:flex-1 px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="button"
                disabled={!parsedQuick.valid || (!isSingleQuick && quickAvailableCount === 0)}
                onClick={() => {
                  if (!parsedQuick.valid) return;
                  if (isSingleQuick) {
                    if (singleQuickTaken) onSelectExistingTicket(singleQuickTaken);
                    else onSelectAvailableNumber(parsedQuick.numbers[0]);
                  } else if (quickAvailableCount > 0) {
                    onSelectExpressionRegister(quickNumber.trim());
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                {singleQuickTaken
                  ? 'የተያዘውን ክፈት'
                  : !isSingleQuick && parsedQuick.valid
                  ? `ያልተያዙትን መዝግብ (${quickAvailableCount})`
                  : 'ተሳታፊ መዝግብ'}
              </button>
            </div>

            {quickNumber.trim() !== '' && (
              <div className="text-xs font-medium">
                {!parsedQuick.valid ? (
                  <p className="text-red-600 inline-flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{parsedQuick.error}</span>
                  </p>
                ) : isSingleQuick ? (
                  singleQuickTaken ? (
                    <p className="text-red-700 inline-flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      ቁጥር #{parsedQuick.numbers[0]} የተያዘ ነው — {singleQuickTaken.buyerName} ({singleQuickTaken.buyerPhone})
                    </p>
                  ) : (
                    <p className="text-emerald-700 inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ቁጥር #{parsedQuick.numbers[0]} ያልተያዘ (ነፃ) ነው!
                    </p>
                  )
                ) : (
                  <p className="text-slate-700">
                    <span className="text-emerald-700 font-semibold">{quickAvailableCount} ነፃ</span>
                    {quickTakenList.length > 0 && (
                      <span className="text-red-700 ml-2">
                        · {quickTakenList.length} የተያዙ ({quickTakenList.slice(0, 4).map((t) => `#${t.ticketNumber}`).join(', ')})
                      </span>
                    )}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-3">
            <label className="block text-xs font-medium text-slate-700">
              2. ዕጣ የቆረጡትን በስም ወይም በስልክ ይፈልጉ
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="ስም ወይም ስልክ ቁጥር ይጻፉ..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            {quickSearch.trim() !== '' && (
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {searchMatches.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500">ምንም ተዛማጅ ተሳታፊ አልተገኘም።</p>
                ) : (
                  searchMatches.map((t) => (
                    <div
                      key={t.ticketNumber}
                      className="w-full px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectExistingTicket(t)}
                        className="text-left flex-1 min-w-0"
                      >
                        <span className="font-mono font-bold text-slate-900 mr-2">
                          #{t.ticketNumber}
                        </span>
                        <span className="font-semibold text-slate-900">{t.buyerName}</span>
                        <span className="text-slate-500 font-mono ml-2">{t.buyerPhone}</span>
                      </button>
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono font-semibold ${
                            t.remainingAmount > 0 ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {t.remainingAmount > 0 ? `ቀሪ ${formatBirr(t.remainingAmount)}` : 'ሙሉ ተከፍሏል'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectExistingTicket(t)}
                          title="ኤዲት"
                          className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-100"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        {confirmDeleteNum === t.ticketNumber ? (
                          <button
                            type="button"
                            onClick={() => {
                              void onDeleteTicket(t.ticketNumber);
                              setConfirmDeleteNum(null);
                            }}
                            className="px-2 py-0.5 bg-red-600 text-white text-[10px] font-semibold rounded"
                          >
                            አረጋግጥ
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteNum(t.ticketNumber)}
                            title="ሰርዝ"
                            className="p-1 rounded border border-slate-200 text-slate-500 hover:text-red-700 hover:border-red-300"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Remaining Balance Watchlist & Round Settings */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">ቀሪ ብር ያለባቸው ተሳታፊዎች</h2>
              <button
                type="button"
                onClick={() => onNavigateTab('participants')}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
              >
                ሁሉንም እይ
              </button>
            </div>

            {partialTickets.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                በአሁኑ ጊዜ ቀሪ ክፍያ ያለበት ተሳታፊ የለም።
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {partialTickets.map((t) => (
                  <button
                    key={t.ticketNumber}
                    type="button"
                    onClick={() => onSelectExistingTicket(t)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-amber-50/50 transition-colors text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        <span className="font-mono mr-1.5">#{t.ticketNumber}</span>
                        {t.buyerName}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">{t.buyerPhone}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono font-bold text-amber-700 tabular-nums">
                        ቀሪ {formatBirr(t.remainingAmount)}
                      </p>
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-500">
                        <Coins className="w-3 h-3" />
                        ክፈል
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-slate-200 pt-4 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenRoundConfig}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              የዙር ቅንብር
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('winners')}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold"
            >
              <Award className="w-3.5 h-3.5" />
              ዕድለኞች ({winners.length}/{round.winnerCount})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
