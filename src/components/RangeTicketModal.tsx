import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Layers, X } from 'lucide-react';
import { LOTTERY_LIMITS, type LotteryRound, type Ticket } from '../types/lottery';
import { formatBirr, getEthiopianDateTime } from '../utils/ethiopianCalendar';
import { parseNumberExpression } from '../utils/numberExpression';

interface RangeTicketModalProps {
  isOpen: boolean;
  round: LotteryRound;
  initialExpression: string;
  ticketsByNumber: Map<number, Ticket>;
  onClose: () => void;
  onRegisterRange: (params: {
    ticketNumbers: number[];
    buyerName: string;
    buyerPhone: string;
    paidPerTicket: number;
    bonusPerTicket: number;
    bonusNote: string;
    notes: string;
  }) => Promise<void>;
}

export const RangeTicketModal: React.FC<RangeTicketModalProps> = ({
  isOpen,
  round,
  initialExpression,
  ticketsByNumber,
  onClose,
  onRegisterRange,
}) => {
  const startMin = round.startNumber ?? 1;
  const endMax = startMin + round.totalSlots - 1;

  const [expression, setExpression] = useState(initialExpression);
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [paidPerTicket, setPaidPerTicket] = useState(String(round.ticketPrice));
  const [bonusPerTicket, setBonusPerTicket] = useState('0');
  const [bonusNote, setBonusNote] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setExpression(initialExpression);
    setBuyerName('');
    setBuyerPhone('');
    setPaidPerTicket(String(round.ticketPrice));
    setBonusPerTicket('0');
    setBonusNote('');
    setNotes('');
    setError(null);
  }, [isOpen, initialExpression, round.ticketPrice]);

  const analysis = useMemo(() => {
    const parsed = parseNumberExpression(
      expression,
      startMin,
      endMax,
      LOTTERY_LIMITS.MAX_BULK_REGISTER
    );
    if (!parsed.valid) {
      return {
        valid: false,
        message: parsed.error || 'ለምሳሌ 1-10 ወይም 1/11/42/45 ወይም 1, 11, 42, 45 ያስገቡ።',
        available: [] as number[],
        taken: [] as number[],
      };
    }
    const available: number[] = [];
    const taken: number[] = [];
    for (const n of parsed.numbers) {
      if (ticketsByNumber.has(n)) taken.push(n);
      else available.push(n);
    }
    return { valid: true, message: null, available, taken };
  }, [expression, startMin, endMax, ticketsByNumber]);

  if (!isOpen) return null;

  const numericPaidEach = Math.max(0, Math.min(round.ticketPrice, Number(paidPerTicket) || 0));
  const numericBonusEach = Math.max(0, Number(bonusPerTicket) || 0);
  const count = analysis.available.length;
  const totalCost = count * round.ticketPrice;
  const totalPaid = count * numericPaidEach;
  const totalRemaining = Math.max(0, totalCost - totalPaid);
  const nowEth = getEthiopianDateTime();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!analysis.valid) {
      setError(analysis.message);
      return;
    }
    if (count === 0) {
      setError('በተመረጡት ቁጥሮች ውስጥ ምንም ያልተያዘ ነፃ ቁጥር የለም።');
      return;
    }
    if (!buyerName.trim() || buyerPhone.trim().length < LOTTERY_LIMITS.PHONE_MIN) {
      setError('እባክዎ ትክክለኛ ስም እና ስልክ ቁጥር ያስገቡ።');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onRegisterRange({
        ticketNumbers: analysis.available,
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
        paidPerTicket: numericPaidEach,
        bonusPerTicket: numericBonusEach,
        bonusNote: bonusNote.trim(),
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ምዝገባው አልተሳካም።');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden my-6">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-700" />
              የተለያዩ ወይም ተከታታይ ዕጣዎች መመዝገቢያ
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {nowEth.formattedDateShort} · {nowEth.formattedTime}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Flexible Expression Input */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              የዕጣ ቁጥሮች ({startMin} – {endMax})
            </label>
            <input
              type="text"
              required
              value={expression}
              onChange={(e) => {
                setExpression(e.target.value);
                setError(null);
              }}
              placeholder="ለምሳሌ: 1-10 ወይም 1/11/42/45 ወይም 1, 11, 42, 45"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              በጭረት (<span className="font-mono">1-10</span>)፣ በስላሽ (<span className="font-mono">1/11/42/45</span>) ወይም በኮማ (<span className="font-mono">1,11,42,45</span>) መጻፍ ይችላሉ።
            </p>
          </div>

          {/* Availability Summary */}
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
            {!analysis.valid ? (
              <p className="text-red-700 font-medium">{analysis.message}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-emerald-700 font-semibold inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    የሚመዘገቡ ነፃ ቁጥሮች: <span className="font-mono">{count}</span> ዕጣዎች
                  </span>
                  <span className="font-mono font-bold text-slate-900">
                    ጠቅላላ ዋጋ: {formatBirr(totalCost)}
                  </span>
                </div>
                {count > 0 && (
                  <p className="text-[11px] font-mono text-slate-700 break-words">
                    {analysis.available.slice(0, 18).map((n) => `#${n}`).join(', ')}
                    {analysis.available.length > 18 ? ` ... (+${analysis.available.length - 18})` : ''}
                  </p>
                )}
                {analysis.taken.length > 0 && (
                  <p className="text-amber-800">
                    ቀድሞ የተያዙ (ይዘለላሉ):{' '}
                    <span className="font-mono font-semibold">
                      {analysis.taken.slice(0, 10).map((n) => `#${n}`).join(', ')}
                      {analysis.taken.length > 10 ? ` ... (+${analysis.taken.length - 10})` : ''}
                    </span>
                  </p>
                )}
              </>
            )}
          </div>

          {/* Participant Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                የተሳታፊ ሙሉ ስም *
              </label>
              <input
                type="text"
                required
                maxLength={LOTTERY_LIMITS.NAME_MAX}
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="ሙሉ ስም"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                ስልክ ቁጥር *
              </label>
              <input
                type="tel"
                required
                maxLength={LOTTERY_LIMITS.PHONE_MAX}
                value={buyerPhone}
                onChange={(e) => setBuyerPhone(e.target.value)}
                placeholder="09..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {/* Payment & Bonus per ticket */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-200 pt-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                ለአንድ ዕጣ የተከፈለ ብር (ከ {formatBirr(round.ticketPrice)})
              </label>
              <input
                type="number"
                min={0}
                max={round.ticketPrice}
                step="any"
                value={paidPerTicket}
                onChange={(e) => setPaidPerTicket(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <p className="text-[11px] text-slate-500 mt-1 font-mono">
                ድምር የተከፈለ: {formatBirr(totalPaid)} · ቀሪ: {formatBirr(totalRemaining)}
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                ለአንድ ዕጣ ቦነስ በውሳኔ (ብር)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={bonusPerTicket}
                onChange={(e) => setBonusPerTicket(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <p className="text-[11px] text-slate-500 mt-1 font-mono">
                ድምር ቦነስ: {formatBirr(count * numericBonusEach)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">የቦነስ ምክንያት</label>
              <input
                type="text"
                maxLength={LOTTERY_LIMITS.BONUS_NOTE_MAX}
                value={bonusNote}
                onChange={(e) => setBonusNote(e.target.value)}
                placeholder="አማራጭ"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">ማስታወሻ</label>
              <input
                type="text"
                maxLength={LOTTERY_LIMITS.NOTES_MAX}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="አማራጭ"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
            >
              ተመለስ
            </button>
            <button
              type="submit"
              disabled={saving || !analysis.valid || count === 0}
              className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
            >
              {saving ? 'በመመዝገብ ላይ...' : `${count} ዕጣዎችን መዝግብ`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
