import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Coins, Landmark, Trash2, X } from 'lucide-react';
import { ETHIOPIAN_BANKS, getBankByCode } from '../constants/ethiopianBanks';
import { LOTTERY_LIMITS, type LotteryRound, type Ticket } from '../types/lottery';
import { formatBirr, getEthiopianDateTime } from '../utils/ethiopianCalendar';

interface TicketModalProps {
  isOpen: boolean;
  round: LotteryRound;
  canEdit: boolean;
  initialNumber: number | null;
  existingTicket: Ticket | null;
  ticketsByNumber: Map<number, Ticket>;
  onClose: () => void;
  onRegister: (params: {
    ticketNumber: number;
    buyerName: string;
    buyerPhone: string;
    paidAmount: number;
    bonusAmount: number;
    bonusNote: string;
    notes: string;
  }) => Promise<void>;
  onCollectBalance: (ticket: Ticket, additionalPayment: number) => Promise<void>;
  onUpdateTicket: (
    existingTicket: Ticket,
    updates: {
      newTicketNumber: number;
      buyerName: string;
      buyerPhone: string;
      paidAmount: number;
      bonusAmount: number;
      bonusNote: string;
      notes: string;
    }
  ) => Promise<void>;
  onDeleteTicket: (ticketNumber: number) => Promise<void>;
}

