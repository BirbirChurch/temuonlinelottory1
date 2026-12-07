import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  LOTTERY_LIMITS,
  type BankAccountConfig,
  type BankOrder,
  type LotteryRound,
  type PaymentStatus,
  type PublicRound,
  type PublicSlot,
  type Ticket,
} from '../types/lottery';
import { getEthiopianDateTime } from '../utils/ethiopianCalendar';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}

function sanitizeBankAccounts(accounts: BankAccountConfig[]): BankAccountConfig[] {
  return accounts
    .slice(0, LOTTERY_LIMITS.MAX_BANK_ACCOUNTS)
    .map((acc) => ({
      id: clampStr(acc.id || makeSafeId('bank'), 64),
      bankCode: clampStr(acc.bankCode || 'OTHER', LOTTERY_LIMITS.BANK_CODE_MAX),
      bankName: clampStr(acc.bankName || 'ባንክ', LOTTERY_LIMITS.BANK_NAME_MAX),
      accountNumber: clampStr(acc.accountNumber || '', LOTTERY_LIMITS.ACCOUNT_NUMBER_MAX),
      accountHolderName: clampStr(acc.accountHolderName || '', LOTTERY_LIMITS.NAME_MAX),
      isActive: Boolean(acc.isActive),
    }))
    .filter((acc) => acc.accountNumber.length > 0);
}

