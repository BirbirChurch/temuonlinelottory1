import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { changeAccessPin, normalizePinDigits } from '../services/pinService';

interface ChangePinModalProps {
  isOpen: boolean;
  pinToken: string;
  uid?: string | null;
  onClose: () => void;
  onPinChanged: (newToken: string) => void;
}

export const ChangePinModal: React.FC<ChangePinModalProps> = ({
  isOpen,
  pinToken,
  uid,
  onClose,
  onPinChanged,
}) => {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPins, setShowPins] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setError(null);
    setSuccess(false);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (!/^\d{4,8}$/.test(currentPin)) {
      setError('እባክዎ የአሁኑን መገቢያ ቁልፍ (4–8 አሃዝ) ያስገቡ።');
      return;
    }
    if (!/^\d{4,8}$/.test(newPin)) {
      setError('አዲሱ ቁልፍ ከ4 እስከ 8 አሃዝ ቁጥር ብቻ መሆን አለበት።');
      return;
    }
    if (newPin !== confirmPin) {
      setError('አዲሱ ቁልፍ እና የማረጋገጫ ቁልፉ አይመሳሰሉም።');
      return;
    }
    if (newPin === currentPin) {
      setError('አዲሱ ቁልፍ ከቀድሞው ቁልፍ የተለየ መሆን አለበት።');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const result = await changeAccessPin({
        pinToken,
        currentPin,
        newPin,
        uid,
      });

      if (!result.ok) {
        setError(result.error || 'መገቢያ ቁልፉን መቀየር አልተቻለም።');
        return;
      }

      if (result.token) {
        onPinChanged(result.token);
      }
      setSuccess(true);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
    } catch {
      setError('መገቢያ ቁልፉን መቀየር አልተቻለም። እባክዎ እንደገና ይሞክሩ።');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-900/50" onClick={resetAndClose} />
      <div className="relative bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 sm:p-6 space-y-4 z-10">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-50 text-emerald-700">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">መገቢያ ቁልፍ መቀየሪያ</h2>
              <p className="text-xs text-slate-500">ከ4 እስከ 8 አሃዝ አዲስ የመግቢያ ቁልፍ ያዘጋጁ</p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="ዝጋ"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {success ? (
          <div className="space-y-4 py-2 text-center">
            <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-emerald-50 text-emerald-700 mx-auto">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-emerald-800">
              መገቢያ ቁልፉ በተሳካ ሁኔታ ተቀይሯል!
            </p>
            <p className="text-xs text-slate-500">
              በሚቀጥለው ጊዜ ሲገቡ በአዲሱ ቁልፍ መጠቀም ይችላሉ።
            </p>
            <button
              type="button"
              onClick={resetAndClose}
              className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg"
            >
              እሺ ዝጋ
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="current-pin-input"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                የአሁኑ መገቢያ ቁልፍ
              </label>
              <input
                id="current-pin-input"
                type={showPins ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={8}
                autoFocus
                value={currentPin}
                onChange={(e) => {
                  setCurrentPin(normalizePinDigits(e.target.value));
                  setError(null);
                }}
                placeholder="••••"
                className="w-full px-3 py-2.5 border border-slate-300 rounded-lg font-mono text-sm tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="new-pin-input"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                አዲስ መገቢያ ቁልፍ (4–8 አሃዝ)
              </label>
              <input
                id="new-pin-input"
                type={showPins ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={8}
                value={newPin}
                onChange={(e) => {
                  setNewPin(normalizePinDigits(e.target.value));
                  setError(null);
                }}
                placeholder="••••"
                className="w-full px-3 py-2.5 border border-slate-300 rounded-lg font-mono text-sm tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="confirm-pin-input"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                አዲሱን ቁልፍ በድጋሚ ያስገቡ
              </label>
              <input
                id="confirm-pin-input"
                type={showPins ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={8}
                value={confirmPin}
                onChange={(e) => {
                  setConfirmPin(normalizePinDigits(e.target.value));
                  setError(null);
                }}
                placeholder="••••"
                className="w-full px-3 py-2.5 border border-slate-300 rounded-lg font-mono text-sm tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex items-center justify-between pt-0.5">
              <button
                type="button"
                onClick={() => setShowPins((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900"
              >
                {showPins ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showPins ? 'ቁልፎቹን ደብቅ' : 'ቁልፎቹን አሳይ'}
              </button>
            </div>

            {error && (
              <p className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                ተመለስ
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg transition-colors"
              >
                {submitting ? 'በመቀየር ላይ...' : 'ቁልፉን ቀይር'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