export const TicketModal: React.FC<TicketModalProps> = ({
  isOpen,
  round,
  canEdit,
  initialNumber,
  existingTicket,
  ticketsByNumber,
  onClose,
  onRegister,
  onCollectBalance,
  onUpdateTicket,
  onDeleteTicket,
}) => {
  const [ticketNumberInput, setTicketNumberInput] = useState<string>('');
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [paidAmount, setPaidAmount] = useState<string>(String(round.ticketPrice));
  const [bonusAmount, setBonusAmount] = useState<string>('0');
  const [bonusNote, setBonusNote] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentChannel, setPaymentChannel] = useState<'cash' | 'bank'>('cash');
  const [selectedBankCode, setSelectedBankCode] = useState('CBE');
  const [bankReference, setBankReference] = useState('');
  const [balancePayInput, setBalancePayInput] = useState<string>('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setConfirmDelete(false);
    setPaymentChannel('cash');
    setSelectedBankCode('CBE');
    setBankReference('');
    if (existingTicket) {
      setTicketNumberInput(String(existingTicket.ticketNumber));
      setBuyerName(existingTicket.buyerName);
      setBuyerPhone(existingTicket.buyerPhone);
      setPaidAmount(String(existingTicket.paidAmount));
      setBonusAmount(String(existingTicket.bonusAmount));
      setBonusNote(existingTicket.bonusNote || '');
      setNotes(existingTicket.notes || '');
      setBalancePayInput(
        existingTicket.remainingAmount > 0 ? String(existingTicket.remainingAmount) : ''
      );
    } else {
      setTicketNumberInput(initialNumber ? String(initialNumber) : '');
      setBuyerName('');
      setBuyerPhone('');
      setPaidAmount(String(round.ticketPrice));
      setBonusAmount('0');
      setBonusNote('');
      setNotes('');
      setBalancePayInput('');
    }
  }, [isOpen, existingTicket, initialNumber, round.ticketPrice]);

  if (!isOpen) return null;

  const startMin = round.startNumber ?? 1;
  const endMax = startMin + round.totalSlots - 1;
  const parsedNum = Number.parseInt(ticketNumberInput, 10);
  const isValidNum =
    Number.isInteger(parsedNum) && parsedNum >= startMin && parsedNum <= endMax;
  const conflictingTicket =
    isValidNum && (!existingTicket || parsedNum !== existingTicket.ticketNumber)
      ? ticketsByNumber.get(parsedNum)
      : undefined;

  const numericPaid = Math.max(0, Math.min(round.ticketPrice, Number(paidAmount) || 0));
  const computedRemaining = Math.max(0, Number((round.ticketPrice - numericPaid).toFixed(2)));
  const numericBonus = Math.max(0, Number(bonusAmount) || 0);
  const nowEth = getEthiopianDateTime();
  const isLocked = !canEdit;

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidNum) {
      setError(`እባክዎ ከ ${startMin} እስከ ${endMax} ያለ ትክክለኛ የዕጣ ቁጥር ያስገቡ።`);
      return;
    }
    if (conflictingTicket) {
      setError(
        `ቁጥር #${parsedNum} አስቀድሞ በ ${conflictingTicket.buyerName} (${conflictingTicket.buyerPhone}) ተይዟል። ሌላ ያልተያዘ ቁጥር ይምረጡ።`
      );
      return;
    }
    if (!buyerName.trim()) {
      setError('እባክዎ የተሳታፊውን ሙሉ ስም ያስገቡ።');
      return;
    }
    if (buyerPhone.trim().length < LOTTERY_LIMITS.PHONE_MIN) {
      setError('እባክዎ ትክክለኛ ስልክ ቁጥር ያስገቡ (ቢያንስ 4 አሃዝ)።');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const bankSummary =
        paymentChannel === 'bank'
          ? `በባንክ የተከፈለ (${getBankByCode(selectedBankCode).nameAm}${
              bankReference.trim() ? ` · Ref: ${bankReference.trim()}` : ''
            })`
          : '';
      const combinedNotes = [bankSummary, notes.trim()].filter(Boolean).join(' — ');
      await onRegister({
        ticketNumber: parsedNum,
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
        paidAmount: numericPaid,
        bonusAmount: numericBonus,
        bonusNote: bonusNote.trim(),
        notes: combinedNotes,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ምዝገባው አልተሳካም።');
    } finally {
      setSaving(false);
    }
  };

  const handleBalancePayment = async () => {
    if (!existingTicket) return;
    const payVal = Number(balancePayInput) || 0;
    if (payVal <= 0 || payVal > existingTicket.remainingAmount) {
      setError(`የሚከፈለው መጠን ከ 1 እስከ ${existingTicket.remainingAmount} ብር መሆን አለበት።`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onCollectBalance(existingTicket, payVal);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ክፍያው አልተመዘገበም።');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!existingTicket) return;
    if (!isValidNum) {
      setError(`እባክዎ ከ ${startMin} እስከ ${endMax} ያለ ትክክለኛ የዕጣ ቁጥር ያስገቡ።`);
      return;
    }
    if (conflictingTicket) {
      setError(
        `ቁጥር #${parsedNum} አስቀድሞ በ ${conflictingTicket.buyerName} (${conflictingTicket.buyerPhone}) ተይዟል። ሌላ ያልተያዘ ቁጥር ይምረጡ።`
      );
      return;
    }
    if (!buyerName.trim() || buyerPhone.trim().length < LOTTERY_LIMITS.PHONE_MIN) {
      setError('እባክዎ ትክክለኛ ስም እና ስልክ ቁጥር ያስገቡ።');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onUpdateTicket(existingTicket, {
        newTicketNumber: parsedNum,
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
        paidAmount: numericPaid,
        bonusAmount: numericBonus,
        bonusNote: bonusNote.trim(),
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ማስተካከያው አልተሳካም።');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!existingTicket) return;
    setSaving(true);
    setError(null);
    try {
      await onDeleteTicket(existingTicket.ticketNumber);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'መሰረዝ አልተሳካም።');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {existingTicket
                ? `ዕጣ #${existingTicket.ticketNumber} — የቀሪ ክፍያ እና መረጃ መቆጣጠሪያ`
                : 'አዲስ ተሳታፊ እና ዕጣ መመዝገቢያ'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {existingTicket
                ? `የተመዘገበበት ቀን: ${existingTicket.ethDate} · ${existingTicket.ethTime}`
                : `${nowEth.formattedDateShort} · ${nowEth.formattedTime}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-700 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Fast Remaining Balance Collection Section (when editing ticket with remaining balance) */}
          {existingTicket && existingTicket.remainingAmount > 0 && !isLocked && (
            <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-900">
                  ቀሪ ያልተከፈለ ብር: <span className="font-mono">{formatBirr(existingTicket.remainingAmount)}</span>
                </span>
                <span className="text-xs text-amber-800 font-mono">
                  የተከፈለ: {formatBirr(existingTicket.paidAmount)} / {formatBirr(existingTicket.ticketPrice)}
                </span>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={existingTicket.remainingAmount}
                  step="any"
                  value={balancePayInput}
                  onChange={(e) => setBalancePayInput(e.target.value)}
                  className="flex-1 px-3 py-2 bg-white border border-amber-300 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-600"
                  placeholder="የሚከፈለው ቀሪ መጠን"
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleBalancePayment}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Coins className="w-3.5 h-3.5" />
                  ቀሪ ክፍያ መዝግብ
                </button>
              </div>
            </div>
          )}

          <form
            onSubmit={existingTicket ? handleUpdateSubmit : handleRegisterSubmit}
            className="space-y-4"
          >
            {/* Ticket Number Selection & Live Availability Status */}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                የዕጣ ቁጥር (ከ {startMin} እስከ {endMax})
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="number"
                  min={startMin}
                  max={endMax}
                  disabled={isLocked}
                  value={ticketNumberInput}
                  onChange={(e) => {
                    setTicketNumberInput(e.target.value);
                    setError(null);
                  }}
                  placeholder={`ለምሳሌ ${startMin}`}
                  className="w-full sm:w-36 px-3 py-2 border border-slate-300 disabled:bg-slate-100 rounded-lg font-mono text-sm font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                {ticketNumberInput && (!existingTicket || parsedNum !== existingTicket.ticketNumber) && (
                  <div className="text-xs font-medium">
                    {!isValidNum ? (
                      <span className="text-red-600">ከ {startMin} እስከ {endMax} መሆን አለበት</span>
                    ) : conflictingTicket ? (
                      <span className="text-red-700 inline-flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5" />
                        የተያዘ ቁጥር ነው ({conflictingTicket.buyerName})
                      </span>
                    ) : (
                      <span className="text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        ያልተያዘ ነፃ ቁጥር ነው
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  የተሳታፊ ሙሉ ስም *
                </label>
                <input
                  type="text"
                  required
                  maxLength={LOTTERY_LIMITS.NAME_MAX}
                  disabled={isLocked}
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="ለምሳሌ አበበ ከበደ"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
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
                  disabled={isLocked}
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value)}
                  placeholder="0911223344"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            {/* Payment & Remaining Amount */}
            <div className="border-t border-slate-200 pt-4 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">
                  የተከፈለ ብር (የአንድ ዕጣ ዋጋ: <span className="font-mono">{formatBirr(round.ticketPrice)}</span>)
                </label>
                {!isLocked && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPaidAmount(String(round.ticketPrice))}
                      className="px-2 py-1 text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 rounded hover:bg-emerald-100"
                    >
                      ሙሉ ({round.ticketPrice})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaidAmount(String(Math.floor(round.ticketPrice / 2)))}
                      className="px-2 py-1 text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded hover:bg-amber-100"
                    >
                      ግማሽ ({Math.floor(round.ticketPrice / 2)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaidAmount('0')}
                      className="px-2 py-1 text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 rounded hover:bg-slate-200"
                    >
                      0 ብር
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <input
                    type="number"
                    min={0}
                    max={round.ticketPrice}
                    step="any"
                    disabled={isLocked}
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between">
                  <span className="text-xs text-slate-600">ቀሪ ብር:</span>
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      computedRemaining > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatBirr(computedRemaining)}
                  </span>
                </div>
              </div>
            </div>

            {/* Discretionary Bonus */}
            <div className="border-t border-slate-200 pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  ቦነስ በውሳኔ (ብር)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  disabled={isLocked}
                  value={bonusAmount}
                  onChange={(e) => setBonusAmount(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  የቦነስ ምክንያት (አማራጭ)
                </label>
                <input
                  type="text"
                  maxLength={LOTTERY_LIMITS.BONUS_NOTE_MAX}
                  disabled={isLocked}
                  value={bonusNote}
                  onChange={(e) => setBonusNote(e.target.value)}
                  placeholder="ለምሳሌ የቀደመ ደንበኛ ቦነስ"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            {!existingTicket && !isLocked && (
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700 inline-flex items-center gap-1.5">
                    <Landmark className="w-3.5 h-3.5 text-emerald-700" />
                    የክፍያ መንገድ
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPaymentChannel('cash')}
                      className={`px-2.5 py-1 rounded text-xs font-medium border ${
                        paymentChannel === 'cash'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      በጥሬ ገንዘብ
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentChannel('bank')}
                      className={`px-2.5 py-1 rounded text-xs font-medium border ${
                        paymentChannel === 'bank'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      በባንክ ዝውውር
                    </button>
                  </div>
                </div>
                {paymentChannel === 'bank' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      value={selectedBankCode}
                      onChange={(e) => setSelectedBankCode(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    >
                      {ETHIOPIAN_BANKS.map((b) => (
                        <option key={b.code} value={b.code}>
                          {b.nameAm}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      maxLength={LOTTERY_LIMITS.REFERENCE_MAX}
                      value={bankReference}
                      onChange={(e) => setBankReference(e.target.value)}
                      placeholder="FT / Receipt ቁጥር (አማራጭ)"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                ተጨማሪ ማስታወሻ (አማራጭ)
              </label>
              <input
                type="text"
                maxLength={LOTTERY_LIMITS.NOTES_MAX}
                disabled={isLocked}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ማንኛውም ማስታወሻ..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
              {existingTicket ? (
                confirmDelete ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleDelete}
                      className="px-3 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg transition-colors"
                    >
                      አረጋግጥና ሰርዝ
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-3 py-2 text-xs text-slate-600 hover:text-slate-900"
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
                    ዕጣውን ሰርዝ
                  </button>
                )
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 transition-colors"
                >
                  ዝጋ
                </button>
                {!isLocked && (
                  <button
                    type="submit"
                    disabled={saving || Boolean(conflictingTicket)}
                    className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    {saving
                      ? 'በማስቀመጥ ላይ...'
                      : existingTicket
                      ? 'ለውጡን አስቀምጥ'
                      : 'መዝግብ እና ሰንጠረዥ ላይ አስገባ'}
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
