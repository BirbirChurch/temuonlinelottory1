import React, { useMemo, useState } from 'react';
import { Download, Pencil, Printer, Trash2 } from 'lucide-react';
import type { LotteryRound, Ticket, Transaction, Winner } from '../types/lottery';
import { formatBirr, getEthiopianDateTime } from '../utils/ethiopianCalendar';

interface RoundReportViewProps {
  round: LotteryRound;
  allRounds: LotteryRound[];
  tickets: Ticket[];
  winners: Winner[];
  transactions: Transaction[];
  onSelectRound: (roundId: string) => void;
  onEditRound: (round: LotteryRound) => void;
  onDeleteRound: (roundId: string) => Promise<void>;
}

export const RoundReportView: React.FC<RoundReportViewProps> = ({
  round,
  allRounds,
  tickets,
  winners,
  transactions,
  onSelectRound,
  onEditRound,
  onDeleteRound,
}) => {
  const [confirmDeleteRoundId, setConfirmDeleteRoundId] = useState<string | null>(null);
  const report = useMemo(() => {
    const totalSlots = round.totalSlots;
    const soldCount = tickets.length;
    const availableCount = Math.max(0, totalSlots - soldCount);
    const fullPaidCount = tickets.filter((t) => t.remainingAmount === 0).length;
    const partialCount = tickets.filter((t) => t.remainingAmount > 0 && t.paidAmount > 0).length;
    const unpaidReservedCount = tickets.filter((t) => t.paidAmount === 0).length;

    const totalTicketPaidFromGrid = tickets.reduce((s, t) => s + t.paidAmount, 0);
    const totalRemainingReceivable = tickets.reduce((s, t) => s + t.remainingAmount, 0);
    const totalTicketBonuses = tickets.reduce((s, t) => s + t.bonusAmount, 0);

    let ledgerTicketIncome = 0;
    let ledgerOtherIncome = 0;
    let ledgerBonusExpense = 0;
    let ledgerOperationalExpense = 0;
    let ledgerPrizeExpense = 0;

    for (const tx of transactions) {
      if (tx.type === 'income') {
        if (tx.category === 'other_income') ledgerOtherIncome += tx.amount;
        else ledgerTicketIncome += tx.amount;
      } else {
        if (tx.category === 'bonus') ledgerBonusExpense += tx.amount;
        else if (tx.category === 'prize_payout') ledgerPrizeExpense += tx.amount;
        else ledgerOperationalExpense += tx.amount;
      }
    }

    const totalCollectedCash = ledgerTicketIncome + ledgerOtherIncome;
    const totalBonusesGiven = Math.max(ledgerBonusExpense, totalTicketBonuses);
    const totalExpenses = ledgerOperationalExpense;
    const totalPrizesPaid = ledgerPrizeExpense;

    const totalOutflows = totalBonusesGiven + totalExpenses + totalPrizesPaid;
    const netRemainingBalance = totalCollectedCash - totalOutflows;
    const projectedWithReceivables = netRemainingBalance + totalRemainingReceivable;

    return {
      totalSlots,
      soldCount,
      availableCount,
      fullPaidCount,
      partialCount,
      unpaidReservedCount,
      totalTicketPaidFromGrid,
      totalRemainingReceivable,
      ledgerTicketIncome,
      ledgerOtherIncome,
      totalCollectedCash,
      totalBonusesGiven,
      totalExpenses,
      totalPrizesPaid,
      totalOutflows,
      netRemainingBalance,
      projectedWithReceivables,
    };
  }, [round, tickets, transactions]);

  const nowEth = getEthiopianDateTime();

  const handleExportCsv = () => {
    const rows = [
      ['መግለጫ', 'መጠን / ዋጋ'],
      ['የዙር ስም', round.title],
      ['የሪፖርት ቀን (ኢትዮጵያ)', `${nowEth.formattedDate} ${nowEth.formattedTime}`],
      ['የተወሰነ ጠቅላላ የዕጣ ብዛት', String(report.totalSlots)],
      ['የተሸጠ / የተያዘ ዕጣ ብዛት', String(report.soldCount)],
      ['ያልተያዘ ቀሪ ዕጣ ብዛት', String(report.availableCount)],
      ['ሙሉ የተከፈለ ብዛት', String(report.fullPaidCount)],
      ['በከፊል የተከፈለ ብዛት', String(report.partialCount)],
      ['የተከፈለ ብር (ከዕጣ ሽያጭ)', String(report.ledgerTicketIncome)],
      ['ሌላ የተሰበሰበ ገቢ', String(report.ledgerOtherIncome)],
      ['ጠቅላላ የተሰበሰበ ገቢ', String(report.totalCollectedCash)],
      ['ከተሳታፊዎች የሚቀር ቀሪ ብር', String(report.totalRemainingReceivable)],
      ['የተሰጠ ቦነስ ድምር', String(report.totalBonusesGiven)],
      ['የወጣ ወጪ (አስተዳደር እና ኮሚሽን)', String(report.totalExpenses)],
      ['የተከፈለ የዕድለኞች ሽልማት', String(report.totalPrizesPaid)],
      ['የተጣራ ቀሪ ሂሳብ (ገቢ - ቦነስ - ወጪ - ሽልማት)', String(report.netRemainingBalance)],
    ];

    const csvContent =
      '\uFEFF' + rows.map((r) => r.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `temu-lottery-round-${round.roundNumber}-report.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-base font-bold text-slate-900">በዙር ያለው ማጠቃለያ ሪፖርት</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            የዕጣ ብዛት፣ የተከፈለ ብር፣ የተሰጠ ቦነስ፣ የወጣ ወጪ እና የተጣራ ቀሪ ሂሳብ ሙሉ ዝርዝር።
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            CSV አውርድ
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            ሪፖርት አትም
          </button>
        </div>
      </div>

      {/* Printable Official Report Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <p className="text-xs font-semibold text-emerald-700 mb-1">ተሙ 100 ሺህ በ100 ብር ሎቶሪ</p>
            <h3 className="text-xl font-bold text-slate-900">{round.title}</h3>
            <p className="text-xs text-slate-500 mt-1">
              ዙር #{round.roundNumber} · የተከፈተበት ቀን: {round.ethDateCreated} ({round.ethTimeCreated})
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-xs text-slate-500">የሪፖርቱ ሰዓት (ኢትዮጵያ)</p>
            <p className="text-xs font-semibold text-slate-900">{nowEth.formattedDate}</p>
            <p className="text-sm font-mono font-bold text-emerald-700 tabular-nums">
              {nowEth.formattedTime}
            </p>
          </div>
        </div>

        {/* 1. Ticket Quantities Section */}
        <div>
          <h4 className="text-xs font-bold text-slate-700 mb-3">1. የዕጣ ብዛት ማጠቃለያ</h4>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] text-slate-500">ጠቅላላ የተወሰነ ዕጣ</p>
              <p className="text-lg font-bold font-mono text-slate-900 tabular-nums mt-0.5">
                {report.totalSlots}
              </p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] text-slate-500">የተሸጠ / የተያዘ ዕጣ</p>
              <p className="text-lg font-bold font-mono text-emerald-700 tabular-nums mt-0.5">
                {report.soldCount}
              </p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] text-slate-500">ያልተያዘ ቀሪ ዕጣ</p>
              <p className="text-lg font-bold font-mono text-slate-700 tabular-nums mt-0.5">
                {report.availableCount}
              </p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] text-slate-500">ሙሉ የተከፈለ</p>
              <p className="text-lg font-bold font-mono text-slate-900 tabular-nums mt-0.5">
                {report.fullPaidCount}
              </p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] text-slate-500">ቀሪ ያለባቸው (በከፊል)</p>
              <p className="text-lg font-bold font-mono text-amber-700 tabular-nums mt-0.5">
                {report.partialCount + report.unpaidReservedCount}
              </p>
            </div>
          </div>
        </div>

        {/* 2. Financial Summary Ledger Table */}
        <div>
          <h4 className="text-xs font-bold text-slate-700 mb-3">
            2. የገቢ፣ የተሰጠ ቦነስ፣ የወጣ ወጪ እና የቀሪ ሂሳብ ሰንጠረዥ
          </h4>
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">የሂሳብ ዝርዝር</th>
                  <th className="py-2.5 px-4 text-right">መጠን (ብር)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2.5 px-4 text-slate-800">የተከፈለ ብር (ከዕጣ ሽያጭ እና ቀሪ ክፍያዎች)</td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                    +{formatBirr(report.ledgerTicketIncome)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 text-slate-800">ሌላ ተጨማሪ ገቢ</td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                    +{formatBirr(report.ledgerOtherIncome)}
                  </td>
                </tr>
                <tr className="bg-emerald-50/40 font-semibold">
                  <td className="py-2.5 px-4 text-slate-900">ጠቅላላ የተሰበሰበ ገቢ (Total Paid Income)</td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-800 tabular-nums">
                    {formatBirr(report.totalCollectedCash)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 text-slate-800">የተሰጠ ቦነስ ድምር (Discretionary Bonus)</td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold text-amber-700 tabular-nums">
                    -{formatBirr(report.totalBonusesGiven)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 text-slate-800">የወጣ ወጪ (አስተዳደር እና ኮሚሽን)</td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold text-red-700 tabular-nums">
                    -{formatBirr(report.totalExpenses)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 text-slate-800">
                    የተከፈለ የዕድለኞች ሽልማት ({winners.filter((w) => w.payoutStatus === 'paid').length} / {winners.length})
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold text-red-700 tabular-nums">
                    -{formatBirr(report.totalPrizesPaid)}
                  </td>
                </tr>
                <tr className="bg-slate-900 text-white font-bold text-sm">
                  <td className="py-3.5 px-4">
                    የተጣራ ቀሪ ሂሳብ (የተከፈለ ገቢ - ቦነስ - ወጪ - ሽልማት)
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    {formatBirr(report.netRemainingBalance)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-3 p-3.5 bg-amber-50 border border-amber-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-amber-900 font-medium">
              ከተሳታፊዎች ያልተሰበሰበ ቀሪ ብር ({formatBirr(report.totalRemainingReceivable)}) ሲከፈል የሚጠበቅ ጠቅላላ ቀሪ:
            </span>
            <span className="font-mono font-bold text-amber-950 tabular-nums">
              {formatBirr(report.projectedWithReceivables)}
            </span>
          </div>
        </div>
      </div>

      {/* All Rounds Quick Switcher, Edit & Delete Table */}
      {allRounds.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h4 className="text-sm font-bold text-slate-900">ሁሉም የሎቶሪ ዙሮች ({allRounds.length})</h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">ዙር</th>
                  <th className="py-2.5 px-4">የዕጣ ብዛት</th>
                  <th className="py-2.5 px-4">የዕጣ ዋጋ</th>
                  <th className="py-2.5 px-4">ዕድለኞች</th>
                  <th className="py-2.5 px-4">ሁኔታ</th>
                  <th className="py-2.5 px-4">የተከፈተበት ቀን</th>
                  <th className="py-2.5 px-4 text-right">እርምጃ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allRounds.map((r) => (
                  <tr
                    key={r.id}
                    className={`hover:bg-slate-50 ${r.id === round.id ? 'bg-emerald-50/50' : ''}`}
                  >
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{r.title}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{r.totalSlots}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{formatBirr(r.ticketPrice)}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{r.winnerCount}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-700">
                      {r.status === 'active'
                        ? 'በመካሄድ ላይ'
                        : r.status === 'drawn'
                        ? 'ዕጣ ወጥቷል'
                        : 'ተዘግቷል'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{r.ethDateCreated}</td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {r.id === round.id ? (
                          <span className="text-emerald-700 font-semibold px-2">አሁን የተመረጠ</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSelectRound(r.id)}
                            className="px-2.5 py-1 border border-slate-300 rounded text-slate-700 hover:bg-slate-100 font-medium whitespace-nowrap"
                          >
                            ክፈት
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEditRound(r)}
                          className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded text-slate-700 hover:bg-slate-100 font-semibold whitespace-nowrap"
                        >
                          <Pencil className="w-3 h-3" />
                          ኤዲት
                        </button>
                        {confirmDeleteRoundId === r.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                void onDeleteRound(r.id);
                                setConfirmDeleteRoundId(null);
                              }}
                              className="px-2 py-1 bg-red-600 text-white text-[11px] font-semibold rounded whitespace-nowrap"
                            >
                              አረጋግጥ
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRoundId(null)}
                              className="px-1.5 py-1 text-[11px] text-slate-500 hover:text-slate-900"
                            >
                              ×
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRoundId(r.id)}
                            aria-label={`ዙር ${r.title} ሰርዝ`}
                            title="ዙሩን ሰርዝ"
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
        </div>
      )}
    </div>
  );
};
