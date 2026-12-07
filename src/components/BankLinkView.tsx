import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Landmark,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { ETHIOPIAN_BANKS, getBankByCode } from '../constants/ethiopianBanks';
import {
  rejectBankOrder,
  saveRoundBankAccounts,
  subscribePublicRound,
  subscribeRoundBankOrders,
  syncPublicRoundMirror,
  verifyAndApproveBankOrder,
} from '../services/bankOrderService';
import {
  LOTTERY_LIMITS,
  type BankAccountConfig,
  type BankOrder,
  type BankOrderStatus,
  type LotteryRound,
  type PublicRound,
  type Ticket,
} from '../types/lottery';
import { formatBirr } from '../utils/ethiopianCalendar';

interface BankLinkViewProps {
  round: LotteryRound;
  ownerId: string;
  isAdminUser: boolean;
  tickets: Ticket[];
}

export const BankLinkView: React.FC<BankLinkViewProps> = ({
  round,
  ownerId,
  isAdminUser,
  tickets,
}) => {
  const [publicRound, setPublicRound] = useState<PublicRound | null>(null);
  const [publicRoundLoaded, setPublicRoundLoaded] = useState(false);
  const [orders, setOrders] = useState<BankOrder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  // Add / Edit bank account form
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [bankCode, setBankCode] = useState('CBE');
  const [customBankName, setCustomBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [savingBank, setSavingBank] = useState(false);

  // Orders filter & actions
  const [statusFilter, setStatusFilter] = useState<'all' | BankOrderStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Chapa status & auto-verify state
  const [chapaStatus, setChapaStatus] = useState<{
    loaded: boolean;
    configured: boolean;
    mode: 'live' | 'test' | 'unconfigured';
    reason?: string;
  }>({ loaded: false, configured: false, mode: 'unconfigured' });
  const autoCheckedChapaRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    fetch('/api/payments/chapa/status')
      .then((res) => {
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) return null;
        return res.json();
      })
      .then(
        (
          data: {
            ok?: boolean;
            configured?: boolean;
            mode?: 'live' | 'test' | 'unconfigured';
            reason?: string;
          } | null
        ) => {
          if (data?.ok) {
            setChapaStatus({
              loaded: true,
              configured: Boolean(data.configured),
              mode: data.mode ?? 'unconfigured',
              reason: data.reason,
            });
          } else {
            setChapaStatus({ loaded: true, configured: false, mode: 'unconfigured' });
          }
        }
      )
      .catch(() => {
        setChapaStatus({ loaded: true, configured: false, mode: 'unconfigured' });
      });
  }, []);

  useEffect(() => {
    setError(null);
    setPublicRoundLoaded(false);
    const unsub = subscribePublicRound(
      round.id,
      (data) => {
        setPublicRound(data);
        setPublicRoundLoaded(true);
      },
      (err) => {
        setError(err.message);
        setPublicRoundLoaded(true);
      }
    );
    return unsub;
  }, [round.id]);

  useEffect(() => {
    if (!publicRound) {
      setOrders([]);
      return;
    }
    const unsub = subscribeRoundBankOrders(
      round.id,
      ownerId,
      isAdminUser,
      setOrders,
      (err) => setError(err.message)
    );
    return unsub;
  }, [round.id, ownerId, isAdminUser, publicRound]);

  const verifyOrderWithChapa = useCallback(
    async (order: BankOrder, silentIfUnpaid: boolean) => {
      if (!order.referenceNumber) return;
      if (!silentIfUnpaid) {
        setBusyOrderId(order.id);
        setError(null);
        setNotice(null);
      }
      try {
        const res = await fetch(
          `/api/payments/chapa/verify/${encodeURIComponent(order.referenceNumber)}`
        );
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) {
          if (!silentIfUnpaid) setError('የChapa ማረጋገጫ ሰርቨር አልተገኘም።');
          return;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          verified?: boolean;
          paymentStatus?: string;
          amount?: number | null;
          error?: string;
        };
        if (
          data.ok &&
          data.verified &&
          typeof data.amount === 'number' &&
          data.amount >= order.expectedAmount
        ) {
          await verifyAndApproveBankOrder({ round, ownerId, order });
          setNotice(
            `የ ${order.buyerName} የChapa ክፍያ (${order.ticketNumbers.map((n) => `#${n}`).join(', ')}) በChapa ሲስተም ተረጋግጦ በራሱ ተመዝግቧል።`
          );
        } else if (!silentIfUnpaid) {
          setError(
            data.error ||
              `ክፍያው በChapa ገና አልተጠናቀቀም (ሁኔታ: ${data.paymentStatus ?? 'pending'})።`
          );
        }
      } catch {
        if (!silentIfUnpaid) setError('ከChapa ማረጋገጫ ጋር መገናኘት አልተቻለም።');
      } finally {
        if (!silentIfUnpaid) setBusyOrderId(null);
      }
    },
    [round, ownerId]
  );

  // Automatically verify & register pending Chapa orders when Chapa gateway is active
  useEffect(() => {
    if (!chapaStatus.configured || orders.length === 0) return;
    const pendingChapaOrders = orders.filter(
      (o) =>
        o.status === 'pending' &&
        (o.bankCode === 'CHAPA' || o.referenceNumber.startsWith('temu_')) &&
        !autoCheckedChapaRef.current.has(o.id)
    );
    for (const order of pendingChapaOrders) {
      autoCheckedChapaRef.current.add(order.id);
      void verifyOrderWithChapa(order, true);
    }
  }, [chapaStatus.configured, orders, verifyOrderWithChapa]);

  const customerLink = useMemo(() => {
    const url = new URL(window.location.origin + window.location.pathname);
    url.searchParams.set('round', round.id);
    return url.toString();
  }, [round.id]);

  const bankAccounts = publicRound?.bankAccounts ?? [];

  const orderSummary = useMemo(() => {
    let pendingCount = 0;
    let pendingAmount = 0;
    let verifiedCount = 0;
    let verifiedAmount = 0;
    let rejectedCount = 0;
    for (const o of orders) {
      if (o.status === 'pending') {
        pendingCount += 1;
        pendingAmount += o.paidAmount;
      } else if (o.status === 'verified') {
        verifiedCount += 1;
        verifiedAmount += o.paidAmount;
      } else {
        rejectedCount += 1;
      }
    }
    return { pendingCount, pendingAmount, verifiedCount, verifiedAmount, rejectedCount };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.buyerName.toLowerCase().includes(q) ||
        o.buyerPhone.toLowerCase().includes(q) ||
        o.bankName.toLowerCase().includes(q) ||
        o.referenceNumber.toLowerCase().includes(q) ||
        o.ticketNumbers.some((n) => String(n).includes(q))
      );
    });
  }, [orders, statusFilter, searchTerm]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(customerLink);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSyncPublicMirror = async () => {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      await syncPublicRoundMirror(round, tickets);
      setNotice('የደንበኛ ሊንክ እና ያልተያዙ ቁጥሮች ሰንጠረዥ በተሳካ ሁኔታ ተመሳስሏል።');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ማመሳሰል አልተቻለም።');
    } finally {
      setSyncing(false);
    }
  };

  const resetBankForm = () => {
    setEditingBankId(null);
    setBankCode('CBE');
    setCustomBankName('');
    setAccountNumber('');
    setAccountHolderName('');
  };

  const handleStartEditBank = (acc: BankAccountConfig) => {
    setEditingBankId(acc.id);
    const known = ETHIOPIAN_BANKS.some((b) => b.code === acc.bankCode && b.code !== 'OTHER');
    setBankCode(known ? acc.bankCode : 'OTHER');
    setCustomBankName(known ? '' : acc.bankName);
    setAccountNumber(acc.accountNumber);
    setAccountHolderName(acc.accountHolderName);
  };

  const handleSaveBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedAcct = accountNumber.trim();
    if (!cleanedAcct) {
      setError('እባክዎ የባንክ ሂሳብ ወይም የቴሌብር ቁጥር ያስገቡ።');
      return;
    }
    if (!editingBankId && bankAccounts.length >= LOTTERY_LIMITS.MAX_BANK_ACCOUNTS) {
      setError(`ከ ${LOTTERY_LIMITS.MAX_BANK_ACCOUNTS} በላይ የባንክ ሂሳቦችን ማከል አይቻልም።`);
      return;
    }

    const bankDef = getBankByCode(bankCode);
    const resolvedName =
      bankCode === 'OTHER' && customBankName.trim() ? customBankName.trim() : bankDef.nameAm;

    setSavingBank(true);
    setError(null);
    setNotice(null);
    try {
      let nextAccounts: BankAccountConfig[];
      if (editingBankId) {
        nextAccounts = bankAccounts.map((acc) =>
          acc.id === editingBankId
            ? {
                ...acc,
                bankCode,
                bankName: resolvedName,
                accountNumber: cleanedAcct,
                accountHolderName: accountHolderName.trim(),
              }
            : acc
        );
      } else {
        const newAcc: BankAccountConfig = {
          id: `bank_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          bankCode,
          bankName: resolvedName,
          accountNumber: cleanedAcct,
          accountHolderName: accountHolderName.trim(),
          isActive: true,
        };
        nextAccounts = [...bankAccounts, newAcc];
      }

      await saveRoundBankAccounts(round, tickets, nextAccounts);
      resetBankForm();
      setNotice('የባንክ ሂሳቡ ተቀምጧል እና በደንበኛ ሊንኩ ላይ ታይቷል።');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'የባንክ ሂሳቡን ማስቀመጥ አልተቻለም።');
    } finally {
      setSavingBank(false);
    }
  };

  const handleToggleBankActive = async (accId: string) => {
    setError(null);
    try {
      const nextAccounts = bankAccounts.map((acc) =>
        acc.id === accId ? { ...acc, isActive: !acc.isActive } : acc
      );
      await saveRoundBankAccounts(round, tickets, nextAccounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ሁኔታውን መቀየር አልተቻለም።');
    }
  };

  const handleDeleteBankAccount = async (accId: string) => {
    setError(null);
    try {
      const nextAccounts = bankAccounts.filter((acc) => acc.id !== accId);
      await saveRoundBankAccounts(round, tickets, nextAccounts);
      if (editingBankId === accId) resetBankForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'መሰረዝ አልተቻለም።');
    }
  };

  const handleApproveOrder = async (order: BankOrder) => {
    setBusyOrderId(order.id);
    setError(null);
    setNotice(null);
    try {
      await verifyAndApproveBankOrder({ round, ownerId, order });
      setNotice(
        `የ ${order.buyerName} የባንክ ክፍያ (${order.ticketNumbers.map((n) => `#${n}`).join(', ')}) ተረጋግጦ ወደ ዋናው ሰንጠረዥ እና ገቢ ገብቷል።`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ክፍያውን ማረጋገጥ አልተቻለም።');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRejectOrder = async (order: BankOrder) => {
    setBusyOrderId(order.id);
    setError(null);
    setNotice(null);
    try {
      await rejectBankOrder({ roundId: round.id, order });
      setNotice(
        `የ ${order.buyerName} ትዕዛዝ ውድቅ ተደርጓል፤ የተያዙት ቁጥሮች (${order.ticketNumbers.map((n) => `#${n}`).join(', ')}) እንደገና ነፃ ሆነዋል።`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ውድቅ ማድረግ አልተቻለም።');
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-900">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Shareable Customer Link Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-emerald-700" />
              የደንበኞች ዕጣ መቁረጫ እና የባንክ ክፍያ ሊንክ
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              ይህንን ሊንክ ለደንበኞች በቴሌግራም፣ ዋትስአፕ ወይም SMS ሲልኩ ደንበኞች ያልተያዙ ቁጥሮችን በራሳቸው እየመረጡ ለባንክ ቁጥርዎ ክፍያ መፈጸምና ማስመዝገብ ይችላሉ።
            </p>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncPublicMirror()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {publicRound ? 'ቁጥሮችን አመሳስል' : 'ሊንኩን አሁን አንቃ'}
          </button>
        </div>

        {publicRoundLoaded && !publicRound && (
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
            <span>
              ይህ ዙር ገና ለደንበኛ ሊንክ አልተከፈተም። ሊንኩ እንዲሰራ «ሊንኩን አሁን አንቃ» የሚለውን ይጫኑ ወይም ከታች የባንክ ሂሳብ ያክሉ።
            </span>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncPublicMirror()}
              className="px-3.5 py-1.5 bg-amber-700 text-white font-semibold rounded-lg"
            >
              ሊንኩን አንቃ
            </button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            readOnly
            value={customerLink}
            onClick={(e) => (e.target as HTMLInputElement).select()}
            className="flex-1 px-3 py-2.5 bg-slate-50 border border-slate-300 rounded-lg font-mono text-xs text-slate-800 select-all"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedLink ? 'ተቀድቷል' : 'ሊንኩን ቅዳ'}
            </button>
            <a
              href={customerLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              ገጹን እይ
            </a>
          </div>
        </div>

        {/* Chapa Auto-Verification Status */}
        {chapaStatus.loaded && (
          <div
            className={`p-3 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
              chapaStatus.configured
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex items-start gap-2">
              <ShieldCheck
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  chapaStatus.configured ? 'text-emerald-700' : 'text-slate-500'
                }`}
              />
              <div>
                <p className="font-bold">
                  {chapaStatus.configured
                    ? `የChapa ኦንላይን ባንክ ክፍያ እና ራስ-ሰር ማረጋገጫ ንቁ ነው (${
                        chapaStatus.mode === 'test' ? 'Test Mode' : 'Live'
                      })`
                    : 'የChapa ኦንላይን ራስ-ሰር ማረጋገጫ ገና አልነቃም'}
                </p>
                <p className="text-[11px] mt-0.5 opacity-90">
                  {chapaStatus.configured
                    ? 'ደንበኞች በChapa (Telebirr / CBE Birr / Awash / Abyssinia / Dashen / M-Pesa) ሲከፍሉ ሲስተሙ በራሱ አረጋግጦ ዕጣውን ይመዘግባል።'
                    : chapaStatus.reason === 'inactive_or_rejected_by_chapa'
                    ? 'በሰርቨሩ ላይ የተቀመጠው CHAPA_SECRET_KEY በChapa አልጸደቀም ወይም ትክክል አይደለም። የነቃ CHASECK_TEST-... ወይም CHASECK-... ቁልፍ በAI Studio Secrets ውስጥ ሲያስገቡ ራስ-ሰር የChapa ክፍያ ይከፈታል።'
                    : 'የChapa ቀጥታ ክፍያ እንዲሰራ በAI Studio Secrets ውስጥ ትክክለኛ CHAPA_SECRET_KEY (CHASECK_TEST-... ወይም CHASECK-...) ያስገቡ።'}
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Bank Accounts Directory + Editor */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Form to add/edit bank account */}
        <form
          onSubmit={handleSaveBankAccount}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Landmark className="w-4 h-4 text-emerald-700" />
              {editingBankId ? 'የባንክ ሂሳብ ማስተካከያ' : 'የባንክ ሂሳብ መጨመሪያ (ሁሉም ባንኮች)'}
            </h3>
            {editingBankId && (
              <button
                type="button"
                onClick={resetBankForm}
                className="text-xs text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                ሰርዝ
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              የባንክ ወይም የክፍያ ሲስተም ስም *
            </label>
            <select
              value={bankCode}
              onChange={(e) => setBankCode(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {ETHIOPIAN_BANKS.map((bank) => (
                <option key={bank.code} value={bank.code}>
                  {bank.nameAm}
                </option>
              ))}
            </select>
          </div>

          {bankCode === 'OTHER' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                የባንኩ ስም *
              </label>
              <input
                type="text"
                required
                maxLength={LOTTERY_LIMITS.BANK_NAME_MAX}
                value={customBankName}
                onChange={(e) => setCustomBankName(e.target.value)}
                placeholder="የባንኩን ስም ይጻፉ"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              የባንክ ሂሳብ / የቴሌብር ቁጥር *
            </label>
            <input
              type="text"
              required
              maxLength={LOTTERY_LIMITS.ACCOUNT_NUMBER_MAX}
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder={getBankByCode(bankCode).accountHint}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              የሂሳብ ባለቤት ሙሉ ስም
            </label>
            <input
              type="text"
              maxLength={LOTTERY_LIMITS.NAME_MAX}
              value={accountHolderName}
              onChange={(e) => setAccountHolderName(e.target.value)}
              placeholder="ለምሳሌ ተሙ ሎቶሪ / ሙሉ ስም"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <button
            type="submit"
            disabled={savingBank}
            className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            {savingBank
              ? 'በማስቀመጥ ላይ...'
              : editingBankId
              ? 'ለውጡን አስቀምጥ'
              : 'ባንኩን ወደ ሲስተሙ ጨምር'}
          </button>
        </form>

        {/* Configured Bank Accounts List */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              ለደንበኞች የሚታዩ የባንክ ሂሳቦች ({bankAccounts.length})
            </h3>
            <span className="text-[11px] text-slate-500">
              {ETHIOPIAN_BANKS.length} የኢትዮጵያ ባንኮች ዝግጁ ናቸው
            </span>
          </div>

          {bankAccounts.length === 0 ? (
            <div className="p-6 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-600">
              ገና ምንም የባንክ ሂሳብ አልተጨመረም። በግራ በኩል ካሉት የኢትዮጵያ ባንኮች (ንግድ ባንክ፣ ቴሌብር፣ አዋሽ፣ አቢሲኒያ፣ ዳሸን...) መርጠው የሂሳብ ቁጥርዎን ያስገቡ።
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              {bankAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">{acc.bankName}</span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                          acc.isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {acc.isActive ? 'ንቁ' : 'ተዘግቷል'}
                      </span>
                    </div>
                    <p className="text-sm font-mono font-bold text-emerald-800 mt-0.5 tabular-nums">
                      {acc.accountNumber}
                    </p>
                    {acc.accountHolderName && (
                      <p className="text-[11px] text-slate-500">{acc.accountHolderName}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleBankActive(acc.id)}
                      className="px-2.5 py-1.5 border border-slate-200 rounded-md text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {acc.isActive ? 'አቁም' : 'አንቃ'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEditBank(acc)}
                      className="p-1.5 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50"
                      title="ኤዲት"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteBankAccount(acc.id)}
                      className="p-1.5 border border-red-200 rounded-md text-red-700 hover:bg-red-50"
                      title="ሰርዝ"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Customer Bank Orders Queue */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              በሊንክ የተቆረጡ ዕጣዎች እና የባንክ ክፍያ መዝገብ ({orders.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              ደንበኞች በባንክ ሲከፍሉ እዚህ ይመዘገባሉ፤ የባንክ ማረጋገጫ ቁጥሩን (FT) አረጋግጠው ሲያጸድቁ ወዲያውኑ ዋናው የዕጣ ሰንጠረዥ እና ገቢ ላይ ይገባል።
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
              በመጠባበቅ ላይ: {orderSummary.pendingCount} ({formatBirr(orderSummary.pendingAmount)})
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
              የተረጋገጠ: {orderSummary.verifiedCount} ({formatBirr(orderSummary.verifiedAmount)})
            </span>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `ሁሉም (${orders.length})` },
                { id: 'pending', label: `በመረጋገጥ ላይ (${orderSummary.pendingCount})` },
                { id: 'verified', label: `የተረጋገጠ (${orderSummary.verifiedCount})` },
                { id: 'rejected', label: `ውድቅ (${orderSummary.rejectedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  statusFilter === tab.id
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="በስም፣ ስልክ፣ FT ቁጥር ወይም ባንክ ፈልግ..."
              className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="p-8 rounded-lg bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
            እስካሁን በዚህ ሁኔታ የተመዘገበ የባንክ ክፍያ የለም።
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">ደንበኛ</th>
                  <th className="py-2.5 px-3 font-semibold">የተቆረጡ ቁጥሮች</th>
                  <th className="py-2.5 px-3 font-semibold">ባንክ እና ማረጋገጫ (FT)</th>
                  <th className="py-2.5 px-3 font-semibold">የተከፈለ ብር</th>
                  <th className="py-2.5 px-3 font-semibold">ቀን እና ሰዓት</th>
                  <th className="py-2.5 px-3 font-semibold">ሁኔታ</th>
                  <th className="py-2.5 pl-3 font-semibold text-right">እርምጃ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((order) => {
                  const isBusy = busyOrderId === order.id;
                  return (
                    <tr key={order.id} className="align-top">
                      <td className="py-3 pr-3">
                        <p className="font-bold text-slate-900">{order.buyerName}</p>
                        <p className="font-mono text-[11px] text-slate-600">{order.buyerPhone}</p>
                        {order.note && (
                          <p className="text-[11px] text-slate-500 mt-0.5">{order.note}</p>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-mono font-bold text-slate-900">
                          {order.ticketNumbers.map((n) => `#${n}`).join(', ')}
                        </p>
                        <p className="text-[11px] text-slate-500">{order.ticketCount} ዕጣዎች</p>
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-slate-800">{order.bankName}</p>
                        {order.recipientAccountNumber && (
                          <p className="font-mono text-[11px] text-slate-500">
                            ሂሳብ: {order.recipientAccountNumber}
                          </p>
                        )}
                        <p className="font-mono text-[11px] font-bold text-emerald-800">
                          Ref: {order.referenceNumber}
                        </p>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums">
                        <p className="font-bold text-slate-900">{formatBirr(order.paidAmount)}</p>
                        {order.paidAmount < order.expectedAmount && (
                          <p className="text-[11px] text-amber-700">
                            ከ {formatBirr(order.expectedAmount)}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        <p>{order.ethDate}</p>
                        <p className="font-mono text-[11px]">{order.ethTime}</p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {order.status === 'verified' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            ተረጋግጧል
                          </span>
                        ) : order.status === 'rejected' ? (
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
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        {order.status === 'pending' ? (
                          <div className="inline-flex items-center gap-1.5">
                            {chapaStatus.configured &&
                              (order.bankCode === 'CHAPA' ||
                                order.referenceNumber.startsWith('temu_')) && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void verifyOrderWithChapa(order, false)}
                                  className="px-2.5 py-1.5 border border-emerald-600 text-emerald-800 hover:bg-emerald-50 font-semibold rounded-md text-[11px]"
                                >
                                  በChapa አረጋግጥ
                                </button>
                              )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleApproveOrder(order)}
                              className="px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white font-semibold rounded-md text-[11px]"
                            >
                              {isBusy ? 'በመፈጸም ላይ...' : 'አረጋግጥና መዝግብ'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRejectOrder(order)}
                              className="px-2.5 py-1.5 border border-red-200 text-red-700 hover:bg-red-50 font-semibold rounded-md text-[11px]"
                            >
                              ውድቅ
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">ተጠናቋል</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
