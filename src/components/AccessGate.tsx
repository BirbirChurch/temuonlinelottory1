import React, { useState } from 'react';
import { Banknote, ExternalLink, Eye, EyeOff, Landmark, Loader2, RefreshCw } from 'lucide-react';
import type { User } from 'firebase/auth';
import { normalizePinDigits, verifyAccessPin } from '../services/pinService';

interface AccessGateProps {
  firebaseUser: User | null;
  authReady: boolean;
  pinVerified: boolean;
  onPinVerified: (token: string) => void;
  onRetryFirebaseAuth: () => Promise<void>;
  onResetPin: () => void;
  onOpenCustomerCheckout?: () => void;
  authError: string | null;
  authErrorCode: string | null;
}

export const AccessGate: React.FC<AccessGateProps> = ({
  firebaseUser,
  authReady,
  pinVerified,
  onPinVerified,
  onRetryFirebaseAuth,
  onResetPin,
  onOpenCustomerCheckout,
  authError,
  authErrorCode,
}) => {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [imgError, setImgError] = useState(false);

  const handleSubmitPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (pin.length < 4) {
      setError('እባክዎ 4 አሃዝ መገቢያ ቁልፍ (ለምሳሌ 1234) ያስገቡ።');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await verifyAccessPin(pin);
      if (!result.ok || !result.token) {
        setError(result.error || 'ያስገቡት መገቢያ ቁልፍ ትክክል አይደለም።');
        setPin('');
        return;
      }
      onPinVerified(result.token);
    } catch {
      setError('መገቢያ ቁልፉን ማረጋገጥ አልተቻለም። እባክዎ እንደገና ይሞክሩ።');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryClick = async () => {
    setRetrying(true);
    try {
      await onRetryFirebaseAuth();
    } finally {
      setRetrying(false);
    }
  };

  const isAnonymousDisabledError =
    authErrorCode === 'auth/operation-not-allowed' ||
    authErrorCode === 'auth/admin-restricted-operation';

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="relative aspect-video w-full bg-slate-100 overflow-hidden border-b border-slate-200">
          {!imgError ? (
            <img
              src="/src/assets/images/ethiopian_birr_bundle_1796471818971.jpg"
              alt="100,000 የኢትዮጵያ ብር ኖት"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-500 gap-2">
              <Banknote className="w-8 h-8 text-emerald-700" />
              <span className="text-xs font-mono font-semibold">100,000 ብር</span>
            </div>
          )}
        </div>

        <div className="p-6 sm:p-7 space-y-5 text-center">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 text-balance">
            ተሙ 100 ሺህ በ100 ብር ሎቶሪ
          </h1>

          {!pinVerified ? (
            <form onSubmit={handleSubmitPin} className="space-y-4">
              <div className="relative">
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={8}
                  value={pin}
                  onChange={(e) => {
                    setPin(normalizePinDigits(e.target.value));
                    setError(null);
                  }}
                  placeholder="••••"
                  aria-label="መገቢያ ቁልፍ"
                  className="w-full px-10 py-3 border border-slate-300 rounded-lg font-mono text-lg tracking-[0.4em] text-center text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((prev) => !prev)}
                  aria-label={showPin ? 'ቁልፉን ደብቅ' : 'ቁልፉን አሳይ'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {error && <p className="text-xs text-red-600 font-medium">{error}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-sm font-semibold rounded-lg transition-colors"
              >
                {submitting ? 'በማረጋገጥ ላይ...' : 'ግባ (ባለቤት)'}
              </button>

              {onOpenCustomerCheckout && (
                <div className="pt-3 border-t border-slate-200 space-y-2">
                  <p className="text-[11px] font-medium text-slate-500">
                    ደንበኛ ነዎት? ያልተያዙ ቁጥሮችን መቁረጥ ይፈልጋሉ?
                  </p>
                  <button
                    type="button"
                    onClick={onOpenCustomerCheckout}
                    className="w-full py-2.5 px-3 border border-emerald-700 text-emerald-800 hover:bg-emerald-50 text-xs font-bold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    <Landmark className="w-4 h-4 shrink-0" />
                    ያልተያዙ ቁጥሮችን ይምረጡ እና በባንክ ይክፈሉ
                  </button>
                </div>
              )}
            </form>
          ) : (
            <div className="space-y-4">
              {!authReady || (!firebaseUser && !authError) ? (
                <div className="py-3 flex flex-col items-center gap-2 text-slate-600">
                  <Loader2 className="w-5 h-5 animate-spin text-emerald-700" />
                  <p className="text-xs font-medium">ከFirebase ጋር በመገናኘት ላይ...</p>
                </div>
              ) : authError ? (
                <div className="space-y-3 text-left">
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 space-y-1.5">
                    <p className="font-semibold">{authError}</p>
                    {isAnonymousDisabledError && (
                      <ol className="list-decimal list-inside space-y-1 text-[11px] text-red-800 pt-1">
                        <li>Firebase Console ውስጥ Authentication → Sign-in method ይክፈቱ።</li>
                        <li>Anonymous የሚለውን መርጠው Enable ያድርጉ እና Save ይጫኑ።</li>
                        <li>ከዚያ ከታች «እንደገና ሞክር» የሚለውን ይጫኑ።</li>
                      </ol>
                    )}
                  </div>

                  {isAnonymousDisabledError && (
                    <a
                      href="https://console.firebase.google.com/project/project-6037229264889992307/authentication/providers"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2.5 px-4 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Firebase Console ክፈት (Anonymous አብራ)
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={handleRetryClick}
                    disabled={retrying}
                    className="w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <RefreshCw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} />
                    {retrying ? 'በመሞከር ላይ...' : 'እንደገና ሞክር'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPin('');
                      onResetPin();
                    }}
                    className="w-full py-1.5 text-xs text-slate-500 hover:text-slate-800 text-center"
                  >
                    ወደ መገቢያ ቁልፍ ተመለስ
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
