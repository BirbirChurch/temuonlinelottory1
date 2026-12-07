import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  LOTTERY_LIMITS,
  type LotteryRound,
  type PaymentStatus,
  type RoundStatus,
  type Ticket,
  type Transaction,
  type TransactionCategory,
  type TransactionType,
  type Winner,
} from '../types/lottery';
import { getEthiopianDateTime } from '../utils/ethiopianCalendar';
import {
  deletePublicRoundMirrorIfExists,
  syncPublicRoundMetadataIfExists,
  syncPublicRoundMirror,
  syncPublicSlotsIfMirrorExists,
} from './bankOrderService';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}

export function subscribeRounds(
  uid: string,
  isAdminUser: boolean,
  onData: (rounds: LotteryRound[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'rounds';
  const q = isAdminUser
    ? query(collection(db, path), orderBy('roundNumber', 'desc'), limit(50))
    : query(collection(db, path), where('ownerId', '==', uid), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: LotteryRound[] = snapshot.docs
        .map((d) => d.data() as LotteryRound)
        .sort((a, b) => b.roundNumber - a.roundNumber);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

function timestampSortValue(ts: unknown): number {
  if (!ts || typeof ts !== 'object') return 0;
  const obj = ts as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
  if (typeof obj.toMillis === 'function') return obj.toMillis();
  if (typeof obj.seconds === 'number') {
    return obj.seconds * 1000 + Math.floor((obj.nanoseconds ?? 0) / 1e6);
  }
  return 0;
}

export function subscribeRoundDetails(
  roundId: string,
  uid: string,
  isAdminUser: boolean,
  onTickets: (tickets: Ticket[]) => void,
  onWinners: (winners: Winner[]) => void,
  onTransactions: (txs: Transaction[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const ticketsPath = `rounds/${roundId}/tickets`;
  const winnersPath = `rounds/${roundId}/winners`;
  const txsPath = `rounds/${roundId}/transactions`;

  const ticketsQ = isAdminUser
    ? query(collection(db, ticketsPath), orderBy('ticketNumber', 'asc'), limit(5000))
    : query(collection(db, ticketsPath), where('ownerId', '==', uid), limit(5000));

  const winnersQ = isAdminUser
    ? query(collection(db, winnersPath), orderBy('rank', 'asc'), limit(50))
    : query(collection(db, winnersPath), where('ownerId', '==', uid), limit(50));

  const txsQ = isAdminUser
    ? query(collection(db, txsPath), orderBy('createdAt', 'desc'), limit(5000))
    : query(collection(db, txsPath), where('ownerId', '==', uid), limit(5000));

  const unsubTickets = onSnapshot(
    ticketsQ,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as Ticket)
        .sort((a, b) => a.ticketNumber - b.ticketNumber);
      onTickets(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, ticketsPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  const unsubWinners = onSnapshot(
    winnersQ,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as Winner)
        .sort((a, b) => a.rank - b.rank);
      onWinners(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, winnersPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  const unsubTxs = onSnapshot(
    txsQ,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as Transaction)
        .sort((a, b) => timestampSortValue(b.createdAt) - timestampSortValue(a.createdAt));
      onTransactions(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, txsPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  return () => {
    unsubTickets();
    unsubWinners();
    unsubTxs();
  };
}

export async function createRound(params: {
  ownerId: string;
  title: string;
  roundNumber: number;
  startNumber?: number;
  totalSlots: number;
  ticketPrice: number;
  grandPrize: number;
  winnerCount: number;
}): Promise<LotteryRound> {
  const id = makeSafeId('round');
  const path = `rounds/${id}`;
  const eth = getEthiopianDateTime();

  const startNumber = Math.max(
    1,
    Math.min(LOTTERY_LIMITS.MAX_TICKET_NUMBER - LOTTERY_LIMITS.MIN_SLOTS + 1, Math.round(params.startNumber ?? 1))
  );
  const totalSlots = Math.max(
    LOTTERY_LIMITS.MIN_SLOTS,
    Math.min(LOTTERY_LIMITS.MAX_SLOTS, Math.round(params.totalSlots))
  );
  const winnerCount = Math.max(
    LOTTERY_LIMITS.MIN_WINNERS,
    Math.min(LOTTERY_LIMITS.MAX_WINNERS, Math.round(params.winnerCount))
  );
  const ticketPrice = Math.max(1, Number(params.ticketPrice) || 100);
  const grandPrize = Math.max(0, Number(params.grandPrize) || 0);

  const payload = {
    id,
    ownerId: params.ownerId,
    title: clampStr(params.title || `ዙር ${params.roundNumber} - ተሙ 100 ሺህ ሎቶሪ`, LOTTERY_LIMITS.TITLE_MAX),
    roundNumber: Math.max(1, Math.round(params.roundNumber)),
    startNumber,
    totalSlots,
    ticketPrice,
    grandPrize,
    winnerCount,
    status: 'active' as RoundStatus,
    ethDateCreated: clampStr(eth.formattedDateShort, 80),
    ethTimeCreated: clampStr(eth.formattedTime, 40),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'rounds', id), payload);
    void syncPublicRoundMirror(payload, [], []);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateRoundConfig(
  roundId: string,
  updates: {
    title: string;
    startNumber: number;
    totalSlots: number;
    ticketPrice: number;
    grandPrize: number;
    winnerCount: number;
  }
): Promise<void> {
  const path = `rounds/${roundId}`;
  try {
    await updateDoc(doc(db, 'rounds', roundId), {
      title: clampStr(updates.title, LOTTERY_LIMITS.TITLE_MAX),
      startNumber: Math.max(
        1,
        Math.min(LOTTERY_LIMITS.MAX_TICKET_NUMBER, Math.round(updates.startNumber))
      ),
      totalSlots: Math.max(
        LOTTERY_LIMITS.MIN_SLOTS,
        Math.min(LOTTERY_LIMITS.MAX_SLOTS, Math.round(updates.totalSlots))
      ),
      ticketPrice: Math.max(1, Number(updates.ticketPrice)),
      grandPrize: Math.max(0, Number(updates.grandPrize)),
      winnerCount: Math.max(
        LOTTERY_LIMITS.MIN_WINNERS,
        Math.min(LOTTERY_LIMITS.MAX_WINNERS, Math.round(updates.winnerCount))
      ),
      updatedAt: serverTimestamp(),
    });
    void syncPublicRoundMetadataIfExists(roundId, {
      title: updates.title,
      startNumber: updates.startNumber,
      totalSlots: updates.totalSlots,
      ticketPrice: updates.ticketPrice,
      grandPrize: updates.grandPrize,
      winnerCount: updates.winnerCount,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateRoundStatus(roundId: string, status: RoundStatus): Promise<void> {
  const path = `rounds/${roundId}`;
  try {
    await updateDoc(doc(db, 'rounds', roundId), {
      status,
      updatedAt: serverTimestamp(),
    });
    void syncPublicRoundMetadataIfExists(roundId, { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteRound(
  roundId: string,
  ownerId: string,
  isAdminUser: boolean
): Promise<void> {
  const path = `rounds/${roundId}`;
  try {
    const subcollections = ['tickets', 'winners', 'transactions'] as const;
    for (const sub of subcollections) {
      const colRef = collection(db, 'rounds', roundId, sub);
      const q = isAdminUser ? query(colRef) : query(colRef, where('ownerId', '==', ownerId));
      const snap = await getDocs(q);
      const docs = snap.docs;
      for (let i = 0; i < docs.length; i += 400) {
        const chunk = docs.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, 'rounds', roundId));
    void deletePublicRoundMirrorIfExists(roundId, ownerId, isAdminUser);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function registerTicket(params: {
  roundId: string;
  ownerId: string;
  ticketNumber: number;
  buyerName: string;
  buyerPhone: string;
  ticketPrice: number;
  paidAmount: number;
  bonusAmount: number;
  bonusNote: string;
  notes: string;
}): Promise<void> {
  const ticketNum = Math.round(params.ticketNumber);
  const ticketDocId = String(ticketNum);
  const ticketPath = `rounds/${params.roundId}/tickets/${ticketDocId}`;
  const eth = getEthiopianDateTime();

  const buyerName = clampStr(params.buyerName, LOTTERY_LIMITS.NAME_MAX);
  const buyerPhone = clampStr(params.buyerPhone, LOTTERY_LIMITS.PHONE_MAX);
  if (!buyerName) throw new Error('እባክዎ የተሳታፊውን ስም ያስገቡ።');
  if (buyerPhone.length < LOTTERY_LIMITS.PHONE_MIN) {
    throw new Error('እባክዎ ትክክለኛ ስልክ ቁጥር ያስገቡ።');
  }

  const ticketPrice = Math.max(1, Number(params.ticketPrice));
  const paidAmount = Math.max(0, Math.min(ticketPrice, Number(params.paidAmount) || 0));
  const remainingAmount = Math.max(0, Number((ticketPrice - paidAmount).toFixed(2)));
  const bonusAmount = Math.max(0, Number(params.bonusAmount) || 0);
  const paymentStatus: PaymentStatus =
    remainingAmount === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'reserved';

  try {
    await runTransaction(db, async (tx) => {
      const ticketRef = doc(db, 'rounds', params.roundId, 'tickets', ticketDocId);
      const existingSnap = await tx.get(ticketRef);
      if (existingSnap.exists()) {
        const existingData = existingSnap.data() as Ticket;
        throw new Error(
          `ቁጥር #${ticketNum} አስቀድሞ በ ${existingData.buyerName} (${existingData.buyerPhone}) ተይዟል።`
        );
      }

      tx.set(ticketRef, {
        ticketNumber: ticketNum,
        roundId: params.roundId,
        ownerId: params.ownerId,
        buyerName,
        buyerPhone,
        ticketPrice,
        paidAmount,
        remainingAmount,
        bonusAmount,
        bonusNote: clampStr(params.bonusNote || '', LOTTERY_LIMITS.BONUS_NOTE_MAX),
        paymentStatus,
        notes: clampStr(params.notes || '', LOTTERY_LIMITS.NOTES_MAX),
        ethDate: clampStr(eth.formattedDateShort, 80),
        ethTime: clampStr(eth.formattedTime, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (paidAmount > 0) {
        const saleTxId = makeSafeId('tx');
        const saleTxRef = doc(db, 'rounds', params.roundId, 'transactions', saleTxId);
        tx.set(saleTxRef, {
          id: saleTxId,
          roundId: params.roundId,
          ownerId: params.ownerId,
          type: 'income',
          category: 'ticket_sale',
          description: clampStr(
            `የዕጣ #${ticketNum} ክፍያ — ${buyerName} (${paymentStatus === 'paid' ? 'ሙሉ' : 'በከፊል'})`,
            LOTTERY_LIMITS.DESCRIPTION_MAX
          ),
          amount: paidAmount,
          ticketNumber: ticketNum,
          ethDate: clampStr(eth.formattedDateShort, 80),
          ethTime: clampStr(eth.formattedTime, 40),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (bonusAmount > 0) {
        const bonusTxId = makeSafeId('tx');
        const bonusTxRef = doc(db, 'rounds', params.roundId, 'transactions', bonusTxId);
        tx.set(bonusTxRef, {
          id: bonusTxId,
          roundId: params.roundId,
          ownerId: params.ownerId,
          type: 'expense',
          category: 'bonus',
          description: clampStr(
            `ለዕጣ #${ticketNum} (${buyerName}) የተሰጠ ቦነስ${params.bonusNote ? ` — ${params.bonusNote}` : ''}`,
            LOTTERY_LIMITS.DESCRIPTION_MAX
          ),
          amount: bonusAmount,
          ticketNumber: ticketNum,
          ethDate: clampStr(eth.formattedDateShort, 80),
          ethTime: clampStr(eth.formattedTime, 40),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
    void syncPublicSlotsIfMirrorExists(params.roundId, [ticketNum], 'taken');
  } catch (error) {
    if (error instanceof Error && error.message.includes('ተይዟል')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, ticketPath);
  }
}

export async function registerTicketRange(params: {
  roundId: string;
  ownerId: string;
  ticketNumbers: number[];
  buyerName: string;
  buyerPhone: string;
  ticketPrice: number;
  paidPerTicket: number;
  bonusPerTicket: number;
  bonusNote: string;
  notes: string;
}): Promise<number> {
  const uniqueNums = Array.from(new Set(params.ticketNumbers.map((n) => Math.round(n)))).sort(
    (a, b) => a - b
  );
  if (uniqueNums.length === 0) {
    throw new Error('ለመመዝገብ የሚሆን ነፃ ቁጥር አልተገኘም።');
  }
  if (uniqueNums.length > LOTTERY_LIMITS.MAX_BULK_REGISTER) {
    throw new Error(
      `በአንድ ጊዜ እስከ ${LOTTERY_LIMITS.MAX_BULK_REGISTER} ተከታታይ ዕጣዎች ብቻ መመዝገብ ይቻላል።`
    );
  }

  const buyerName = clampStr(params.buyerName, LOTTERY_LIMITS.NAME_MAX);
  const buyerPhone = clampStr(params.buyerPhone, LOTTERY_LIMITS.PHONE_MAX);
  if (!buyerName) throw new Error('እባክዎ የተሳታፊውን ስም ያስገቡ።');
  if (buyerPhone.length < LOTTERY_LIMITS.PHONE_MIN) {
    throw new Error('እባክዎ ትክክለኛ ስልክ ቁጥር ያስገቡ።');
  }

  const ticketPrice = Math.max(1, Number(params.ticketPrice));
  const paidPerTicket = Math.max(0, Math.min(ticketPrice, Number(params.paidPerTicket) || 0));
  const remainingPerTicket = Math.max(0, Number((ticketPrice - paidPerTicket).toFixed(2)));
  const bonusPerTicket = Math.max(0, Number(params.bonusPerTicket) || 0);
  const paymentStatus: PaymentStatus =
    remainingPerTicket === 0 ? 'paid' : paidPerTicket > 0 ? 'partial' : 'reserved';
  const eth = getEthiopianDateTime();
  const basePath = `rounds/${params.roundId}/tickets`;

  try {
    await runTransaction(db, async (tx) => {
      const refs = uniqueNums.map((num) =>
        doc(db, 'rounds', params.roundId, 'tickets', String(num))
      );
      const snaps = await Promise.all(refs.map((r) => tx.get(r)));
      const takenList: number[] = [];
      snaps.forEach((snap, idx) => {
        if (snap.exists()) takenList.push(uniqueNums[idx]);
      });

      if (takenList.length > 0) {
        throw new Error(
          `የሚከተሉት ቁጥሮች አስቀድሞ ተይዘዋል: ${takenList.map((n) => `#${n}`).join(', ')}`
        );
      }

      uniqueNums.forEach((num, idx) => {
        tx.set(refs[idx], {
          ticketNumber: num,
          roundId: params.roundId,
          ownerId: params.ownerId,
          buyerName,
          buyerPhone,
          ticketPrice,
          paidAmount: paidPerTicket,
          remainingAmount: remainingPerTicket,
          bonusAmount: bonusPerTicket,
          bonusNote: clampStr(params.bonusNote || '', LOTTERY_LIMITS.BONUS_NOTE_MAX),
          paymentStatus,
          notes: clampStr(params.notes || '', LOTTERY_LIMITS.NOTES_MAX),
          ethDate: clampStr(eth.formattedDateShort, 80),
          ethTime: clampStr(eth.formattedTime, 40),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      const totalPaid = Number((paidPerTicket * uniqueNums.length).toFixed(2));
      const totalBonus = Number((bonusPerTicket * uniqueNums.length).toFixed(2));
      const isContiguous =
        uniqueNums.length > 1 &&
        uniqueNums[uniqueNums.length - 1] - uniqueNums[0] + 1 === uniqueNums.length;
      const selectionLabel = isContiguous
        ? `#${uniqueNums[0]}–#${uniqueNums[uniqueNums.length - 1]}`
        : uniqueNums.slice(0, 6).map((n) => `#${n}`).join(', ') +
          (uniqueNums.length > 6 ? ` (+${uniqueNums.length - 6})` : '');

      if (totalPaid > 0) {
        const saleTxId = makeSafeId('tx');
        tx.set(doc(db, 'rounds', params.roundId, 'transactions', saleTxId), {
          id: saleTxId,
          roundId: params.roundId,
          ownerId: params.ownerId,
          type: 'income',
          category: 'ticket_sale',
          description: clampStr(
            `የዕጣ ${selectionLabel} (${uniqueNums.length} ዕጣ) ክፍያ — ${buyerName}`,
            LOTTERY_LIMITS.DESCRIPTION_MAX
          ),
          amount: totalPaid,
          ticketNumber: uniqueNums[0],
          ethDate: clampStr(eth.formattedDateShort, 80),
          ethTime: clampStr(eth.formattedTime, 40),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (totalBonus > 0) {
        const bonusTxId = makeSafeId('tx');
        tx.set(doc(db, 'rounds', params.roundId, 'transactions', bonusTxId), {
          id: bonusTxId,
          roundId: params.roundId,
          ownerId: params.ownerId,
          type: 'expense',
          category: 'bonus',
          description: clampStr(
            `ለዕጣ ${selectionLabel} (${buyerName}) የተሰጠ ቦነስ`,
            LOTTERY_LIMITS.DESCRIPTION_MAX
          ),
          amount: totalBonus,
          ticketNumber: uniqueNums[0],
          ethDate: clampStr(eth.formattedDateShort, 80),
          ethTime: clampStr(eth.formattedTime, 40),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
    void syncPublicSlotsIfMirrorExists(params.roundId, uniqueNums, 'taken');
    return uniqueNums.length;
  } catch (error) {
    if (error instanceof Error && error.message.includes('ተይዘዋል')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, basePath);
  }
}

export async function collectRemainingBalance(params: {
  roundId: string;
  ownerId: string;
  ticket: Ticket;
  additionalPayment: number;
}): Promise<void> {
  const ticketDocId = String(params.ticket.ticketNumber);
  const ticketPath = `rounds/${params.roundId}/tickets/${ticketDocId}`;
  const eth = getEthiopianDateTime();

  const payment = Math.max(0, Math.min(params.ticket.remainingAmount, Number(params.additionalPayment) || 0));
  if (payment <= 0) {
    throw new Error('የሚከፈለው ቀሪ መጠን ከ 0 በላይ መሆን አለበት።');
  }

  const newPaid = Number((params.ticket.paidAmount + payment).toFixed(2));
  const newRemaining = Math.max(0, Number((params.ticket.ticketPrice - newPaid).toFixed(2)));
  const newStatus: PaymentStatus = newRemaining === 0 ? 'paid' : 'partial';

  try {
    const batch = writeBatch(db);
    const ticketRef = doc(db, 'rounds', params.roundId, 'tickets', ticketDocId);
    batch.update(ticketRef, {
      paidAmount: newPaid,
      remainingAmount: newRemaining,
      paymentStatus: newStatus,
      updatedAt: serverTimestamp(),
    });

    const txId = makeSafeId('tx');
    const txRef = doc(db, 'rounds', params.roundId, 'transactions', txId);
    batch.set(txRef, {
      id: txId,
      roundId: params.roundId,
      ownerId: params.ownerId,
      type: 'income',
      category: 'balance_payment',
      description: clampStr(
        `የዕጣ #${params.ticket.ticketNumber} ቀሪ ክፍያ — ${params.ticket.buyerName}`,
        LOTTERY_LIMITS.DESCRIPTION_MAX
      ),
      amount: payment,
      ticketNumber: params.ticket.ticketNumber,
      ethDate: clampStr(eth.formattedDateShort, 80),
      ethTime: clampStr(eth.formattedTime, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ticketPath);
  }
}

export async function updateTicketDetails(params: {
  roundId: string;
  ownerId: string;
  existingTicket: Ticket;
  newTicketNumber?: number;
  buyerName: string;
  buyerPhone: string;
  paidAmount: number;
  bonusAmount: number;
  bonusNote: string;
  notes: string;
}): Promise<void> {
  const t = params.existingTicket;
  const targetTicketNum =
    params.newTicketNumber !== undefined ? Math.round(params.newTicketNumber) : t.ticketNumber;
  const oldDocId = String(t.ticketNumber);
  const newDocId = String(targetTicketNum);
  const ticketPath = `rounds/${params.roundId}/tickets/${newDocId}`;
  const eth = getEthiopianDateTime();

  const buyerName = clampStr(params.buyerName, LOTTERY_LIMITS.NAME_MAX);
  const buyerPhone = clampStr(params.buyerPhone, LOTTERY_LIMITS.PHONE_MAX);
  if (!buyerName) throw new Error('እባክዎ የተሳታፊውን ስም ያስገቡ።');
  if (buyerPhone.length < LOTTERY_LIMITS.PHONE_MIN) {
    throw new Error('እባክዎ ትክክለኛ ስልክ ቁጥር ያስገቡ።');
  }

  const paidAmount = Math.max(0, Math.min(t.ticketPrice, Number(params.paidAmount) || 0));
  const remainingAmount = Math.max(0, Number((t.ticketPrice - paidAmount).toFixed(2)));
  const bonusAmount = Math.max(0, Number(params.bonusAmount) || 0);
  const paymentStatus: PaymentStatus =
    remainingAmount === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'reserved';

  const paidDelta = Number((paidAmount - t.paidAmount).toFixed(2));
  const bonusDelta = Number((bonusAmount - t.bonusAmount).toFixed(2));

  try {
    if (targetTicketNum !== t.ticketNumber) {
      await runTransaction(db, async (tx) => {
        const oldRef = doc(db, 'rounds', params.roundId, 'tickets', oldDocId);
        const newRef = doc(db, 'rounds', params.roundId, 'tickets', newDocId);
        const newSnap = await tx.get(newRef);
        if (newSnap.exists()) {
          const takenData = newSnap.data() as Ticket;
          throw new Error(
            `ቁጥር #${targetTicketNum} አስቀድሞ በ ${takenData.buyerName} (${takenData.buyerPhone}) ተይዟል።`
          );
        }
        tx.delete(oldRef);
        tx.set(newRef, {
          ticketNumber: targetTicketNum,
          roundId: params.roundId,
          ownerId: t.ownerId,
          buyerName,
          buyerPhone,
          ticketPrice: t.ticketPrice,
          paidAmount,
          remainingAmount,
          bonusAmount,
          bonusNote: clampStr(params.bonusNote || '', LOTTERY_LIMITS.BONUS_NOTE_MAX),
          paymentStatus,
          notes: clampStr(params.notes || '', LOTTERY_LIMITS.NOTES_MAX),
          ethDate: t.ethDate,
          ethTime: t.ethTime,
          createdAt: t.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (paidDelta > 0) {
          const txId = makeSafeId('tx');
          tx.set(doc(db, 'rounds', params.roundId, 'transactions', txId), {
            id: txId,
            roundId: params.roundId,
            ownerId: params.ownerId,
            type: 'income',
            category: 'balance_payment',
            description: clampStr(
              `የዕጣ #${targetTicketNum} ተጨማሪ ክፍያ — ${buyerName}`,
              LOTTERY_LIMITS.DESCRIPTION_MAX
            ),
            amount: paidDelta,
            ticketNumber: targetTicketNum,
            ethDate: clampStr(eth.formattedDateShort, 80),
            ethTime: clampStr(eth.formattedTime, 40),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (bonusDelta > 0) {
          const txId = makeSafeId('tx');
          tx.set(doc(db, 'rounds', params.roundId, 'transactions', txId), {
            id: txId,
            roundId: params.roundId,
            ownerId: params.ownerId,
            type: 'expense',
            category: 'bonus',
            description: clampStr(
              `ለዕጣ #${targetTicketNum} (${buyerName}) የተጨመረ ቦነስ`,
              LOTTERY_LIMITS.DESCRIPTION_MAX
            ),
            amount: bonusDelta,
            ticketNumber: targetTicketNum,
            ethDate: clampStr(eth.formattedDateShort, 80),
            ethTime: clampStr(eth.formattedTime, 40),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
      void syncPublicSlotsIfMirrorExists(params.roundId, [t.ticketNumber], 'delete');
      void syncPublicSlotsIfMirrorExists(params.roundId, [targetTicketNum], 'taken');
      return;
    }

    const batch = writeBatch(db);
    const ticketRef = doc(db, 'rounds', params.roundId, 'tickets', oldDocId);
    batch.update(ticketRef, {
      buyerName,
      buyerPhone,
      paidAmount,
      remainingAmount,
      paymentStatus,
      bonusAmount,
      bonusNote: clampStr(params.bonusNote || '', LOTTERY_LIMITS.BONUS_NOTE_MAX),
      notes: clampStr(params.notes || '', LOTTERY_LIMITS.NOTES_MAX),
      updatedAt: serverTimestamp(),
    });

    if (paidDelta > 0) {
      const txId = makeSafeId('tx');
      batch.set(doc(db, 'rounds', params.roundId, 'transactions', txId), {
        id: txId,
        roundId: params.roundId,
        ownerId: params.ownerId,
        type: 'income',
        category: 'balance_payment',
        description: clampStr(
          `የዕጣ #${t.ticketNumber} ተጨማሪ ክፍያ — ${buyerName}`,
          LOTTERY_LIMITS.DESCRIPTION_MAX
        ),
        amount: paidDelta,
        ticketNumber: t.ticketNumber,
        ethDate: clampStr(eth.formattedDateShort, 80),
        ethTime: clampStr(eth.formattedTime, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (bonusDelta > 0) {
      const txId = makeSafeId('tx');
      batch.set(doc(db, 'rounds', params.roundId, 'transactions', txId), {
        id: txId,
        roundId: params.roundId,
        ownerId: params.ownerId,
        type: 'expense',
        category: 'bonus',
        description: clampStr(
          `ለዕጣ #${t.ticketNumber} (${buyerName}) የተጨመረ ቦነስ`,
          LOTTERY_LIMITS.DESCRIPTION_MAX
        ),
        amount: bonusDelta,
        ticketNumber: t.ticketNumber,
        ethDate: clampStr(eth.formattedDateShort, 80),
        ethTime: clampStr(eth.formattedTime, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    if (error instanceof Error && error.message.includes('ተይዟል')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, ticketPath);
  }
}

export async function deleteTicket(roundId: string, ticketNumber: number): Promise<void> {
  const path = `rounds/${roundId}/tickets/${ticketNumber}`;
  try {
    await deleteDoc(doc(db, 'rounds', roundId, 'tickets', String(ticketNumber)));
    void syncPublicSlotsIfMirrorExists(roundId, [ticketNumber], 'delete');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function registerWinner(params: {
  roundId: string;
  ownerId: string;
  rank: number;
  ticketNumber: number;
  winnerName: string;
  winnerPhone: string;
  prizeAmount: number;
  bonusAmount: number;
}): Promise<void> {
  const id = makeSafeId('win');
  const path = `rounds/${params.roundId}/winners/${id}`;
  const eth = getEthiopianDateTime();

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'rounds', params.roundId, 'winners', id), {
      id,
      roundId: params.roundId,
      ownerId: params.ownerId,
      rank: Math.max(1, Math.min(LOTTERY_LIMITS.MAX_WINNERS, Math.round(params.rank))),
      ticketNumber: Math.max(1, Math.round(params.ticketNumber)),
      winnerName: clampStr(params.winnerName, LOTTERY_LIMITS.NAME_MAX),
      winnerPhone: clampStr(params.winnerPhone || '', LOTTERY_LIMITS.PHONE_MAX),
      prizeAmount: Math.max(0, Number(params.prizeAmount) || 0),
      bonusAmount: Math.max(0, Number(params.bonusAmount) || 0),
      payoutStatus: 'pending',
      ethDate: clampStr(eth.formattedDateShort, 80),
      ethTime: clampStr(eth.formattedTime, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'rounds', params.roundId), {
      status: 'drawn',
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    void syncPublicRoundMetadataIfExists(params.roundId, { status: 'drawn' });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markWinnerPaid(params: {
  roundId: string;
  ownerId: string;
  winner: Winner;
}): Promise<void> {
  const path = `rounds/${params.roundId}/winners/${params.winner.id}`;
  const eth = getEthiopianDateTime();

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'rounds', params.roundId, 'winners', params.winner.id), {
      payoutStatus: 'paid',
      updatedAt: serverTimestamp(),
    });

    if (params.winner.prizeAmount > 0) {
      const txId = makeSafeId('tx');
      batch.set(doc(db, 'rounds', params.roundId, 'transactions', txId), {
        id: txId,
        roundId: params.roundId,
        ownerId: params.ownerId,
        type: 'expense',
        category: 'prize_payout',
        description: clampStr(
          `${params.winner.rank}ኛ ዕድለኛ ሽልማት ክፍያ — ዕጣ #${params.winner.ticketNumber} (${params.winner.winnerName})`,
          LOTTERY_LIMITS.DESCRIPTION_MAX
        ),
        amount: params.winner.prizeAmount,
        ticketNumber: params.winner.ticketNumber,
        ethDate: clampStr(eth.formattedDateShort, 80),
        ethTime: clampStr(eth.formattedTime, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (params.winner.bonusAmount > 0) {
      const bTxId = makeSafeId('tx');
      batch.set(doc(db, 'rounds', params.roundId, 'transactions', bTxId), {
        id: bTxId,
        roundId: params.roundId,
        ownerId: params.ownerId,
        type: 'expense',
        category: 'bonus',
        description: clampStr(
          `ለ ${params.winner.rank}ኛ ዕድለኛ (${params.winner.winnerName}) የተሰጠ ቦነስ`,
          LOTTERY_LIMITS.DESCRIPTION_MAX
        ),
        amount: params.winner.bonusAmount,
        ticketNumber: params.winner.ticketNumber,
        ethDate: clampStr(eth.formattedDateShort, 80),
        ethTime: clampStr(eth.formattedTime, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateWinner(params: {
  roundId: string;
  winnerId: string;
  rank: number;
  ticketNumber: number;
  winnerName: string;
  winnerPhone: string;
  prizeAmount: number;
  bonusAmount: number;
  payoutStatus: 'pending' | 'paid';
}): Promise<void> {
  const path = `rounds/${params.roundId}/winners/${params.winnerId}`;
  try {
    await updateDoc(doc(db, 'rounds', params.roundId, 'winners', params.winnerId), {
      rank: Math.max(1, Math.min(LOTTERY_LIMITS.MAX_WINNERS, Math.round(params.rank))),
      ticketNumber: Math.max(1, Math.round(params.ticketNumber)),
      winnerName: clampStr(params.winnerName, LOTTERY_LIMITS.NAME_MAX),
      winnerPhone: clampStr(params.winnerPhone || '', LOTTERY_LIMITS.PHONE_MAX),
      prizeAmount: Math.max(0, Number(params.prizeAmount) || 0),
      bonusAmount: Math.max(0, Number(params.bonusAmount) || 0),
      payoutStatus: params.payoutStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWinner(roundId: string, winnerId: string): Promise<void> {
  const path = `rounds/${roundId}/winners/${winnerId}`;
  try {
    await deleteDoc(doc(db, 'rounds', roundId, 'winners', winnerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addTransaction(params: {
  roundId: string;
  ownerId: string;
  type: TransactionType;
  category: TransactionCategory;
  description: string;
  amount: number;
  ticketNumber?: number;
}): Promise<void> {
  const id = makeSafeId('tx');
  const path = `rounds/${params.roundId}/transactions/${id}`;
  const eth = getEthiopianDateTime();

  try {
    await setDoc(doc(db, 'rounds', params.roundId, 'transactions', id), {
      id,
      roundId: params.roundId,
      ownerId: params.ownerId,
      type: params.type,
      category: params.category,
      description: clampStr(params.description, LOTTERY_LIMITS.DESCRIPTION_MAX),
      amount: Math.max(0, Number(params.amount) || 0),
      ticketNumber: Math.max(0, Math.round(params.ticketNumber || 0)),
      ethDate: clampStr(eth.formattedDateShort, 80),
      ethTime: clampStr(eth.formattedTime, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTransaction(params: {
  roundId: string;
  txId: string;
  type: TransactionType;
  category: TransactionCategory;
  description: string;
  amount: number;
  ticketNumber?: number;
}): Promise<void> {
  const path = `rounds/${params.roundId}/transactions/${params.txId}`;
  try {
    await updateDoc(doc(db, 'rounds', params.roundId, 'transactions', params.txId), {
      type: params.type,
      category: params.category,
      description: clampStr(params.description, LOTTERY_LIMITS.DESCRIPTION_MAX),
      amount: Math.max(0, Number(params.amount) || 0),
      ticketNumber: Math.max(0, Math.round(params.ticketNumber || 0)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTransaction(roundId: string, txId: string): Promise<void> {
  const path = `rounds/${roundId}/transactions/${txId}`;
  try {
    await deleteDoc(doc(db, 'rounds', roundId, 'transactions', txId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
