import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { LOTTERY_LIMITS, type LotteryRound, type RoundStatus } from '../types/lottery';

interface RoundConfigModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  round: LotteryRound | null;
  nextRoundNumber: number;
  canEditStatus?: boolean;
  onClose: () => void;
  onSave: (values: {
    title: string;
    roundNumber: number;
    startNumber: number;
    totalSlots: number;
    ticketPrice: number;
    grandPrize: number;
    winnerCount: number;
    status?: RoundStatus;
  }) => Promise<void>;
  onDeleteRound?: (roundId: string) => Promise<void>;
}

export const RoundConfigModal: React.FC<RoundConfigModalProps> = ({
  isOpen,
  mode,
  round,
  nextRoundNumber,
  canEditStatus = true,
  onClose,
  onSave,
  onDeleteRound,
}) => {
  const [title, setTitle] = useState('');
  const [roundNumber, setRoundNumber] = useState(nextRoundNumber);
  const [startNumber, setStartNumber] = useState(1);
  const [endNumber, setEndNumber] = useState(1000);
  const [ticketPrice, setTicketPrice] = useState(100);
  const [grandPrize, setGrandPrize] = useState(100000);
  const [winnerCount, setWinnerCount] = useState(1);
  const [status, setStatus] = useState<RoundStatus>('active');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setConfirmDelete(false);
    if (mode === 'edit' && round) {
      const start = round.startNumber ?? 1;
      setTitle(round.title);
      setRoundNumber(round.roundNumber);
      setStartNumber(start);
      setEndNumber(start + round.totalSlots - 1);
      setTicketPrice(round.ticketPrice);
      setGrandPrize(round.grandPrize);
      setWinnerCount(round.winnerCount);
      setStatus(round.status);
    } else {
      setTitle(`ዙር ${nextRoundNumber} - ተሙ 100 ሺህ ሎቶሪ`);
      setRoundNumber(nextRoundNumber);
      setStartNumber(1);
      setEndNumber(1000);
      setTicketPrice(100);
      setGrandPrize(100000);
      setWinnerCount(1);
      setStatus('active');
    }
  }, [isOpen, mode, round, nextRoundNumber]);

  if (!isOpen) return null;

  const computedSlots = endNumber >= startNumber ? endNumber - startNumber + 1 : 0;

  const applyRangePreset = (from: number, to: number) => {
    setStartNumber(from);
    setEndNumber(to);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('እባክዎ የዙሩን ስም ያስገቡ።');
      return;
    }
    if (startNumber < 1 || endNumber > LOTTERY_LIMITS.MAX_TICKET_NUMBER || endNumber < startNumber) {
      setError(
        `የቁጥር ክልሉ ከ 1 እስከ ${LOTTERY_LIMITS.MAX_TICKET_NUMBER.toLocaleString('en-US')} መሆን አለበት።`
      );
      return;
    }
    if (computedSlots < LOTTERY_LIMITS.MIN_SLOTS || computedSlots > LOTTERY_LIMITS.MAX_SLOTS) {
      setError(
        `ጠቅላላ የዕጣ ብዛት (እስከ - ከ + 1) ከ ${LOTTERY_LIMITS.MIN_SLOTS} እስከ ${LOTTERY_LIMITS.MAX_SLOTS.toLocaleString('en-US')} መሆን አለበት።`
      );
      return;
    }
    if (winnerCount < LOTTERY_LIMITS.MIN_WINNERS || winnerCount > LOTTERY_LIMITS.MAX_WINNERS) {
      setError(
        `የዕድለኞች ብዛት ከ ${LOTTERY_LIMITS.MIN_WINNERS} እስከ ${LOTTERY_LIMITS.MAX_WINNERS} መሆን አለበት።`
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        title: title.trim(),
        roundNumber,
        startNumber,
        totalSlots: computedSlots,
        ticketPrice,
        grandPrize,
        winnerCount,
        status: mode === 'edit' ? status : 'active',
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ቅንብሩን ማስቀመጥ አልተቻለም።');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!round || !onDeleteRound) return;
    setSaving(true);
    setError(null);
    try {
      await onDeleteRound(round.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ዙሩን መሰረዝ አልተቻለም።');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            {mode === 'create' ? 'አዲስ የሎቶሪ ዙር ፍጠር' : 'የዙር እና የቁጥር ክልል (ከ — እስከ) ቅንብር'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">የዙሩ ስም</label>
            <input
              type="text"
              required
              maxLength={LOTTERY_LIMITS.TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {/* From - To Range Selector */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">የዕጣ ቁጥር ክልል (ከዚህ እስከዚህ ድረስ)</span>
              <span className="text-xs font-mono font-bold text-emerald-700 tabular-nums">
                {computedSlots.toLocaleString('en-US')} ዕጣዎች
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">ከቁጥር (Start)</label>
                <input
                  type="number"
                  min={1}
                  max={LOTTERY_LIMITS.MAX_TICKET_NUMBER}
                  required
                  value={startNumber}
                  onChange={(e) => setStartNumber(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">እስከ ቁጥር (End)</label>
                <input
                  type="number"
                  min={1}
                  max={LOTTERY_LIMITS.MAX_TICKET_NUMBER}
                  required
                  value={endNumber}
                  onChange={(e) => setEndNumber(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { from: 1, to: 100 },
                { from: 1, to: 500 },
                { from: 1, to: 1000 },
                { from: 1, to: 2000 },
                { from: 1, to: 5000 },
              ].map((preset) => {
                const active = startNumber === preset.from && endNumber === preset.to;
                return (
                  <button
                    key={`${preset.from}-${preset.to}`}
                    type="button"
                    onClick={() => applyRangePreset(preset.from, preset.to)}
                    className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors ${
                      active
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset.from}–{preset.to.toLocaleString('en-US')}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500">
              በአንድ ዙር ከ 5 እስከ 5,000 ዕጣዎችን (ለምሳሌ 1–5000 ወይም 1001–2000) መወሰን ይችላሉ።
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                የአንድ ዕጣ ዋጋ (ብር)
              </label>
              <input
                type="number"
                min={1}
                step="any"
                required
                value={ticketPrice}
                onChange={(e) => setTicketPrice(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                ዋና ሽልማት (ብር)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                required
                value={grandPrize}
                onChange={(e) => setGrandPrize(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                የዕድለኞች ብዛት
              </label>
              <input
                type="number"
                min={LOTTERY_LIMITS.MIN_WINNERS}
                max={LOTTERY_LIMITS.MAX_WINNERS}
                required
                value={winnerCount}
                onChange={(e) => setWinnerCount(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {mode === 'edit' && canEditStatus && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">የዙሩ ሁኔታ</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as RoundStatus)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="active">በመካሄድ ላይ (Active)</option>
                <option value="drawn">ዕጣ ወጥቷል (Drawn)</option>
                <option value="closed">ተዘግቷል (Closed)</option>
              </select>
            </div>
          )}

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between text-xs text-slate-700">
            <span>ሙሉ ቢሸጥ የሚጠበቅ ጠቅላላ ገቢ:</span>
            <span className="font-mono font-bold text-slate-900 tabular-nums">
              {(computedSlots * ticketPrice).toLocaleString('en-US')} ብር
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200">
            {mode === 'edit' && round && onDeleteRound ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleDelete}
                    className="px-3 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg"
                  >
                    አረጋግጥና ዙሩን ሰርዝ
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-2 text-xs text-slate-600 hover:text-slate-900"
                  >
                    ተመለስ
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  ዙሩን ሰርዝ
                </button>
              )
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
              >
                ተመለስ
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
              >
                {saving ? 'በማስቀመጥ ላይ...' : mode === 'create' ? 'ዙሩን ፍጠር' : 'ቅንብሩን አዘምን'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
