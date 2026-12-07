import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInAnonymously, type User } from 'firebase/auth';
import {
  Award,
  CalendarClock,
  FileSpreadsheet,
  Grid3X3,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Lock,
  Menu,
  Pencil,
  Plus,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { auth } from './firebase';
import {
  addTransaction,
  collectRemainingBalance,
  createRound,
  deleteRound,
  deleteTicket,
  deleteTransaction,
  deleteWinner,
  markWinnerPaid,
  registerTicket,
  registerTicketRange,
  registerWinner,
  subscribeRoundDetails,
  subscribeRounds,
  updateRoundConfig,
  updateRoundStatus,
  updateTicketDetails,
  updateTransaction,
  updateWinner,
} from './services/lotteryService';
import { ensurePublicRoundMirrorExists } from './services/bankOrderService';
import { syncPinHashFromFirebase, verifyStoredPinToken } from './services/pinService';
import type {
  DashboardTab,
  LotteryRound,
  Ticket,
  Transaction,
  TransactionCategory,
  TransactionType,
  Winner,
} from './types/lottery';
import { formatBirr, getEthiopianDateTime } from './utils/ethiopianCalendar';
import { AccessGate } from './components/AccessGate';
import { BankLinkView } from './components/BankLinkView';
import { ChangePinModal } from './components/ChangePinModal';
import { CustomerCheckoutPage } from './components/CustomerCheckoutPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FinanceView } from './components/FinanceView';
import { NumberGridView } from './components/NumberGridView';
import { OverviewDashboard } from './components/OverviewDashboard';
import { ParticipantsTableView } from './components/ParticipantsTableView';
import { RangeTicketModal } from './components/RangeTicketModal';
import { RoundConfigModal } from './components/RoundConfigModal';
import { RoundReportView } from './components/RoundReportView';
import { TicketModal } from './components/TicketModal';
import { WinnersView } from './components/WinnersView';

const PIN_STORAGE_KEY = 'temu_lottery_pin_token';

function extractFirebaseAuthCode(err: unknown): string | null {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code ?? '');
  }
  return null;
}

function mapFirebaseAuthErrorToAmharic(err: unknown): string {
  const code = extractFirebaseAuthCode(err);
  switch (code) {
    case 'auth/operation-not-allowed':
    case 'auth/admin-restricted-operation':
      return 'በFirebase ውስጥ Anonymous መግቢያ አልተከፈተም።';
    case 'auth/network-request-failed':
      return 'የኢንተርኔት ግንኙነት ችግር አጋጥሟል። እባክዎ ግንኙነትዎን አረጋግጠው እንደገና ይሞክሩ።';
    default:
      return err instanceof Error && err.message
        ? `ከFirebase ጋር መገናኘት አልተቻለም: ${err.message}`
        : 'ከFirebase ጋር መገናኘት አልተቻለም። እባክዎ እንደገና ይሞክሩ።';
  }
}

const NAV_ITEMS: { id: DashboardTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'መቆጣጠሪያ ዳሽቦርድ', icon: LayoutDashboard },
  { id: 'grid', label: 'የቁጥር ሰንጠረዥ', icon: Grid3X3 },
  { id: 'participants', label: 'ተሳታፊዎች እና ቀሪ ክፍያ', icon: Users },
  { id: 'bank', label: 'የባንክ ሲስተም እና ሊንክ', icon: Landmark },
  { id: 'winners', label: 'ዕድለኞች', icon: Award },
  { id: 'finance', label: 'ገቢ እና ወጪ', icon: Wallet },
  { id: 'report', label: 'የዙር ማጠቃለያ ሪፖርት', icon: FileSpreadsheet },
];

