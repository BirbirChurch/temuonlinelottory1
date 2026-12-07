import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInAnonymously, type User } from 'firebase/auth';
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Landmark,
  Link2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { auth } from '../firebase';
import { ETHIOPIAN_BANKS, getBankByCode } from '../constants/ethiopianBanks';
import {
  submitCustomerBankOrder,
  subscribeActivePublicRounds,
  subscribeCustomerBankOrders,
  subscribePublicRound,
  subscribePublicSlots,
} from '../services/bankOrderService';
import {
  LOTTERY_LIMITS,
  type BankAccountConfig,
  type BankOrder,
  type PublicRound,
  type PublicSlot,
} from '../types/lottery';
import { formatBirr, getEthiopianDateTime } from '../utils/ethiopianCalendar';
import { parseNumberExpression } from '../utils/numberExpression';

interface CustomerCheckoutPageProps {
  roundId?: string | null;
  onBackToOperator?: () => void;
}

const PAGE_SIZE = 200;

export const CustomerCheckoutPage: React.FC<CustomerCheckoutPageProps> = ({
  roundId: initialRoundId = null,
  onBackToOperator,
}) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const signingInRef = useRef(false);

  const [activeRounds, setActiveRounds] = useState<PublicRound[]>([]);
  const [activeRoundsLoaded, setActiveRoundsLoaded] = useState(false);
  const [chosenRoundId, setChosenRoundId] = useState<string | null>(initialRoundId ?? null);

  const [publicRound, setPublicRound] = useState<PublicRound | null>(null);
  const [roundLoaded, setRoundLoaded] = useState(false);
  const [slots, setSlots] = useState<PublicSlot[]>([]);
  const [myOrders, setMyOrders] = useState<BankOrder[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chapaVerifyMsg, setChapaVerifyMsg] = useState<string | null>(null);

  const [ethClock, setEthClock] = useState(() => getEthiopianDateTime());
  const [pageIndex, setPageIndex] = useState(0);
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [exprInput, setExprInput] = useState('');
  const [exprError, setExprError] = useState<string | null>(null);
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const urlNumsAppliedRef = useRef(false);

  // Form state
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>('');
  const [bankCode, setBankCode] = useState('CBE');
  const [recipientAccountNumber, setRecipientAccountNumber] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [paidAmountEdited, setPaidAmountEdited] = useState(false);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastSubmittedOrder, setLastSubmittedOrder] = useState<BankOrder | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Optional Chapa gateway availability
  const [chapaConfigured, setChapaConfigured] = useState(false);
  const [chapaLoading, setChapaLoading] = useState(false);

  useEffect(() => {
    setChosenRoundId(initialRoundId ?? null);
  }, [initialRoundId]);

  useEffect(() => {
    const timer = window.setInterval(() => setEthClock(getEthiopianDateTime()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    fetch('/api/payments/chapa/status')
      .then((res) => {
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) return null;
        return res.json();
      })
      .then((data: { ok?: boolean; configured?: boolean } | null) => {
        if (data?.ok && data?.configured === true) setChapaConfigured(true);
      })
      .catch(() => {
        // Ignore optional gateway probe failures
      });

    const txRefParam = new URLSearchParams(window.location.search).get('tx_ref')?.trim();
    if (txRefParam && /^[a-zA-Z0-9_-]{4,80}$/.test(txRefParam)) {
      fetch(`/api/payments/chapa/verify/${encodeURIComponent(txRefParam)}`)
        .then((res) => {
          const ct = res.headers.get('content-type') || '';
          if (!res.ok || !ct.includes('application/json')) return null;
          return res.json();
        })
        .then(
          (
            data: {
              ok?: boolean;
              verified?: boolean;
              paymentStatus?: string;
              amount?: number | null;
              method?: string | null;
              reference?: string;
            } | null
          ) => {
            if (data?.ok && (data.verified || data.paymentStatus === 'success')) {
              const refVal = data.reference || txRefParam;
              setReferenceNumber(refVal);
              const amtLabel = data.amount ? ` (${formatBirr(data.amount)})` : '';
              const methodLabel = data.method ? ` · ${data.method}` : '';
              setChapaVerifyMsg(
                `የChapa ክፍያዎ በተሳካ ሁኔታ ተረጋግጧል!${amtLabel}${methodLabel} · Ref: ${refVal} — የመረጧቸው ቁጥሮች በስምዎ ተይዘዋል፤ ሲስተሙ በራሱ ያጸድቃቸዋል።`
              );
            }
          }
        )
        .catch(() => {
          // ignore
        });
    }
  }, []);

  const ensureAnonymousAuth = useCallback(async () => {
    if (auth.currentUser || signingInRef.current) return;
    signingInRef.current = true;
    setAuthError(null);
    try {
      await signInAnonymously(auth);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'ከሲስተሙ ጋር መገናኘት አልተቻለም። እባክዎ እንደገና ይሞክሩ።'
      );
    } finally {
      signingInRef.current = false;
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        void ensureAnonymousAuth();
      }
    });
    return unsub;
  }, [ensureAnonymousAuth]);

  // Discover all active public rounds for round selector / direct URL without ?round=
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const unsub = subscribeActivePublicRounds(
      (list) => {
        setActiveRounds(list);
        setActiveRoundsLoaded(true);
        setChosenRoundId((prev) => {
          if (prev) return prev;
          return list[0]?.roundId ?? null;
        });
      },
      () => {
        setActiveRoundsLoaded(true);
      }
    );
    return unsub;
  }, [authReady, firebaseUser]);

  const effectiveRoundId = chosenRoundId;

  useEffect(() => {
    if (!authReady || !firebaseUser || !effectiveRoundId) {
      if (authReady && firebaseUser && activeRoundsLoaded && !effectiveRoundId) {
        setPublicRound(null);
        setRoundLoaded(true);
      }
      return;
    }
    setLoadError(null);
    setRoundLoaded(false);

    const unsubRound = subscribePublicRound(
      effectiveRoundId,
      (data) => {
        setPublicRound(data);
        setRoundLoaded(true);
      },
      (err) => {
        setLoadError(err.message);
        setRoundLoaded(true);
      }
    );

    const unsubSlots = subscribePublicSlots(
      effectiveRoundId,
      setSlots,
      (err) => setLoadError(err.message)
    );

    const unsubOrders = subscribeCustomerBankOrders(
      effectiveRoundId,
      firebaseUser.uid,
      setMyOrders,
      (err) => setLoadError(err.message)
    );

    return () => {
      unsubRound();
      unsubSlots();
      unsubOrders();
    };
  }, [authReady, firebaseUser, effectiveRoundId, activeRoundsLoaded]);

  const activeBankAccounts = useMemo(
    () => (publicRound?.bankAccounts ?? []).filter((b) => b.isActive),
    [publicRound]
  );

  // Auto-select first active configured bank account
  useEffect(() => {
    if (activeBankAccounts.length > 0 && !selectedBankAccountId) {
      const first = activeBankAccounts[0];
      setSelectedBankAccountId(first.id);
      setBankCode(first.bankCode);
      setRecipientAccountNumber(first.accountNumber);
    }
  }, [activeBankAccounts, selectedBankAccountId]);

  const slotMap = useMemo(() => {
    const map = new Map<number, PublicSlot>();
    for (const s of slots) map.set(s.ticketNumber, s);
    return map;
  }, [slots]);

  // Deselect any numbers that just got taken or reserved by someone else
  useEffect(() => {
    setSelectedNumbers((prev) => prev.filter((num) => !slotMap.has(num)));
  }, [slotMap]);

  // Apply optional ?nums=1,2,3 pre-selection from URL once round & slots are loaded
  useEffect(() => {
    if (!publicRound || urlNumsAppliedRef.current) return;
    urlNumsAppliedRef.current = true;
    const numsParam = new URLSearchParams(window.location.search).get('nums')?.trim();
    if (!numsParam) return;
    const minN = publicRound.startNumber ?? 1;
    const maxN = minN + publicRound.totalSlots - 1;
    const parsed = parseNumberExpression(
      numsParam,
      minN,
      maxN,
      LOTTERY_LIMITS.MAX_CUSTOMER_ORDER_TICKETS
    );
    if (parsed.valid) {
      const freeOnly = parsed.numbers.filter((n) => !slotMap.has(n));
      if (freeOnly.length > 0) setSelectedNumbers(freeOnly);
    }
  }, [publicRound, slotMap]);

  const expectedAmount = useMemo(() => {
    if (!publicRound) return 0;
    return Number((selectedNumbers.length * publicRound.ticketPrice).toFixed(2));
  }, [publicRound, selectedNumbers.length]);

  useEffect(() => {
    if (!paidAmountEdited) {
      setPaidAmountInput(expectedAmount > 0 ? String(expectedAmount) : '');
    }
  }, [expectedAmount, paidAmountEdited]);

  const startMin = publicRound?.startNumber ?? 1;
  const totalSlots = publicRound?.totalSlots ?? 0;
  const endMax = startMin + totalSlots - 1;

  const stats = useMemo(() => {
    let taken = 0;
    let pending = 0;
    for (const s of slots) {
      if (s.status === 'taken') taken += 1;
      else if (s.status === 'pending') pending += 1;
    }
    const free = Math.max(0, totalSlots - taken - pending);
    return { taken, pending, free };
  }, [slots, totalSlots]);

  const totalPages = Math.max(1, Math.ceil(totalSlots / PAGE_SIZE));
  const clampedPage = Math.min(pageIndex, totalPages - 1);

  const visibleNumbers = useMemo(() => {
    if (!publicRound) return [];
    const list: number[] = [];
    const pageStart = startMin + clampedPage * PAGE_SIZE;
    const pageEnd = Math.min(endMax, pageStart + PAGE_SIZE - 1);
    for (let n = pageStart; n <= pageEnd; n++) {
      if (onlyAvailable && slotMap.has(n)) continue;
      list.push(n);
    }
    return list;
  }, [publicRound, startMin, endMax, clampedPage, onlyAvailable, slotMap]);

  const handleToggleNumber = (num: number) => {
    if (!publicRound || publicRound.status !== 'active') return;
    if (slotMap.has(num)) return;
    setSubmitError(null);
    setLastSubmittedOrder(null);
    setSelectedNumbers((prev) => {
      if (prev.includes(num)) {
        return prev.filter((x) => x !== num);
      }
      if (prev.length >= LOTTERY_LIMITS.MAX_CUSTOMER_ORDER_TICKETS) {
        setExprError(
          `በአንድ ትዕዛዝ እስከ ${LOTTERY_LIMITS.MAX_CUSTOMER_ORDER_TICKETS} ቁጥሮች ብቻ መቁረጥ ይቻላል።`
        );
        return prev;
      }
      return [...prev, num].sort((a, b) => a - b);
    });
  };

  const handleApplyExpression = (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicRound) return;
    setExprError(null);
    const parsed = parseNumberExpression(
      exprInput,
      startMin,
      endMax,
      LOTTERY_LIMITS.MAX_CUSTOMER_ORDER_TICKETS
    );
    if (!parsed.valid) {
      setExprError(parsed.error || 'ትክክለኛ ቁጥር ወይም ክልል (ለምሳሌ 1-5 ወይም 12/45) ያስገቡ።');
      return;
    }

    const freeFromExpr = parsed.numbers.filter((n) => !slotMap.has(n));
    const takenFromExpr = parsed.numbers.filter((n) => slotMap.has(n));
    if (freeFromExpr.length === 0) {
      setExprError('በጻፉት ቁጥር ውስጥ ምንም ያልተያዘ ነፃ ቁጥር የለም።');
      return;
    }

    const merged = Array.from(new Set([...selectedNumbers, ...freeFromExpr])).sort((a, b) => a - b);
    if (merged.length > LOTTERY_LIMITS.MAX_CUSTOMER_ORDER_TICKETS) {
      setExprError(
        `በአንድ ትዕዛዝ እስከ ${LOTTERY_LIMITS.MAX_CUSTOMER_ORDER_TICKETS} ቁጥሮች ብቻ መምረጥ ይቻላል።`
      );
      return;
    }

    setSelectedNumbers(merged);
    setExprInput('');
    if (takenFromExpr.length > 0) {
      setExprError(
        `የተያዙ ቁጥሮች ተዘለዋል (${takenFromExpr.slice(0, 5).map((n) => `#${n}`).join(', ')})።`
      );
    }
  };

  const handleSelectBankAccount = (acc: BankAccountConfig) => {
    setSelectedBankAccountId(acc.id);
    setBankCode(acc.bankCode);
    setRecipientAccountNumber(acc.accountNumber);
  };

  const handleCopyAccount = async (acc: BankAccountConfig) => {
    try {
      await navigator.clipboard.writeText(acc.accountNumber);
      setCopiedId(acc.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === acc.id ? null : prev)), 2000);
    } catch {
      // Ignore clipboard permission denial
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !publicRound || !effectiveRoundId) return;
    if (selectedNumbers.length === 0) {
      setSubmitError('እባክዎ መጀመሪያ ከሰንጠረዡ ላይ ቢያንስ አንድ ያልተያዘ ቁጥር ይምረጡ።');
      return;
    }

    const bankDef = getBankByCode(bankCode);
    const chosenAccount = activeBankAccounts.find((a) => a.id === selectedBankAccountId);
    const bankName = chosenAccount?.bankName || bankDef.nameAm;
    const paidAmount = Math.max(1, Number(paidAmountInput) || expectedAmount);

    setSubmitting(true);
    setSubmitError(null);
    setLastSubmittedOrder(null);

    try {
      const order = await submitCustomerBankOrder({
        roundId: effectiveRoundId,
        customerUid: firebaseUser.uid,
        buyerName,
        buyerPhone,
        ticketNumbers: selectedNumbers,
        paidAmount,
        bankCode,
        bankName,
        recipientAccountNumber,
        referenceNumber,
        note,
      });

      setLastSubmittedOrder(order);
      setSelectedNumbers([]);
      setReferenceNumber('');
      setNote('');
      setPaidAmountEdited(false);
      setChapaVerifyMsg(null);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'ክፍያውን መመዝገብ አልተቻለም።');
    } finally {
      setSubmitting(false);
    }
  };

  const handleChapaCheckout = async () => {
    if (!firebaseUser || !publicRound || !effectiveRoundId || selectedNumbers.length === 0) {
      setSubmitError('እባክዎ መጀመሪያ ቁጥሮችን ይምረጡ።');
      return;
    }
    if (!buyerName.trim() || buyerPhone.trim().length < LOTTERY_LIMITS.PHONE_MIN) {
      setSubmitError('በChapa ለመክፈል ስምዎን እና ስልክ ቁጥርዎን ያስገቡ።');
      return;
    }
    setChapaLoading(true);
    setSubmitError(null);
    try {
      const txRef = `temu_${effectiveRoundId.slice(-6)}_${Date.now()}`;
      const numsParam = selectedNumbers.join(',');
      const res = await fetch('/api/payments/chapa/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: expectedAmount,
          phone: buyerPhone.trim(),
          fullName: buyerName.trim(),
          roundId: effectiveRoundId,
          txRef,
          returnUrl: `${window.location.origin}/?round=${encodeURIComponent(effectiveRoundId)}&nums=${encodeURIComponent(numsParam)}&tx_ref=${encodeURIComponent(txRef)}`,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setChapaConfigured(false);
        setSubmitError(
          'የChapa ኦንላይን ጌትዌይ በዚህ አድራሻ ላይ ዝግጁ አይደለም። እባክዎ ከላይ ያለውን «በባንክ መክፈሌን መዝግብ» ቁልፍ በመጠቀም በቀጥታ በባንክ ወይም በቴሌብር ይክፈሉ።'
        );
        return;
      }
      const json = (await res.json()) as { ok?: boolean; checkoutUrl?: string; error?: string };
      if (!res.ok || !json.ok || !json.checkoutUrl) {
        setSubmitError(
          json.error ||
            'የChapa ኦንላይን ጌትዌይ አልተከፈተም። እባክዎ ከላይ ያለውን «በባንክ መክፈሌን መዝግብ» ቁልፍ ይጠቀሙ።'
        );
        return;
      }

      // Lock the chosen numbers before navigating to Chapa checkout so nobody else claims them
      await submitCustomerBankOrder({
        roundId: effectiveRoundId,
        customerUid: firebaseUser.uid,
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
        ticketNumbers: selectedNumbers,
        paidAmount: expectedAmount,
        bankCode: 'CHAPA',
        bankName: 'Chapa ኦንላይን (Telebirr / ሁሉም ባንኮች)',
        recipientAccountNumber: txRef,
        referenceNumber: txRef,
        note: 'በChapa ኦንላይን ክፍያ የተጀመረ',
      });

      window.location.href = json.checkoutUrl;
    } catch (err) {
      setSubmitError(
        err instanceof Error && err.message.includes('ተይዘዋል')
          ? err.message
          : 'ከChapa ጌትዌይ ጋር መገናኘት አልተቻለም። እባክዎ ከላይ ባሉት የባንክ አድራሻዎች ከፍለው «በባንክ መክፈሌን መዝግብ» የሚለውን ይጠቀሙ።'
      );
    } finally {
      setChapaLoading(false);
    }
  };

  const directRoundAddress = useMemo(() => {
    if (!effectiveRoundId) return window.location.origin;
    const url = new URL(window.location.origin + '/');
    url.searchParams.set('round', effectiveRoundId);
    if (selectedNumbers.length > 0) {
      url.searchParams.set('nums', selectedNumbers.join(','));
    }
    return url.toString();
  }, [effectiveRoundId, selectedNumbers]);

  const handleCopyDirectAddress = async () => {
    try {
      await navigator.clipboard.writeText(directRoundAddress);
      setCopiedId('direct-address');
      window.setTimeout(() => setCopiedId((prev) => (prev === 'direct-address' ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExitCustomerView = () => {
    if (onBackToOperator) {
      onBackToOperator();
      return;
    }
    window.location.href = window.location.origin + '/';
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <Landmark className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-emerald-700">ተሙ 100 ሺህ በ100 ብር ሎቶሪ</p>
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {publicRound ? publicRound.title : 'የደንበኞች ዕጣ መቁረጫ እና የባንክ ክፍያ ገጽ'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <div className="hidden sm:flex items-center gap-2 text-slate-600">
              <CalendarClock className="w-4 h-4 text-emerald-700" />
              <span>{ethClock.formattedDateShort}</span>
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {ethClock.formattedTime}
              </span>
            </div>
            <button
              type="button"
              onClick={handleExitCustomerView}
              className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              የአስተዳዳሪ መግቢያ
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {authError && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-red-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{authError}</span>
            </div>
            <button
              type="button"
              onClick={() => void ensureAnonymousAuth()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-700 text-white rounded-lg font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              እንደገና ሞክር
            </button>
          </div>
        )}

        {loadError && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-800">
            <strong>ማስጠንቀቂያ:</strong> {loadError}
          </div>
        )}

        {chapaVerifyMsg && (
          <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-4 flex items-start gap-2.5 text-xs text-emerald-900 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <span>{chapaVerifyMsg}</span>
          </div>
        )}

        {/* Active Rounds Selector & Direct Address Strip */}
        {authReady && firebaseUser && activeRounds.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-slate-600">የተከፈቱ ዙሮች:</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {activeRounds.map((r) => (
                  <button
                    key={r.roundId}
                    type="button"
                    onClick={() => {
                      setChosenRoundId(r.roundId);
                      setSelectedNumbers([]);
                      setSelectedBankAccountId('');
                      setPageIndex(0);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      effectiveRoundId === r.roundId
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {r.title}
                  </button>
                ))}
              </div>
            </div>

            {effectiveRoundId && (
              <button
                type="button"
                onClick={() => void handleCopyDirectAddress()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-slate-50 hover:bg-slate-100 rounded-lg text-xs font-semibold text-slate-800 shrink-0"
              >
                {copiedId === 'direct-address' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    የክፍያ አድራሻ ተቀድቷል
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5 text-emerald-700" />
                    የዚህ ዙር ቀጥታ አድራሻ ቅዳ
                  </>
                )}
              </button>
            )}
          </div>
        )}

        {!authReady || !firebaseUser || !roundLoaded ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
            የሎቶሪ ቁጥሮች እና የባንክ መረጃዎች በመጫን ላይ ናቸው...
          </div>
        ) : !publicRound ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-lg mx-auto text-center space-y-4">
            <AlertCircle className="w-10 h-10 text-amber-600 mx-auto" />
            <h2 className="text-lg font-bold text-slate-900">
              {initialRoundId
                ? 'ይህ የሎቶሪ ሊንክ አልተገኘም ወይም ገና አልተከፈተም'
                : 'አሁን ክፍት የሆነ የሎቶሪ ዙር አልተገኘም'}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              የሎቶሪው አዘጋጅ ከአስተዳዳሪ ገጹ በመግባት ዙሩን ሲከፍቱ ወይም ሲያመሳስሉ፣ ያልተያዙ ቁጥሮች እና የባንክ ክፍያ አድራሻዎች ወዲያውኑ እዚህ ይታያሉ።
            </p>
            <button
              type="button"
              onClick={handleExitCustomerView}
              className="px-4 py-2 bg-emerald-700 text-white text-xs font-semibold rounded-lg"
            >
              ወደ ዋናው ገጽ ተመለስ
            </button>
          </div>
        ) : (
          <>
            {/* Top Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-[11px] font-medium text-slate-500">የአንድ ዕጣ ዋጋ</p>
                <p className="text-lg font-bold font-mono text-slate-900 mt-1 tabular-nums">
                  {formatBirr(publicRound.ticketPrice)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-[11px] font-medium text-slate-500">ታላቁ ሽልማት</p>
                <p className="text-lg font-bold font-mono text-emerald-700 mt-1 tabular-nums">
                  {formatBirr(publicRound.grandPrize)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-[11px] font-medium text-slate-500">ያልተያዙ ነፃ ቁጥሮች</p>
                <p className="text-lg font-bold font-mono text-emerald-700 mt-1 tabular-nums">
                  {stats.free.toLocaleString()} / {totalSlots.toLocaleString()}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-[11px] font-medium text-slate-500">የዙር ሁኔታ</p>
                <p
                  className={`text-sm font-bold mt-1.5 ${
                    publicRound.status === 'active' ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {publicRound.status === 'active'
                    ? 'ክፍት (ቁጥር መቁረጥ ይቻላል)'
                    : publicRound.status === 'drawn'
                    ? 'ዕጣ ወጥቷል'
                    : 'ተዘግቷል'}
                </p>
              </div>
            </div>

            {publicRound.status !== 'active' && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs font-medium text-amber-900">
                ይህ ዙር አሁን ክፍት አይደለም። አዲስ ቁጥር መቁረጥ እና ክፍያ መላክ አይቻልም።
              </div>
            )}

            {lastSubmittedOrder && (
              <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-5 flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs text-emerald-950">
                  <p className="font-bold text-sm">
                    ክፍያዎ በባንክ ተመዝግቧል! ({lastSubmittedOrder.ticketNumbers.map((n) => `#${n}`).join(', ')})
                  </p>
                  <p>
                    የባንክ ስም: <strong>{lastSubmittedOrder.bankName}</strong> · የማረጋገጫ ቁጥር:{' '}
                    <strong className="font-mono">{lastSubmittedOrder.referenceNumber}</strong> · የተከፈለ:{' '}
                    <strong className="font-mono">{formatBirr(lastSubmittedOrder.paidAmount)}</strong>
                  </p>
                  <p className="text-emerald-800">
                    የመረጧቸው ቁጥሮች በስምዎ ተይዘዋል። የሎቶሪው ባለቤት የባንክ መግለጫውን እንዳረጋገጡ ወዲያውኑ ዋናው ሰንጠረዥ ላይ ይገባሉ።
                  </p>
                </div>
              </div>
            )}

            {/* Main 2-Column Interactive Grid + Bank Checkout */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Number Selection Grid */}
              <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">
                      1. ያልተያዙ ዕጣ ቁጥሮችን ይምረጡ (ይቁረጡ)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      ነጭ ቀለም ያላቸውን ቁጥሮች በመንካት ወይም ከታች በመጻፍ መምረጥ ይችላሉ።
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOnlyAvailable((v) => !v)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                        onlyAvailable
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {onlyAvailable ? 'ነፃ ቁጥሮች ብቻ ✓' : 'ነፃ ቁጥሮችን ብቻ አሳይ'}
                    </button>
                  </div>
                </div>

                {/* Quick expression input */}
                <form onSubmit={handleApplyExpression} className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={exprInput}
                    onChange={(e) => {
                      setExprInput(e.target.value);
                      setExprError(null);
                    }}
                    disabled={publicRound.status !== 'active'}
                    placeholder="ቁጥር ይጻፉ (ለምሳሌ: 1-5 ወይም 12/45/88)"
                    className="flex-1 min-w-[200px] px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <button
                    type="submit"
                    disabled={publicRound.status !== 'active' || !exprInput.trim()}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg"
                  >
                    ቁጥሮችን ምረጥ
                  </button>
                  {selectedNumbers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedNumbers([])}
                      className="px-3 py-2 border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-medium rounded-lg"
                    >
                      ምርጫ አጽዳ ({selectedNumbers.length})
                    </button>
                  )}
                </form>

                {exprError && (
                  <p className="text-xs text-red-700 font-medium">{exprError}</p>
                )}

                {/* Legend */}
                <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 border-y border-slate-100 py-2">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded border border-slate-300 bg-white inline-block" />
                    ያልተያዘ ነፃ ({stats.free})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded bg-emerald-700 inline-block" />
                    የመረጡት ({selectedNumbers.length})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded bg-amber-100 border border-amber-300 inline-block" />
                    ክፍያ በመረጋገጥ ላይ ({stats.pending})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded bg-slate-200 inline-block" />
                    ቀድሞ የተያዘ ({stats.taken})
                  </span>
                </div>

                {/* Pagination tabs if large round */}
                {totalPages > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {Array.from({ length: totalPages }, (_, idx) => {
                      const pStart = startMin + idx * PAGE_SIZE;
                      const pEnd = Math.min(endMax, pStart + PAGE_SIZE - 1);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setPageIndex(idx)}
                          className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold border ${
                            clampedPage === idx
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {pStart}–{pEnd}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Number Grid */}
                <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-1.5">
                  {visibleNumbers.map((num) => {
                    const existingSlot = slotMap.get(num);
                    const isSelected = selectedNumbers.includes(num);

                    if (existingSlot?.status === 'taken') {
                      return (
                        <div
                          key={num}
                          title={`ቁጥር #${num} ተይዟል`}
                          className="h-10 rounded-lg bg-slate-200 text-slate-400 font-mono text-xs font-semibold flex items-center justify-center line-through select-none cursor-not-allowed"
                        >
                          {num}
                        </div>
                      );
                    }

                    if (existingSlot?.status === 'pending') {
                      return (
                        <div
                          key={num}
                          title={`ቁጥር #${num} የባንክ ክፍያው በመረጋገጥ ላይ ነው`}
                          className="h-10 rounded-lg bg-amber-100 border border-amber-300 text-amber-800 font-mono text-xs font-semibold flex items-center justify-center select-none cursor-not-allowed"
                        >
                          {num}
                        </div>
                      );
                    }

                    return (
                      <button
                        key={num}
                        type="button"
                        disabled={publicRound.status !== 'active'}
                        onClick={() => handleToggleNumber(num)}
                        className={`h-10 rounded-lg font-mono text-xs font-bold transition-all tabular-nums ${
                          isSelected
                            ? 'bg-emerald-700 text-white ring-2 ring-emerald-500 ring-offset-1 shadow-sm'
                            : 'bg-white border border-slate-300 text-slate-800 hover:border-emerald-600 hover:bg-emerald-50'
                        }`}
                      >
                        {num}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Bank Accounts + Checkout Form */}
              <section className="lg:col-span-5 space-y-4">
                {/* Active Ethiopian Bank Accounts Card */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                      <Landmark className="w-4 h-4 text-emerald-700" />
                      2. ክፍያ የሚፈጸምባቸው የባንክ አድራሻዎች
                    </h2>
                    <span className="text-[11px] font-medium text-emerald-700">
                      ሁሉም የኢትዮጵያ ባንኮች
                    </span>
                  </div>

                  {activeBankAccounts.length === 0 ? (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                      አዘጋጁ የተለየ የባንክ ቁጥር ገና አላስገቡም፤ ነገር ግን ከታች ያለውን ማንኛውንም የኢትዮጵያ ባንክ መርጠው ክፍያዎን መመዝገብ ይችላሉ።
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {activeBankAccounts.map((acc) => {
                        const isPicked = selectedBankAccountId === acc.id;
                        return (
                          <div
                            key={acc.id}
                            onClick={() => handleSelectBankAccount(acc)}
                            className={`p-3 rounded-lg border cursor-pointer transition-colors flex items-center justify-between gap-3 ${
                              isPicked
                                ? 'bg-emerald-50 border-emerald-500'
                                : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 truncate">{acc.bankName}</p>
                              <p className="text-[11px] text-slate-500 mt-0.5">የክፍያ አድራሻ (Account / Wallet):</p>
                              <p className="text-sm font-mono font-bold text-emerald-800 tabular-nums">
                                {acc.accountNumber}
                              </p>
                              {acc.accountHolderName && (
                                <p className="text-[11px] text-slate-600 truncate">
                                  የሂሳብ ባለቤት: {acc.accountHolderName}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCopyAccount(acc);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-[11px] font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
                            >
                              {copiedId === acc.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                  ተቀድቷል
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  አድራሻ ቅዳ
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Payment Submission Form */}
                <form
                  onSubmit={handleSubmitOrder}
                  className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">
                      3. የባንክ ክፍያ መመዝገቢያ
                    </h2>
                    <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums">
                      {formatBirr(expectedAmount)}
                    </span>
                  </div>

                  {/* Selected Numbers Preview */}
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 font-medium">የተመረጡ ዕጣ ቁጥሮች:</span>
                      <span className="font-mono font-bold text-slate-900">
                        {selectedNumbers.length} ዕጣ
                      </span>
                    </div>
                    {selectedNumbers.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        ገና ምንም ቁጥር አልተመረጠም — በግራ በኩል ካለው ሰንጠረዥ ቁጥር ይንኩ።
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {selectedNumbers.map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => handleToggleNumber(n)}
                            title="ለማውጣት ይንኩ"
                            className="px-2 py-0.5 bg-emerald-700 text-white rounded text-xs font-mono font-bold hover:bg-red-600"
                          >
                            #{n} ×
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {submitError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-800">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        ሙሉ ስም *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={LOTTERY_LIMITS.NAME_MAX}
                        value={buyerName}
                        onChange={(e) => setBuyerName(e.target.value)}
                        placeholder="ሙሉ ስምዎን ያስገቡ"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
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

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      ክፍያ የፈጸሙበት ባንክ / ሲስተም *
                    </label>
                    <select
                      value={bankCode}
                      onChange={(e) => {
                        const code = e.target.value;
                        setBankCode(code);
                        const match = activeBankAccounts.find((a) => a.bankCode === code);
                        if (match) {
                          setSelectedBankAccountId(match.id);
                          setRecipientAccountNumber(match.accountNumber);
                        } else {
                          setSelectedBankAccountId('');
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    >
                      {ETHIOPIAN_BANKS.map((bank) => (
                        <option key={bank.code} value={bank.code}>
                          {bank.nameAm}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        የባንክ ሂሳብ ቁጥር (የተላከበት)
                      </label>
                      <input
                        type="text"
                        maxLength={LOTTERY_LIMITS.ACCOUNT_NUMBER_MAX}
                        value={recipientAccountNumber}
                        onChange={(e) => setRecipientAccountNumber(e.target.value)}
                        placeholder="1000... / 09..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        የተከፈለ ብር *
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        step="any"
                        value={paidAmountInput}
                        onChange={(e) => {
                          setPaidAmountEdited(true);
                          setPaidAmountInput(e.target.value);
                        }}
                        placeholder={expectedAmount > 0 ? String(expectedAmount) : '100'}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      የባንክ ደረሰኝ / FT / Transaction ቁጥር *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={LOTTERY_LIMITS.REFERENCE_MAX}
                      value={referenceNumber}
                      onChange={(e) => setReferenceNumber(e.target.value)}
                      placeholder="ለምሳሌ FT24341XYZ ወይም የቴሌብር Receipt ቁጥር"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      ተጨማሪ ማስታወሻ (አማራጭ)
                    </label>
                    <input
                      type="text"
                      maxLength={LOTTERY_LIMITS.NOTES_MAX}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="የላኪ ስም ወይም ማስታወሻ"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      publicRound.status !== 'active' ||
                      selectedNumbers.length === 0
                    }
                    className="w-full py-3 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {submitting
                      ? 'በመመዝገብ ላይ...'
                      : `በባንክ መክፈሌን መዝግብ (${selectedNumbers.length} ዕጣ · ${formatBirr(expectedAmount)})`}
                  </button>

                  {chapaConfigured && (
                    <button
                      type="button"
                      disabled={
                        chapaLoading ||
                        publicRound.status !== 'active' ||
                        selectedNumbers.length === 0
                      }
                      onClick={() => void handleChapaCheckout()}
                      className="w-full py-2.5 border border-emerald-700 text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-2"
                    >
                      <CreditCard className="w-4 h-4" />
                      {chapaLoading
                        ? 'ወደ Chapa በመሄድ ላይ...'
                        : 'በChapa ኦንላይን ቀጥታ ክፈል (CBE / Telebirr / Awash / Abyssinia / Dashen)'}
                    </button>
                  )}
                </form>
              </section>
            </div>

            {/* Customer Submitted Orders Tracker */}
            {myOrders.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-700" />
                  የእርስዎ የባንክ ክፍያ መዝገቦች ({myOrders.length})
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3 font-semibold">የተቆረጡ ቁጥሮች</th>
                        <th className="py-2 px-3 font-semibold">ባንክ እና FT ቁጥር</th>
                        <th className="py-2 px-3 font-semibold">የተከፈለ</th>
                        <th className="py-2 px-3 font-semibold">ቀን እና ሰዓት</th>
                        <th className="py-2 pl-3 font-semibold">ሁኔታ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {myOrders.map((ord) => (
                        <tr key={ord.id}>
                          <td className="py-2.5 pr-3 font-mono font-bold text-slate-900">
                            {ord.ticketNumbers.map((n) => `#${n}`).join(', ')}
                          </td>
                          <td className="py-2.5 px-3">
                            <p className="font-semibold text-slate-800">{ord.bankName}</p>
                            <p className="font-mono text-[11px] text-slate-500">
                              Ref: {ord.referenceNumber}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                            {formatBirr(ord.paidAmount)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            {ord.ethDate} · {ord.ethTime}
                          </td>
                          <td className="py-2.5 pl-3">
                            {ord.status === 'verified' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                ተረጋግጦ ተመዝግቧል
                              </span>
                            ) : ord.status === 'rejected' ? (
                              <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                                <XCircle className="w-3.5 h-3.5" />
                                ውድቅ ተደርጓል
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                                <Clock className="w-3.5 h-3.5" />
                                በመረጋገጥ ላይ
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};
