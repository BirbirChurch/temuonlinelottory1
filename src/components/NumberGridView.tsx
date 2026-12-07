import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  Dices,
  Layers,
  Pencil,
  Search,
  SlidersHorizontal,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { LOTTERY_LIMITS, type LotteryRound, type Ticket, type Winner } from '../types/lottery';
import { formatBirr } from '../utils/ethiopianCalendar';
import { parseNumberExpression } from '../utils/numberExpression';

interface NumberGridViewProps {
  round: LotteryRound;
  tickets: Ticket[];
  winners: Winner[];
  onSelectAvailableNumber: (num: number) => void;
  onSelectExpressionRegister: (expression: string) => void;
  onSelectExistingTicket: (ticket: Ticket) => void;
  onDeleteTicket: (ticketNumber: number) => Promise<void>;
  onOpenRoundConfig: () => void;
}

type GridFilter = 'all' | 'available' | 'taken' | 'partial' | 'winners';
type PickerMode = 'expression' | 'range';

const PAGE_SIZE = 100;

export const NumberGridView: React.FC<NumberGridViewProps> = ({
  round,
  tickets,
  winners,
  onSelectAvailableNumber,
  onSelectExpressionRegister,
  onSelectExistingTicket,
  onDeleteTicket,
  onOpenRoundConfig,
}) => {
  const startMin = round.startNumber ?? 1;
  const endMax = startMin + round.totalSlots - 1;

  const [filter, setFilter] = useState<GridFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [pickerMode, setPickerMode] = useState<PickerMode>('expression');
  const [exprInput, setExprInput] = useState('');
  const [rangeFromInput, setRangeFromInput] = useState(String(startMin));
  const [rangeToInput, setRangeToInput] = useState(String(Math.min(endMax, startMin + 9)));
  const [activeSubset, setActiveSubset] = useState<number[] | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedCells, setSelectedCells] = useState<number[]>([]);
  const [confirmDeleteNum, setConfirmDeleteNum] = useState<number | null>(null);
  const [page, setPage] = useState(0);

  const ticketsByNumber = useMemo(() => {
    const map = new Map<number, Ticket>();
    for (const t of tickets) {
      map.set(t.ticketNumber, t);
    }
    return map;
  }, [tickets]);

  const winnersByNumber = useMemo(() => {
    const map = new Map<number, Winner>();
    for (const w of winners) {
      map.set(w.ticketNumber, w);
    }
    return map;
  }, [winners]);

  const parsedExpr = useMemo(() => {
    return parseNumberExpression(exprInput, startMin, endMax, LOTTERY_LIMITS.MAX_BULK_REGISTER);
  }, [exprInput, startMin, endMax]);

  const exprStats = useMemo(() => {
    if (!parsedExpr.valid) return { available: [] as number[], taken: [] as Ticket[] };
    const available: number[] = [];
    const taken: Ticket[] = [];
    for (const n of parsedExpr.numbers) {
      const t = ticketsByNumber.get(n);
      if (t) taken.push(t);
      else available.push(n);
    }
    return { available, taken };
  }, [parsedExpr, ticketsByNumber]);

  const rangeFrom = Number.parseInt(rangeFromInput.trim(), 10);
  const rangeTo = Number.parseInt(rangeToInput.trim(), 10);
  const rangeValid =
    Number.isInteger(rangeFrom) &&
    Number.isInteger(rangeTo) &&
    rangeFrom >= startMin &&
    rangeTo <= endMax &&
    rangeFrom <= rangeTo;

  const rangeStats = useMemo(() => {
    if (!rangeValid) return { available: 0, taken: [] as number[] };
    const taken: number[] = [];
    let available = 0;
    const cap = Math.min(rangeTo, rangeFrom + 5000);
    for (let n = rangeFrom; n <= cap; n++) {
      if (ticketsByNumber.has(n)) taken.push(n);
      else available += 1;
    }
    return { available, taken };
  }, [rangeValid, rangeFrom, rangeTo, ticketsByNumber]);

  const filteredNumbers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sourceList: number[] =
      activeSubset !== null
        ? activeSubset
        : Array.from({ length: round.totalSlots }, (_, i) => startMin + i);

    const list: number[] = [];
    for (const n of sourceList) {
      const ticket = ticketsByNumber.get(n);
      const winner = winnersByNumber.get(n);

      if (filter === 'available' && ticket) continue;
      if (filter === 'taken' && !ticket) continue;
      if (filter === 'partial' && (!ticket || ticket.remainingAmount <= 0)) continue;
      if (filter === 'winners' && !winner) continue;

      if (q) {
        const numMatch = String(n) === q || `#${n}`.includes(q) || String(n).includes(q);
        const nameMatch = ticket?.buyerName.toLowerCase().includes(q);
        const phoneMatch = ticket?.buyerPhone.toLowerCase().includes(q);
        if (!numMatch && !nameMatch && !phoneMatch) continue;
      }

      list.push(n);
    }
    return list;
  }, [activeSubset, round.totalSlots, startMin, ticketsByNumber, winnersByNumber, filter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredNumbers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visibleNumbers = filteredNumbers.slice(
    safePage * PAGE_SIZE,
    safePage * PAGE_SIZE + PAGE_SIZE
  );

  const pickRandomAvailable = () => {
    const available: number[] = [];
    for (let n = startMin; n <= endMax; n++) {
      if (!ticketsByNumber.has(n)) available.push(n);
    }
    if (available.length === 0) return;
    const chosen = available[Math.floor(Math.random() * available.length)];
    setExprInput(String(chosen));
  };

  const handleExprSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsedExpr.valid) return;
    if (parsedExpr.numbers.length === 1) {
      const singleNum = parsedExpr.numbers[0];
      const existing = ticketsByNumber.get(singleNum);
      if (existing) onSelectExistingTicket(existing);
      else onSelectAvailableNumber(singleNum);
    } else if (exprStats.available.length > 0) {
      onSelectExpressionRegister(exprInput.trim());
    }
  };

  const toggleCellSelection = (num: number) => {
    setSelectedCells((prev) =>
      prev.includes(num) ? prev.filter((x) => x !== num) : [...prev, num].sort((a, b) => a - b)
    );
  };

  const takenCount = tickets.length;
  const availableCount = Math.max(0, round.totalSlots - takenCount);
  const partialCount = tickets.filter((t) => t.remainingAmount > 0).length;

  return (
    <div className="space-y-5">
      {/* Quick Number / Range / Multi-Select Picker Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              ቁጥር ማስመረጫ እና የተወሰነው ቁጥር ሰንጠረዥ ({startMin.toLocaleString('en-US')} – {endMax.toLocaleString('en-US')})
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              እንደ <span className="font-mono">1-10</span>፣ <span className="font-mono">1/11/42/45</span> ወይም <span className="font-mono">1,11,42,45</span> አይነት በመጻፍ ወይም ከሰንጠረዡ ላይ በመምረጥ መመዝገብ ይችላሉ።
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setPickerMode('expression')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  pickerMode === 'expression' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                ቁጥር / 1-10 / 1/11 / ኮማ
              </button>
              <button
                type="button"
                onClick={() => setPickerMode('range')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  pickerMode === 'range' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                ከዚህ እስከዚህ
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenRoundConfig}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              ክልል ወስን ({round.totalSlots.toLocaleString('en-US')})
            </button>
          </div>
        </div>

        {pickerMode === 'expression' ? (
          <div className="space-y-3">
            <form onSubmit={handleExprSubmit} className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5">
              <input
                type="text"
                value={exprInput}
                onChange={(e) => setExprInput(e.target.value)}
                placeholder="ለምሳሌ: 45 ወይም 1-10 ወይም 1/11/42/45 ወይም 1,11,42"
                className="w-full sm:flex-1 sm:min-w-[260px] px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={pickRandomAvailable}
                  disabled={availableCount === 0}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
                >
                  <Dices className="w-4 h-4" />
                  ነፃ ምረጥ
                </button>
                {parsedExpr.valid && parsedExpr.numbers.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubset(parsedExpr.numbers);
                      setPage(0);
                    }}
                    className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    ሰንጠረዥ ላይ አሳይ
                  </button>
                )}
                <button
                  type="submit"
                  disabled={
                    !parsedExpr.valid ||
                    (parsedExpr.numbers.length > 1 && exprStats.available.length === 0)
                  }
                  className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    parsedExpr.valid && parsedExpr.numbers.length === 1 && exprStats.taken.length === 1
                      ? 'bg-slate-900 hover:bg-slate-800 text-white'
                      : 'bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {parsedExpr.valid && parsedExpr.numbers.length === 1 && exprStats.taken.length === 1
                    ? 'የተያዘውን ክፈት'
                    : parsedExpr.valid && parsedExpr.numbers.length > 1
                    ? `ያልተያዙትን መዝግብ (${exprStats.available.length})`
                    : 'ቁጥሩን መዝግብ'}
                </button>
              </div>
            </form>

            {exprInput.trim() !== '' && (
              <div className="text-xs">
                {!parsedExpr.valid ? (
                  <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium inline-flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{parsedExpr.error}</span>
                  </div>
                ) : parsedExpr.numbers.length === 1 ? (
                  exprStats.taken.length === 1 ? (
                    <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-800 font-medium inline-flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                      <span>
                        ቁጥር <strong className="font-mono">#{parsedExpr.numbers[0]}</strong> የተያዘ ነው — ባለቤት:{' '}
                        <strong>{exprStats.taken[0].buyerName}</strong> ({exprStats.taken[0].buyerPhone})
                      </span>
                    </div>
                  ) : (
                    <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                      <span>
                        ቁጥር <strong className="font-mono">#{parsedExpr.numbers[0]}</strong> ያልተያዘ (ነፃ) ነው
                      </span>
                    </div>
                  )
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-emerald-700 font-medium inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      የተመረጡ {parsedExpr.numbers.length} ቁጥሮች ·{' '}
                      <strong>{exprStats.available.length}</strong> ነፃ
                    </span>
                    {exprStats.taken.length > 0 && (
                      <span className="text-red-700 font-medium inline-flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5" />
                        {exprStats.taken.length} የተያዙ:{' '}
                        <span className="font-mono">
                          {exprStats.taken
                            .slice(0, 5)
                            .map((t) => `#${t.ticketNumber} (${t.buyerName})`)
                            .join(', ')}
                          {exprStats.taken.length > 5 ? '...' : ''}
                        </span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-2.5 sm:gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">ከቁጥር</label>
                <input
                  type="number"
                  min={startMin}
                  max={endMax}
                  value={rangeFromInput}
                  onChange={(e) => setRangeFromInput(e.target.value)}
                  className="w-full sm:w-36 px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">እስከ ቁጥር</label>
                <input
                  type="number"
                  min={startMin}
                  max={endMax}
                  value={rangeToInput}
                  onChange={(e) => setRangeToInput(e.target.value)}
                  className="w-full sm:w-36 px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <button
                type="button"
                disabled={!rangeValid}
                onClick={() => {
                  if (!rangeValid) return;
                  const arr: number[] = [];
                  for (let n = rangeFrom; n <= rangeTo; n++) arr.push(n);
                  setActiveSubset(arr);
                  setPage(0);
                }}
                className="px-3.5 py-2 border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-slate-800 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
              >
                በሰንጠረዥ አሳይ
              </button>

              {round.status !== 'closed' && (
                <button
                  type="button"
                  disabled={!rangeValid || rangeStats.available === 0}
                  onClick={() => {
                    if (!rangeValid) return;
                    onSelectExpressionRegister(`${rangeFrom}-${rangeTo}`);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5" />
                  ያልተያዙትን መዝግብ ({rangeStats.available})
                </button>
              )}
            </div>

            <div className="text-xs">
              {!rangeValid ? (
                <span className="text-red-700 font-medium inline-flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5" />
                  ክልሉ ከ {startMin} እስከ {endMax} እና የመጀመሪያው ቁጥር ከመጨረሻው ያነሰ መሆን አለበት።
                </span>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-emerald-700 font-medium inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    ከ #{rangeFrom} እስከ #{rangeTo}: <strong>{rangeStats.available}</strong> ነፃ
                  </span>
                  {rangeStats.taken.length > 0 && (
                    <span className="text-red-700 font-medium inline-flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5" />
                      {rangeStats.taken.length} የተያዙ:{' '}
                      <span className="font-mono">
                        {rangeStats.taken.slice(0, 6).map((n) => `#${n}`).join(', ')}
                        {rangeStats.taken.length > 6 ? '...' : ''}
                      </span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Filter, Multi-Select Toggle & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full overflow-x-auto">
          {(
            [
              { id: 'all', label: `ሁሉም (${round.totalSlots})` },
              { id: 'available', label: `ያልተያዙ (${availableCount})` },
              { id: 'taken', label: `የተያዙ (${takenCount})` },
              { id: 'partial', label: `ቀሪ ያለባቸው (${partialCount})` },
              { id: 'winners', label: `ዕድለኞች (${winners.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setFilter(item.id);
                setPage(0);
              }}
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

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {round.status !== 'closed' && (
            <button
              type="button"
              onClick={() => {
                setMultiSelectMode((prev) => !prev);
                setSelectedCells([]);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                multiSelectMode
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              {multiSelectMode ? 'ብዙ መምረጫ በርቷል' : 'ብዙ ቁጥሮችን ምረጥ'}
            </button>
          )}

          {activeSubset !== null && (
            <button
              type="button"
              onClick={() => {
                setActiveSubset(null);
                setPage(0);
              }}
              className="px-2.5 py-1.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-mono whitespace-nowrap"
            >
              ማጣሪያ ({activeSubset.length}) ×
            </button>
          )}

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(0);
              }}
              placeholder="በቁጥር፣ በስም ወይም በስልክ ፈልግ..."
              className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>
      </div>

      {/* Multi-Select Floating Bar when cells selected */}
      {multiSelectMode && selectedCells.length > 0 && (
        <div className="bg-slate-900 text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs space-y-0.5">
            <p className="font-bold">
              {selectedCells.length} ያልተያዙ ቁጥሮች ተመርጠዋል
            </p>
            <p className="font-mono text-slate-300 text-[11px] break-words">
              {selectedCells.slice(0, 15).join(', ')}
              {selectedCells.length > 15 ? ` ... (+${selectedCells.length - 15})` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedCells([])}
              className="px-3 py-1.5 border border-slate-600 rounded-lg text-xs text-slate-200 hover:bg-slate-800"
            >
              አጽዳ
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectExpressionRegister(selectedCells.join(', '));
                setSelectedCells([]);
                setMultiSelectMode(false);
              }}
              className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
            >
              የተመረጡትን መዝግብ ({selectedCells.length})
            </button>
          </div>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 px-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-white border border-slate-300 inline-block" />
          ያልተያዘ (ነፃ)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-emerald-100 border border-emerald-400 inline-block" />
          የተያዘ (ሙሉ የተከፈለ)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-amber-100 border border-amber-400 inline-block" />
          የተያዘ (ቀሪ ክፍያ ያለበት)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-yellow-100 border-2 border-yellow-500 inline-block" />
          ዕድለኛ
        </span>
      </div>

      {/* Number Grid */}
      {visibleNumbers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          በተመረጠው ማጣሪያ ምንም የዕጣ ቁጥር አልተገኘም።
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
          {visibleNumbers.map((num) => {
            const ticket = ticketsByNumber.get(num);
            const winner = winnersByNumber.get(num);
            const isPartial = Boolean(ticket && ticket.remainingAmount > 0);
            const isSelectedCell =
              multiSelectMode && !ticket && selectedCells.includes(num);

            let cardClasses =
              'bg-white border border-slate-200 hover:border-emerald-600 text-slate-800';
            if (isSelectedCell) {
              cardClasses =
                'bg-emerald-700 border-2 border-emerald-800 text-white';
            } else if (winner) {
              cardClasses =
                'bg-yellow-50 border-2 border-yellow-500 hover:border-yellow-600 text-slate-900';
            } else if (ticket && isPartial) {
              cardClasses =
                'bg-amber-50/80 border border-amber-300 hover:border-amber-500 text-slate-900';
            } else if (ticket) {
              cardClasses =
                'bg-emerald-50/70 border border-emerald-300 hover:border-emerald-500 text-slate-900';
            }

            return ticket ? (
              <div
                key={num}
                role="button"
                tabIndex={0}
                onClick={() => onSelectExistingTicket(ticket)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectExistingTicket(ticket);
                  }
                }}
                className={`${cardClasses} rounded-lg p-3 text-left transition-colors flex flex-col justify-between min-h-[108px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600`}
              >
                <div className="flex items-center justify-between gap-1 w-full">
                  <span className="font-mono text-xs font-bold tabular-nums">#{num}</span>
                  {winner ? (
                    <span className="text-[10px] font-bold text-yellow-800">
                      {winner.rank}ኛ
                    </span>
                  ) : (
                    <span
                      className={`text-[10px] font-semibold ${
                        isPartial ? 'text-amber-800' : 'text-emerald-800'
                      }`}
                    >
                      {isPartial ? 'ቀሪ' : 'ሙሉ'}
                    </span>
                  )}
                </div>

                <div className="mt-1.5 space-y-0.5 w-full">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {ticket.buyerName}
                  </p>
                  <p className="text-[11px] font-mono text-slate-700 tabular-nums truncate">
                    {ticket.buyerPhone}
                  </p>
                  {(isPartial || ticket.bonusAmount > 0) && (
                    <p
                      className={`text-[10px] font-mono font-medium truncate ${
                        isPartial ? 'text-amber-800' : 'text-emerald-800'
                      }`}
                    >
                      {isPartial
                        ? `ቀሪ: ${formatBirr(ticket.remainingAmount)}`
                        : `ቦነስ: ${formatBirr(ticket.bonusAmount)}`}
                    </p>
                  )}
                </div>

                <div
                  className="mt-2 pt-1.5 border-t border-slate-200/70 flex items-center justify-between gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onSelectExistingTicket(ticket)}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-700 hover:text-emerald-800"
                  >
                    <Pencil className="w-3 h-3" />
                    ኤዲት
                  </button>
                  {confirmDeleteNum === ticket.ticketNumber ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          void onDeleteTicket(ticket.ticketNumber);
                          setConfirmDeleteNum(null);
                        }}
                        className="px-1.5 py-0.5 bg-red-600 text-white text-[10px] font-semibold rounded"
                      >
                        አዎ
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteNum(null)}
                        className="text-[10px] text-slate-500 hover:text-slate-900 px-1"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteNum(ticket.ticketNumber)}
                      className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-red-700 hover:text-red-800"
                    >
                      <Trash2 className="w-3 h-3" />
                      ሰርዝ
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <button
                key={num}
                type="button"
                onClick={() => {
                  if (multiSelectMode) {
                    toggleCellSelection(num);
                  } else {
                    onSelectAvailableNumber(num);
                  }
                }}
                className={`${cardClasses} rounded-lg p-3 text-left transition-colors flex flex-col justify-between min-h-[108px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600`}
              >
                <div className="flex items-center justify-between gap-1 w-full">
                  <span className="font-mono text-xs font-bold tabular-nums">#{num}</span>
                  {isSelectedCell ? (
                    <span className="text-[10px] font-bold">ተመርጧል</span>
                  ) : (
                    <span className="text-[10px] text-slate-400">ነፃ</span>
                  )}
                </div>

                <p
                  className={`text-[10px] mt-2 ${
                    isSelectedCell ? 'text-emerald-100' : 'text-slate-400'
                  }`}
                >
                  {multiSelectMode
                    ? isSelectedCell
                      ? 'ለማንሳት ይጫኑ'
                      : 'ለመምረጥ ይጫኑ'
                    : 'ለመመዝገብ ይጫኑ'}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {/* Pagination for 100+ numbers */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3">
          <span className="text-xs text-slate-600 tabular-nums">
            ገጽ {safePage + 1} ከ {totalPages} · ጠቅላላ {filteredNumbers.length.toLocaleString('en-US')} ቁጥሮች
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              ቀዳሚ
            </button>
            <select
              aria-label="Select number range page"
              value={safePage}
              onChange={(e) => setPage(Number(e.target.value))}
              className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {Array.from({ length: totalPages }, (_, idx) => {
                const firstNum = filteredNumbers[idx * PAGE_SIZE];
                const lastNum =
                  filteredNumbers[Math.min((idx + 1) * PAGE_SIZE - 1, filteredNumbers.length - 1)];
                return (
                  <option key={idx} value={idx}>
                    #{firstNum}–#{lastNum}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              ቀጣይ
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