function LotteryWorkspace({
  onOpenCustomerCheckout,
}: {
  onOpenCustomerCheckout: () => void;
}) {
  const [pinToken, setPinToken] = useState<string | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);
  const signingInRef = useRef(false);

  const [rounds, setRounds] = useState<LotteryRound[]>([]);
  const [roundsLoaded, setRoundsLoaded] = useState(false);
  const [selectedRoundId, setSelectedRoundId] = useState<string | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [ticketsLoadedRoundId, setTicketsLoadedRoundId] = useState<string | null>(null);
  const syncedMirrorsRef = useRef<Set<string>>(new Set());
  const [winners, setWinners] = useState<Winner[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [ethClock, setEthClock] = useState(() => getEthiopianDateTime());

  // Modals
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [modalInitialNumber, setModalInitialNumber] = useState<number | null>(null);
  const [modalExistingTicket, setModalExistingTicket] = useState<Ticket | null>(null);
  const [rangeExpression, setRangeExpression] = useState<string | null>(null);
  const [roundModalMode, setRoundModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingRoundTarget, setEditingRoundTarget] = useState<LotteryRound | null>(null);
  const [confirmSidebarDeleteRound, setConfirmSidebarDeleteRound] = useState(false);
  const [changePinModalOpen, setChangePinModalOpen] = useState(false);

  // Live Ethiopian clock tick (1s)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setEthClock(getEthiopianDateTime());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Restore PIN session token from sessionStorage on mount
  useEffect(() => {
    let cancelled = false;
    let storedToken: string | null = null;
    try {
      storedToken = sessionStorage.getItem(PIN_STORAGE_KEY);
    } catch {
      storedToken = null;
    }
    if (!storedToken) return;

    verifyStoredPinToken(storedToken)
      .then((valid) => {
        if (cancelled) return;
        if (valid && storedToken) {
          setPinToken(storedToken);
        } else {
          try {
            sessionStorage.removeItem(PIN_STORAGE_KEY);
          } catch {
            // ignore storage errors
          }
        }
      })
      .catch(() => {
        // ignore verification errors on initial restore
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        setAuthError(null);
        setAuthErrorCode(null);
        void syncPinHashFromFirebase(user.uid);
      }
    });
    return unsub;
  }, []);

  const ensureFirebaseSession = useCallback(async () => {
    if (auth.currentUser || signingInRef.current) return;
    signingInRef.current = true;
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      await signInAnonymously(auth);
    } catch (err) {
      setAuthError(mapFirebaseAuthErrorToAmharic(err));
      setAuthErrorCode(extractFirebaseAuthCode(err));
    } finally {
      signingInRef.current = false;
    }
  }, []);

  // Automatically authenticate with Firebase once PIN is verified
  useEffect(() => {
    if (pinToken && authReady && !firebaseUser && !authError) {
      void ensureFirebaseSession();
    }
  }, [pinToken, authReady, firebaseUser, authError, ensureFirebaseSession]);

  const isAdminUser = false;

  // Subscribe to rounds only when both PIN is verified and Firebase user is signed in
  useEffect(() => {
    if (!authReady || !firebaseUser || !pinToken) {
      setRounds([]);
      setRoundsLoaded(false);
      return;
    }

    setFirestoreError(null);
    const unsub = subscribeRounds(
      firebaseUser.uid,
      isAdminUser,
      (list) => {
        setRounds(list);
        setRoundsLoaded(true);
        setSelectedRoundId((prev) => {
          if (prev && list.some((r) => r.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
      },
      (err) => {
        setFirestoreError(err.message);
        setRoundsLoaded(true);
      }
    );
    return unsub;
  }, [authReady, firebaseUser, pinToken, isAdminUser]);

  const activeRound = useMemo(
    () => rounds.find((r) => r.id === selectedRoundId) ?? rounds[0] ?? null,
    [rounds, selectedRoundId]
  );

  const activeRoundId = activeRound?.id ?? null;

  // Subscribe to active round subcollections (tickets, winners, transactions)
  useEffect(() => {
    if (!authReady || !firebaseUser || !pinToken || !activeRoundId) {
      setTickets([]);
      setTicketsLoadedRoundId(null);
      setWinners([]);
      setTransactions([]);
      return;
    }

    setFirestoreError(null);
    const roundIdForSub = activeRoundId;
    const unsub = subscribeRoundDetails(
      roundIdForSub,
      firebaseUser.uid,
      isAdminUser,
      (list) => {
        setTickets(list);
        setTicketsLoadedRoundId(roundIdForSub);
      },
      setWinners,
      setTransactions,
      (err) => setFirestoreError(err.message)
    );
    return unsub;
  }, [authReady, firebaseUser, pinToken, activeRoundId, isAdminUser]);

  // Automatically ensure the active round has a public mirror so its shareable customer link works immediately
  useEffect(() => {
    if (!authReady || !firebaseUser || !pinToken || !activeRound) return;
    if (ticketsLoadedRoundId !== activeRound.id) return;
    if (syncedMirrorsRef.current.has(activeRound.id)) return;
    syncedMirrorsRef.current.add(activeRound.id);
    void ensurePublicRoundMirrorExists(activeRound, tickets);
  }, [authReady, firebaseUser, pinToken, activeRound, ticketsLoadedRoundId, tickets]);

  const ticketsByNumber = useMemo(() => {
    const map = new Map<number, Ticket>();
    for (const t of tickets) map.set(t.ticketNumber, t);
    return map;
  }, [tickets]);

  const handlePinVerified = (token: string) => {
    setPinToken(token);
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      sessionStorage.setItem(PIN_STORAGE_KEY, token);
    } catch {
      // ignore storage errors
    }
    void ensureFirebaseSession();
  };

  const handleLockApp = () => {
    setPinToken(null);
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      sessionStorage.removeItem(PIN_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  };

  if (!pinToken || !firebaseUser) {
    return (
      <AccessGate
        firebaseUser={firebaseUser}
        authReady={authReady}
        pinVerified={Boolean(pinToken)}
        onPinVerified={handlePinVerified}
        onRetryFirebaseAuth={ensureFirebaseSession}
        onResetPin={handleLockApp}
        onOpenCustomerCheckout={onOpenCustomerCheckout}
        authError={authError}
        authErrorCode={authErrorCode}
      />
    );
  }

  const nextRoundNumber =
    rounds.length > 0 ? Math.max(...rounds.map((r) => r.roundNumber)) + 1 : 1;

  const openAvailableTicketModal = (num: number | null) => {
    setModalExistingTicket(null);
    setModalInitialNumber(num);
    setTicketModalOpen(true);
  };

  const openExistingTicketModal = (ticket: Ticket) => {
    setModalExistingTicket(ticket);
    setModalInitialNumber(ticket.ticketNumber);
    setTicketModalOpen(true);
  };

  const handleCreateQuickDefaultRound = async () => {
    const created = await createRound({
      ownerId: firebaseUser.uid,
      title: `ዙር ${nextRoundNumber} - ተሙ 100 ሺህ በ100 ብር ሎቶሪ`,
      roundNumber: nextRoundNumber,
      totalSlots: 1000,
      ticketPrice: 100,
      grandPrize: 100000,
      winnerCount: 1,
    });
    setSelectedRoundId(created.id);
  };

  const handleOpenEditRound = (roundToEdit: LotteryRound) => {
    setEditingRoundTarget(roundToEdit);
    setRoundModalMode('edit');
  };

  const handleDeleteRound = async (roundId: string) => {
    if (selectedRoundId === roundId) {
      const next = rounds.find((r) => r.id !== roundId);
      setSelectedRoundId(next?.id ?? null);
    }
    setConfirmSidebarDeleteRound(false);
    await deleteRound(roundId, firebaseUser.uid, isAdminUser);
  };

  const canEditActiveRound = Boolean(
    activeRound && (isAdminUser || activeRound.status !== 'closed')
  );

  return (
    <div className="min-h-screen bg-slate-50 flex text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 shrink-0 justify-between">
        <div className="p-5 space-y-6">
          <div>
            <p className="text-xs font-semibold text-emerald-700">ተሙ ሎቶሪ</p>
            <p className="text-base font-bold text-slate-900 mt-0.5">100 ሺህ በ100 ብር</p>
          </div>

          {/* Round Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="round-select" className="text-[11px] font-semibold text-slate-500">
                የተመረጠ ዙር
              </label>
              <button
                type="button"
                onClick={() => {
                  setEditingRoundTarget(null);
                  setRoundModalMode('create');
                }}
                className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
              >
                + አዲስ ዙር
              </button>
            </div>
            <select
              id="round-select"
              value={activeRound?.id ?? ''}
              onChange={(e) => {
                setSelectedRoundId(e.target.value);
                setConfirmSidebarDeleteRound(false);
              }}
              disabled={rounds.length === 0}
              className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-medium bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {rounds.length === 0 ? (
                <option value="">ምንም ዙር የለም</option>
              ) : (
                rounds.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))
              )}
            </select>
            {activeRound && (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => handleOpenEditRound(activeRound)}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 border border-slate-200 rounded-md text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Pencil className="w-3 h-3" />
                  ዙር ኤዲት
                </button>
                {confirmSidebarDeleteRound ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleDeleteRound(activeRound.id)}
                      className="px-2 py-1.5 bg-red-600 text-white text-[11px] font-semibold rounded-md"
                    >
                      አረጋግጥ
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmSidebarDeleteRound(false)}
                      className="px-1.5 py-1.5 text-[11px] text-slate-500"
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmSidebarDeleteRound(true)}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 border border-slate-200 rounded-md text-[11px] font-semibold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="w-3 h-3" />
                    ሰርዝ
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Sidebar Nav */}
          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-emerald-50 text-emerald-800 font-semibold'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Bottom: Ethiopian Live Clock & Operator Controls */}
        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <CalendarClock className="w-3.5 h-3.5 text-emerald-700" />
              የኢትዮጵያ ቀን እና ሰዓት
            </div>
            <p className="text-xs font-semibold text-slate-900">{ethClock.formattedDate}</p>
            <p className="text-sm font-mono font-bold text-emerald-700 tabular-nums">
              {ethClock.formattedTimeWithSeconds}
            </p>
          </div>

          <div className="text-[11px] text-slate-500 truncate px-1">
            Firebase ዳታቤዝ ተገናኝቷል
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setChangePinModalOpen(true)}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-2 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              ቁልፍ ቀይር
            </button>
            <button
              type="button"
              onClick={handleLockApp}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              title="ቆልፍ"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              ቆልፍ
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative bg-white w-72 max-w-full h-full p-5 flex flex-col justify-between z-10">
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-slate-900">ተሙ 100 ሺህ ሎቶሪ</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2">
                <select
                  value={activeRound?.id ?? ''}
                  onChange={(e) => {
                    setSelectedRoundId(e.target.value);
                    setConfirmSidebarDeleteRound(false);
                  }}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                >
                  {rounds.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </select>
                {activeRound && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        handleOpenEditRound(activeRound);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 border border-slate-200 rounded-md text-[11px] font-semibold text-slate-700"
                    >
                      <Pencil className="w-3 h-3" />
                      ዙር ኤዲት
                    </button>
                    {confirmSidebarDeleteRound ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            void handleDeleteRound(activeRound.id);
                            setMobileMenuOpen(false);
                          }}
                          className="px-2 py-1.5 bg-red-600 text-white text-[11px] font-semibold rounded-md"
                        >
                          አረጋግጥ
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmSidebarDeleteRound(false)}
                          className="px-1.5 py-1.5 text-[11px] text-slate-500"
                        >
                          ×
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmSidebarDeleteRound(true)}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 border border-red-200 rounded-md text-[11px] font-semibold text-red-700"
                      >
                        <Trash2 className="w-3 h-3" />
                        ሰርዝ
                      </button>
                    )}
                  </div>
                )}
              </div>
              <nav className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium ${
                        activeTab === item.id
                          ? 'bg-emerald-50 text-emerald-800 font-semibold'
                          : 'text-slate-600'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </button>
                  );
                })}
              </nav>
            </div>
            <div className="space-y-2 border-t border-slate-200 pt-4">
              <p className="text-xs font-semibold text-slate-900">{ethClock.formattedDate}</p>
              <p className="text-xs font-mono text-emerald-700">{ethClock.formattedTime}</p>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setChangePinModalOpen(true);
                }}
                className="w-full py-2 border border-slate-300 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5" />
                መገቢያ ቁልፍ ቀይር
              </button>
              <button
                type="button"
                onClick={handleLockApp}
                className="w-full py-2 border border-slate-300 rounded-lg text-xs font-medium"
              >
                መተግበሪያውን ቆልፍ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Strict 3-Zone Top Bar */}
        <header className="bg-white border-b border-slate-200 px-3 sm:px-6 py-3 flex items-center justify-between gap-3 sm:gap-8">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap truncate">
              {activeRound ? activeRound.title : 'ተሙ 100 ሺህ በ100 ብር ሎቶሪ'}
            </h1>
          </div>

          <div className="hidden md:flex items-center gap-3 text-xs text-slate-500 whitespace-nowrap shrink-0">
            <span>{ethClock.formattedDateShort}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-semibold text-slate-800 tabular-nums">
              {ethClock.formattedTime}
            </span>
            {activeRound && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatBirr(activeRound.ticketPrice)} / ዕጣ
                </span>
              </>
            )}
          </div>

          <div className="shrink-0">
            {activeRound && activeRound.status !== 'closed' ? (
              <button
                type="button"
                onClick={() => openAvailableTicketModal(null)}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>አዲስ ዕጣ</span>
                <span className="hidden sm:inline">መዝግብ</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setRoundModalMode('create')}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>አዲስ ዙር</span>
                <span className="hidden sm:inline">ፍጠር</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-3 sm:p-5 lg:p-6 max-w-[1440px] w-full mx-auto space-y-4 sm:space-y-5 overflow-x-hidden">
          {/* Mobile / Tablet Quick Tab Strip */}
          <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1 no-print">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
                    isActive
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
          {firestoreError && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              <strong>የዳታቤዝ ማስጠንቀቂያ:</strong> {firestoreError}
            </div>
          )}

          {!roundsLoaded ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              መረጃዎች ከFirebase በመጫን ላይ ናቸው...
            </div>
          ) : !activeRound ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 max-w-xl mx-auto text-center space-y-4 mt-8">
              <h2 className="text-xl font-bold text-slate-900">
                ወደ ተሙ 100 ሺህ በ100 ብር ሎቶሪ እንኳን በደህና መጡ
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                መጀመሪያ የሚጫወቱትን የሰዎች ብዛት (ለምሳሌ 1,000 ሰው በ100 ብር) እና የዕድለኞች ብዛት በመወሰን የመጀመሪያውን የሎቶሪ ዙር ይፍጠሩ።
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => void handleCreateQuickDefaultRound()}
                  className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  ዙር 1 ክፈት (1,000 ዕጣ × 100 ብር)
                </button>
                <button
                  type="button"
                  onClick={() => setRoundModalMode('create')}
                  className="px-5 py-2.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg transition-colors"
                >
                  ብዛት መርጠህ ፍጠር
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Round Status Sub-banner when drawn or closed */}
              {activeRound.status !== 'active' && (
                <div className="bg-white border border-slate-200 rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="font-semibold text-slate-800">
                    የዙር ሁኔታ:{' '}
                    {activeRound.status === 'drawn'
                      ? 'ዕጣ ወጥቷል (ሽልማት በመከፈል ላይ)'
                      : 'ይህ ዙር ተዘግቷል'}
                  </span>
                  {activeRound.status === 'drawn' && (
                    <button
                      type="button"
                      onClick={() => void updateRoundStatus(activeRound.id, 'closed')}
                      className="px-3 py-1 bg-slate-900 text-white rounded font-semibold hover:bg-slate-800"
                    >
                      ዙሩን ዝጋ (Close Round)
                    </button>
                  )}
                </div>
              )}

              {activeTab === 'overview' && (
                <OverviewDashboard
                  round={activeRound}
                  tickets={tickets}
                  winners={winners}
                  transactions={transactions}
                  onNavigateTab={setActiveTab}
                  onSelectAvailableNumber={(num) => openAvailableTicketModal(num)}
                  onSelectExpressionRegister={(expr) => setRangeExpression(expr)}
                  onSelectExistingTicket={openExistingTicketModal}
                  onDeleteTicket={(ticketNumber) => deleteTicket(activeRound.id, ticketNumber)}
                  onOpenRoundConfig={() => handleOpenEditRound(activeRound)}
                />
              )}

              {activeTab === 'grid' && (
                <NumberGridView
                  round={activeRound}
                  tickets={tickets}
                  winners={winners}
                  onSelectAvailableNumber={(num) => openAvailableTicketModal(num)}
                  onSelectExpressionRegister={(expr) => setRangeExpression(expr)}
                  onSelectExistingTicket={openExistingTicketModal}
                  onDeleteTicket={(ticketNumber) => deleteTicket(activeRound.id, ticketNumber)}
                  onOpenRoundConfig={() => handleOpenEditRound(activeRound)}
                />
              )}

              {activeTab === 'participants' && (
                <ParticipantsTableView
                  round={activeRound}
                  tickets={tickets}
                  onOpenNewTicket={() => openAvailableTicketModal(null)}
                  onSelectTicket={openExistingTicketModal}
                  onDeleteTicket={(ticketNumber) => deleteTicket(activeRound.id, ticketNumber)}
                />
              )}

              {activeTab === 'winners' && (
                <WinnersView
                  round={activeRound}
                  canEdit={canEditActiveRound}
                  tickets={tickets}
                  winners={winners}
                  onRegisterWinner={(params) =>
                    registerWinner({
                      roundId: activeRound.id,
                      ownerId: firebaseUser.uid,
                      ...params,
                    })
                  }
                  onUpdateWinner={(params) =>
                    updateWinner({
                      roundId: activeRound.id,
                      ...params,
                    })
                  }
                  onMarkWinnerPaid={(winner) =>
                    markWinnerPaid({
                      roundId: activeRound.id,
                      ownerId: firebaseUser.uid,
                      winner,
                    })
                  }
                  onDeleteWinner={(winnerId) => deleteWinner(activeRound.id, winnerId)}
                  onOpenRoundConfig={() => handleOpenEditRound(activeRound)}
                />
              )}

              {activeTab === 'finance' && (
                <FinanceView
                  round={activeRound}
                  canEdit={canEditActiveRound}
                  transactions={transactions}
                  onAddTransaction={(params: {
                    type: TransactionType;
                    category: TransactionCategory;
                    description: string;
                    amount: number;
                  }) =>
                    addTransaction({
                      roundId: activeRound.id,
                      ownerId: firebaseUser.uid,
                      ...params,
                    })
                  }
                  onUpdateTransaction={(params) =>
                    updateTransaction({
                      roundId: activeRound.id,
                      ...params,
                    })
                  }
                  onDeleteTransaction={(txId) => deleteTransaction(activeRound.id, txId)}
                />
              )}

              {activeTab === 'bank' && (
                <BankLinkView
                  round={activeRound}
                  ownerId={firebaseUser.uid}
                  isAdminUser={isAdminUser}
                  tickets={tickets}
                />
              )}

              {activeTab === 'report' && (
                <RoundReportView
                  round={activeRound}
                  allRounds={rounds}
                  tickets={tickets}
                  winners={winners}
                  transactions={transactions}
                  onSelectRound={(id) => setSelectedRoundId(id)}
                  onEditRound={(r) => handleOpenEditRound(r)}
                  onDeleteRound={handleDeleteRound}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Ticket Registration / Balance / Bonus / Edit / Delete Modal */}
      {activeRound && (
        <TicketModal
          isOpen={ticketModalOpen}
          round={activeRound}
          canEdit={canEditActiveRound}
          initialNumber={modalInitialNumber}
          existingTicket={modalExistingTicket}
          ticketsByNumber={ticketsByNumber}
          onClose={() => setTicketModalOpen(false)}
          onRegister={(params) =>
            registerTicket({
              roundId: activeRound.id,
              ownerId: firebaseUser.uid,
              ticketPrice: activeRound.ticketPrice,
              ...params,
            })
          }
          onCollectBalance={(ticket, amount) =>
            collectRemainingBalance({
              roundId: activeRound.id,
              ownerId: firebaseUser.uid,
              ticket,
              additionalPayment: amount,
            })
          }
          onUpdateTicket={(existingTicket, updates) =>
            updateTicketDetails({
              roundId: activeRound.id,
              ownerId: firebaseUser.uid,
              existingTicket,
              ...updates,
            })
          }
          onDeleteTicket={(ticketNumber) => deleteTicket(activeRound.id, ticketNumber)}
        />
      )}

      {/* Bulk Range / Multi-Number Registration Modal */}
      {activeRound && rangeExpression !== null && (
        <RangeTicketModal
          isOpen={true}
          round={activeRound}
          initialExpression={rangeExpression}
          ticketsByNumber={ticketsByNumber}
          onClose={() => setRangeExpression(null)}
          onRegisterRange={async (params) => {
            await registerTicketRange({
              roundId: activeRound.id,
              ownerId: firebaseUser.uid,
              ticketPrice: activeRound.ticketPrice,
              ...params,
            });
          }}
        />
      )}

      {/* Round Create / Edit / Delete Modal */}
      <RoundConfigModal
        isOpen={roundModalMode !== null}
        mode={roundModalMode ?? 'create'}
        round={editingRoundTarget ?? activeRound}
        nextRoundNumber={nextRoundNumber}
        canEditStatus={isAdminUser || (editingRoundTarget ?? activeRound)?.status !== 'closed'}
        onClose={() => {
          setRoundModalMode(null);
          setEditingRoundTarget(null);
        }}
        onSave={async (values) => {
          const target = editingRoundTarget ?? activeRound;
          if (roundModalMode === 'edit' && target) {
            await updateRoundConfig(target.id, {
              title: values.title,
              startNumber: values.startNumber,
              totalSlots: values.totalSlots,
              ticketPrice: values.ticketPrice,
              grandPrize: values.grandPrize,
              winnerCount: values.winnerCount,
            });
            if (values.status && values.status !== target.status) {
              await updateRoundStatus(target.id, values.status);
            }
          } else {
            const created = await createRound({
              ownerId: firebaseUser.uid,
              ...values,
            });
            setSelectedRoundId(created.id);
          }
        }}
        onDeleteRound={handleDeleteRound}
      />

      {/* Change Access PIN Modal */}
      <ChangePinModal
        isOpen={changePinModalOpen}
        pinToken={pinToken}
        uid={firebaseUser.uid}
        onClose={() => setChangePinModalOpen(false)}
        onPinChanged={handlePinVerified}
      />
    </div>
  );
}