export async function syncPublicRoundMirror(
  round: LotteryRound,
  tickets: Ticket[],
  bankAccountsOverride?: BankAccountConfig[]
): Promise<PublicRound> {
  const publicRef = doc(db, 'publicRounds', round.id);
  const path = `publicRounds/${round.id}`;

  try {
    const existingSnap = await getDoc(publicRef);
    const existingData = existingSnap.exists() ? (existingSnap.data() as PublicRound) : null;
    const bankAccounts = sanitizeBankAccounts(
      bankAccountsOverride !== undefined
        ? bankAccountsOverride
        : existingData?.bankAccounts ?? []
    );

    const payload = {
      roundId: round.id,
      ownerId: round.ownerId,
      title: clampStr(round.title, LOTTERY_LIMITS.TITLE_MAX),
      roundNumber: round.roundNumber,
      startNumber: round.startNumber ?? 1,
      totalSlots: round.totalSlots,
      ticketPrice: round.ticketPrice,
      grandPrize: round.grandPrize,
      winnerCount: round.winnerCount,
      status: round.status,
      bankAccounts,
      updatedAt: serverTimestamp(),
    };

    await setDoc(publicRef, payload);

    // Sync public slots with existing taken tickets while preserving pending bank orders
    const slotsCol = collection(db, 'publicRounds', round.id, 'slots');
    const existingSlotsSnap = await getDocs(
      query(slotsCol, where('roundId', '==', round.id), limit(5000))
    );

    const existingSlotsMap = new Map<number, PublicSlot>();
    existingSlotsSnap.docs.forEach((d) => {
      const data = d.data() as PublicSlot;
      existingSlotsMap.set(data.ticketNumber, data);
    });

    const ticketNumbersSet = new Set(tickets.map((t) => t.ticketNumber));
    const ops: Array<{ type: 'set' | 'delete'; num: number }> = [];

    for (const t of tickets) {
      const existingSlot = existingSlotsMap.get(t.ticketNumber);
      if (!existingSlot || existingSlot.status !== 'taken') {
        ops.push({ type: 'set', num: t.ticketNumber });
      }
    }

    for (const [num, slot] of existingSlotsMap.entries()) {
      if (slot.status === 'taken' && !ticketNumbersSet.has(num)) {
        ops.push({ type: 'delete', num });
      }
    }

    for (let i = 0; i < ops.length; i += 400) {
      const chunk = ops.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const slotRef = doc(db, 'publicRounds', round.id, 'slots', String(op.num));
        if (op.type === 'set') {
          batch.set(slotRef, {
            ticketNumber: op.num,
            roundId: round.id,
            status: 'taken',
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.delete(slotRef);
        }
      }
      await batch.commit();
    }

    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveRoundBankAccounts(
  round: LotteryRound,
  tickets: Ticket[],
  bankAccounts: BankAccountConfig[]
): Promise<PublicRound> {
  return syncPublicRoundMirror(round, tickets, bankAccounts);
}

export async function ensurePublicRoundMirrorExists(
  round: LotteryRound,
  tickets: Ticket[]
): Promise<void> {
  try {
    const publicSnap = await getDoc(doc(db, 'publicRounds', round.id));
    if (!publicSnap.exists()) {
      await syncPublicRoundMirror(round, tickets);
    }
  } catch {
    // Non-blocking background sync
  }
}

export async function syncPublicSlotsIfMirrorExists(
  roundId: string,
  ticketNumbers: number[],
  action: 'taken' | 'delete'
): Promise<void> {
  try {
    const publicSnap = await getDoc(doc(db, 'publicRounds', roundId));
    if (!publicSnap.exists()) return;

    const uniqueNums = Array.from(new Set(ticketNumbers.map((n) => Math.round(n))));
    for (let i = 0; i < uniqueNums.length; i += 400) {
      const chunk = uniqueNums.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const num of chunk) {
        const slotRef = doc(db, 'publicRounds', roundId, 'slots', String(num));
        if (action === 'taken') {
          batch.set(slotRef, {
            ticketNumber: num,
            roundId,
            status: 'taken',
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.delete(slotRef);
        }
      }
      await batch.commit();
    }
  } catch {
    // Non-blocking mirror sync for operator actions
  }
}

export async function syncPublicRoundMetadataIfExists(roundId: string, updates: Partial<PublicRound>): Promise<void> {
  try {
    const publicRef = doc(db, 'publicRounds', roundId);
    const snap = await getDoc(publicRef);
    if (!snap.exists()) return;
    const current = snap.data() as PublicRound;
    await setDoc(publicRef, {
      roundId: current.roundId,
      ownerId: current.ownerId,
      title: clampStr(updates.title ?? current.title, LOTTERY_LIMITS.TITLE_MAX),
      roundNumber: updates.roundNumber ?? current.roundNumber,
      startNumber: updates.startNumber ?? current.startNumber,
      totalSlots: updates.totalSlots ?? current.totalSlots,
      ticketPrice: updates.ticketPrice ?? current.ticketPrice,
      grandPrize: updates.grandPrize ?? current.grandPrize,
      winnerCount: updates.winnerCount ?? current.winnerCount,
      status: updates.status ?? current.status,
      bankAccounts: current.bankAccounts ?? [],
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking mirror sync
  }
}

export async function deletePublicRoundMirrorIfExists(
  roundId: string,
  ownerId: string,
  isAdminUser: boolean
): Promise<void> {
  try {
    const publicRef = doc(db, 'publicRounds', roundId);
    const snap = await getDoc(publicRef);
    if (!snap.exists()) return;

    const slotsSnap = await getDocs(
      query(collection(db, 'publicRounds', roundId, 'slots'), where('roundId', '==', roundId), limit(5000))
    );
    for (let i = 0; i < slotsSnap.docs.length; i += 400) {
      const batch = writeBatch(db);
      slotsSnap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }

    const ordersCol = collection(db, 'publicRounds', roundId, 'bankOrders');
    const ordersQ = isAdminUser ? query(ordersCol) : query(ordersCol, where('ownerId', '==', ownerId));
    const ordersSnap = await getDocs(ordersQ);
    for (let i = 0; i < ordersSnap.docs.length; i += 400) {
      const batch = writeBatch(db);
      ordersSnap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }

    const batch = writeBatch(db);
    batch.delete(publicRef);
    await batch.commit();
  } catch {
    // Non-blocking cleanup
  }
}

export function subscribePublicRound(
  roundId: string,
  onData: (publicRound: PublicRound | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `publicRounds/${roundId}`;
  return onSnapshot(
    doc(db, 'publicRounds', roundId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as PublicRound) : null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeActivePublicRounds(
  onData: (rounds: PublicRound[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'publicRounds';
  const q = query(collection(db, path), where('status', '==', 'active'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as PublicRound)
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

export function subscribePublicSlots(
  roundId: string,
  onData: (slots: PublicSlot[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `publicRounds/${roundId}/slots`;
  return onSnapshot(
    query(collection(db, path), where('roundId', '==', roundId), limit(5000)),
    (snap) => {
      onData(snap.docs.map((d) => d.data() as PublicSlot));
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

export function subscribeRoundBankOrders(
  roundId: string,
  ownerId: string,
  isAdminUser: boolean,
  onData: (orders: BankOrder[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `publicRounds/${roundId}/bankOrders`;
  const q = isAdminUser
    ? query(collection(db, path), limit(500))
    : query(collection(db, path), where('ownerId', '==', ownerId), limit(500));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as BankOrder);
      items.sort((a, b) => {
        const aSec = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const bSec = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return bSec - aSec;
      });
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

export function subscribeCustomerBankOrders(
  roundId: string,
  customerUid: string,
  onData: (orders: BankOrder[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `publicRounds/${roundId}/bankOrders`;
  const q = query(collection(db, path), where('customerUid', '==', customerUid), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as BankOrder);
      items.sort((a, b) => {
        const aSec = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const bSec = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return bSec - aSec;
      });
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

export async function submitCustomerBankOrder(params: {
  roundId: string;
  customerUid: string;
  buyerName: string;
  buyerPhone: string;
  ticketNumbers: number[];
  paidAmount: number;
  bankCode: string;
  bankName: string;
  recipientAccountNumber: string;
  referenceNumber: string;
  note: string;
}): Promise<BankOrder> {
  const uniqueNums = Array.from(new Set(params.ticketNumbers.map((n) => Math.round(n)))).sort(
    (a, b) => a - b
  );
  if (uniqueNums.length === 0) {
    throw new Error('እባክዎ ቢያንስ አንድ ያልተያዘ ቁጥር ይምረጡ።');
  }
  if (uniqueNums.length > LOTTERY_LIMITS.MAX_CUSTOMER_ORDER_TICKETS) {
    throw new Error(
      `በአንድ ትዕዛዝ እስከ ${LOTTERY_LIMITS.MAX_CUSTOMER_ORDER_TICKETS} ዕጣዎች ብቻ መቁረጥ ይቻላል።`
    );
  }

  const buyerName = clampStr(params.buyerName, LOTTERY_LIMITS.NAME_MAX);
  const buyerPhone = clampStr(params.buyerPhone, LOTTERY_LIMITS.PHONE_MAX);
  const referenceNumber = clampStr(params.referenceNumber, LOTTERY_LIMITS.REFERENCE_MAX);

  if (!buyerName) {
    throw new Error('እባክዎ ሙሉ ስምዎን ያስገቡ።');
  }
  if (buyerPhone.length < LOTTERY_LIMITS.PHONE_MIN) {
    throw new Error('እባክዎ ትክክለኛ ስልክ ቁጥር ያስገቡ።');
  }
  if (referenceNumber.length < 2) {
    throw new Error('እባክዎ የባንክ ክፍያ ማረጋገጫ ቁጥር (FT / Reference No.) ያስገቡ።');
  }

  const orderId = makeSafeId('ord');
  const orderPath = `publicRounds/${params.roundId}/bankOrders/${orderId}`;
  const eth = getEthiopianDateTime();

  try {
    return await runTransaction(db, async (tx) => {
      const publicRoundRef = doc(db, 'publicRounds', params.roundId);
      const publicRoundSnap = await tx.get(publicRoundRef);
      if (!publicRoundSnap.exists()) {
        throw new Error('ይህ የሎቶሪ ዙር ገና ለደንበኛ ሊንክ አልተከፈተም ወይም አልተገኘም።');
      }

      const publicRound = publicRoundSnap.data() as PublicRound;
      if (publicRound.status !== 'active') {
        throw new Error('ይህ የሎቶሪ ዙር ተዘግቷል ወይም ዕጣ ወጥቷል። አዲስ ቁጥር መቁረጥ አይቻልም።');
      }

      const minNum = publicRound.startNumber ?? 1;
      const maxNum = minNum + publicRound.totalSlots - 1;
      for (const num of uniqueNums) {
        if (num < minNum || num > maxNum) {
          throw new Error(`ቁጥር #${num} ከተፈቀደው ክልል (${minNum}–${maxNum}) ውጭ ነው።`);
        }
      }

      const slotRefs = uniqueNums.map((num) =>
        doc(db, 'publicRounds', params.roundId, 'slots', String(num))
      );
      const slotSnaps = await Promise.all(slotRefs.map((r) => tx.get(r)));
      const unavailableNums: number[] = [];
      slotSnaps.forEach((snap, idx) => {
        if (snap.exists()) {
          unavailableNums.push(uniqueNums[idx]);
        }
      });

      if (unavailableNums.length > 0) {
        throw new Error(
          `የሚከተሉት ቁጥሮች አስቀድመው ተይዘዋል ወይም በማረጋገጥ ላይ ናቸው: ${unavailableNums
            .map((n) => `#${n}`)
            .join(', ')}`
        );
      }

      const expectedAmount = Number((uniqueNums.length * publicRound.ticketPrice).toFixed(2));
      const paidAmount = Math.max(1, Number(params.paidAmount) || expectedAmount);

      const orderDoc = {
        id: orderId,
        roundId: params.roundId,
        ownerId: publicRound.ownerId,
        customerUid: params.customerUid,
        buyerName,
        buyerPhone,
        ticketNumbers: uniqueNums,
        ticketCount: uniqueNums.length,
        expectedAmount,
        paidAmount,
        bankCode: clampStr(params.bankCode || 'OTHER', LOTTERY_LIMITS.BANK_CODE_MAX),
        bankName: clampStr(params.bankName || 'ባንክ', LOTTERY_LIMITS.BANK_NAME_MAX),
        recipientAccountNumber: clampStr(
          params.recipientAccountNumber || '',
          LOTTERY_LIMITS.ACCOUNT_NUMBER_MAX
        ),
        referenceNumber,
        note: clampStr(params.note || '', LOTTERY_LIMITS.NOTES_MAX),
        status: 'pending' as const,
        ethDate: clampStr(eth.formattedDateShort, 80),
        ethTime: clampStr(eth.formattedTime, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const orderRef = doc(db, 'publicRounds', params.roundId, 'bankOrders', orderId);
      tx.set(orderRef, orderDoc);

      slotRefs.forEach((slotRef, idx) => {
        tx.set(slotRef, {
          ticketNumber: uniqueNums[idx],
          roundId: params.roundId,
          status: 'pending',
          orderId,
          customerUid: params.customerUid,
          updatedAt: serverTimestamp(),
        });
      });

      return orderDoc;
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('ተይዘዋል') ||
        error.message.includes('ተዘግቷል') ||
        error.message.includes('አልተገኘም') ||
        error.message.includes('ክልል'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, orderPath);
  }
}

export async function verifyAndApproveBankOrder(params: {
  round: LotteryRound;
  ownerId: string;
  order: BankOrder;
}): Promise<void> {
  const { round, ownerId, order } = params;
  const orderPath = `publicRounds/${round.id}/bankOrders/${order.id}`;
  const eth = getEthiopianDateTime();

  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'publicRounds', round.id, 'bankOrders', order.id);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) {
        throw new Error('የባንክ ትዕዛዙ አልተገኘም።');
      }
      const liveOrder = orderSnap.data() as BankOrder;
      if (liveOrder.status !== 'pending') {
        throw new Error('ይህ የባንክ ትዕዛዝ አስቀድሞ ተስተናግዷል።');
      }

      const ticketRefs = liveOrder.ticketNumbers.map((num) =>
        doc(db, 'rounds', round.id, 'tickets', String(num))
      );
      const ticketSnaps = await Promise.all(ticketRefs.map((r) => tx.get(r)));
      const conflicted: number[] = [];
      ticketSnaps.forEach((snap, idx) => {
        if (snap.exists()) {
          conflicted.push(liveOrder.ticketNumbers[idx]);
        }
      });

      if (conflicted.length > 0) {
        throw new Error(
          `የሚከተሉት ቁጥሮች በዋናው ሰንጠረዥ ላይ አስቀድመው ተይዘዋል: ${conflicted.map((n) => `#${n}`).join(', ')}`
        );
      }

      const count = liveOrder.ticketNumbers.length;
      const maxTotalPayable = round.ticketPrice * count;
      let remainingPool = Math.max(0, Math.min(maxTotalPayable, Number(liveOrder.paidAmount) || 0));
      let totalRecordedIncome = 0;

      const bankNote = clampStr(
        `በባንክ የተከፈለ (${liveOrder.bankName} · Ref: ${liveOrder.referenceNumber})${
          liveOrder.note ? ` — ${liveOrder.note}` : ''
        }`,
        LOTTERY_LIMITS.NOTES_MAX
      );

      liveOrder.ticketNumbers.forEach((num, idx) => {
        const remainingCount = count - idx;
        const share =
          remainingCount === 1
            ? Math.min(round.ticketPrice, Number(remainingPool.toFixed(2)))
            : Math.min(round.ticketPrice, Number((remainingPool / remainingCount).toFixed(2)));
        remainingPool = Math.max(0, Number((remainingPool - share).toFixed(2)));
        totalRecordedIncome = Number((totalRecordedIncome + share).toFixed(2));

        const remainingAmount = Math.max(0, Number((round.ticketPrice - share).toFixed(2)));
        const paymentStatus: PaymentStatus =
          remainingAmount === 0 ? 'paid' : share > 0 ? 'partial' : 'reserved';

        tx.set(ticketRefs[idx], {
          ticketNumber: num,
          roundId: round.id,
          ownerId,
          buyerName: clampStr(liveOrder.buyerName, LOTTERY_LIMITS.NAME_MAX),
          buyerPhone: clampStr(liveOrder.buyerPhone, LOTTERY_LIMITS.PHONE_MAX),
          ticketPrice: round.ticketPrice,
          paidAmount: share,
          remainingAmount,
          bonusAmount: 0,
          bonusNote: '',
          paymentStatus,
          notes: bankNote,
          ethDate: clampStr(eth.formattedDateShort, 80),
          ethTime: clampStr(eth.formattedTime, 40),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const slotRef = doc(db, 'publicRounds', round.id, 'slots', String(num));
        tx.set(slotRef, {
          ticketNumber: num,
          roundId: round.id,
          status: 'taken',
          updatedAt: serverTimestamp(),
        });
      });

      if (totalRecordedIncome > 0) {
        const txId = makeSafeId('tx');
        const selectionLabel =
          liveOrder.ticketNumbers.length === 1
            ? `#${liveOrder.ticketNumbers[0]}`
            : liveOrder.ticketNumbers.slice(0, 5).map((n) => `#${n}`).join(', ') +
              (liveOrder.ticketNumbers.length > 5 ? ` (+${liveOrder.ticketNumbers.length - 5})` : '');

        tx.set(doc(db, 'rounds', round.id, 'transactions', txId), {
          id: txId,
          roundId: round.id,
          ownerId,
          type: 'income',
          category: 'ticket_sale',
          description: clampStr(
            `በባንክ ክፍያ (${liveOrder.bankName} / ${liveOrder.referenceNumber}) — ${liveOrder.buyerName} (${selectionLabel})`,
            LOTTERY_LIMITS.DESCRIPTION_MAX
          ),
          amount: totalRecordedIncome,
          ticketNumber: liveOrder.ticketNumbers[0] ?? 0,
          ethDate: clampStr(eth.formattedDateShort, 80),
          ethTime: clampStr(eth.formattedTime, 40),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(orderRef, {
        status: 'verified',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('ተይዘዋል') ||
        error.message.includes('ተስተናግዷል') ||
        error.message.includes('አልተገኘም'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, orderPath);
  }
}

export async function rejectBankOrder(params: {
  roundId: string;
  order: BankOrder;
}): Promise<void> {
  const { roundId, order } = params;
  const orderPath = `publicRounds/${roundId}/bankOrders/${order.id}`;

  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'publicRounds', roundId, 'bankOrders', order.id);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) {
        throw new Error('የባንክ ትዕዛዙ አልተገኘም።');
      }
      const liveOrder = orderSnap.data() as BankOrder;
      const slotRefs = liveOrder.ticketNumbers.map((num) =>
        doc(db, 'publicRounds', roundId, 'slots', String(num))
      );
      const slotSnaps = await Promise.all(slotRefs.map((r) => tx.get(r)));

      tx.update(orderRef, {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });

      slotSnaps.forEach((snap, idx) => {
        if (snap.exists()) {
          const slotData = snap.data() as PublicSlot;
          if (slotData.status === 'pending' && slotData.orderId === liveOrder.id) {
            tx.delete(slotRefs[idx]);
          }
        }
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, orderPath);
  }
}