function parseInitialCustomerRoute(): { active: boolean; roundId: string | null } {
  try {
    const params = new URLSearchParams(window.location.search);
    const roundParam = params.get('round')?.trim();
    if (roundParam && /^[a-zA-Z0-9_-]{1,128}$/.test(roundParam)) {
      return { active: true, roundId: roundParam };
    }

    const pathMatch = window.location.pathname.match(/^\/(?:pay|round)\/([a-zA-Z0-9_-]{1,128})\/?$/);
    if (pathMatch?.[1]) {
      return { active: true, roundId: pathMatch[1] };
    }

    if (
      params.get('customer') === '1' ||
      /^\/(?:pay|customer)\/?$/.test(window.location.pathname)
    ) {
      return { active: true, roundId: null };
    }
  } catch {
    // ignore URL parsing errors
  }
  return { active: false, roundId: null };
}

export default function App() {
  const [customerRoute, setCustomerRoute] = useState<{ active: boolean; roundId: string | null }>(
    () => parseInitialCustomerRoute()
  );

  const handleEnterCustomerCheckout = useCallback(() => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('customer', '1');
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore history errors
    }
    setCustomerRoute({ active: true, roundId: null });
  }, []);

  const handleBackToOperator = useCallback(() => {
    try {
      window.history.replaceState(null, '', '/');
    } catch {
      // ignore history errors
    }
    setCustomerRoute({ active: false, roundId: null });
  }, []);

  return (
    <ErrorBoundary>
      {customerRoute.active ? (
        <CustomerCheckoutPage
          roundId={customerRoute.roundId}
          onBackToOperator={handleBackToOperator}
        />
      ) : (
        <LotteryWorkspace onOpenCustomerCheckout={handleEnterCustomerCheckout} />
      )}
    </ErrorBoundary>
  );
}
