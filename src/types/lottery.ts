import type { Timestamp } from 'firebase/firestore';

export type RoundStatus = 'active' | 'drawn' | 'closed';
export type PaymentStatus = 'paid' | 'partial' | 'reserved';
export type PayoutStatus = 'pending' | 'paid';
export type TransactionType = 'income' | 'expense';
export type TransactionCategory =
  | 'ticket_sale'
  | 'balance_payment'
  | 'other_income'
  | 'prize_payout'
  | 'bonus'
  | 'operational_expense'
  | 'commission';

export type BankOrderStatus = 'pending' | 'verified' | 'rejected';

// Validation bounds synchronized verbatim with firebase-blueprint.json & firestore.rules
export const LOTTERY_LIMITS = {
  MIN_SLOTS: 5,
  MAX_SLOTS: 5000,
  MAX_TICKET_NUMBER: 100000,
  MAX_BULK_REGISTER: 400,
  MAX_CUSTOMER_ORDER_TICKETS: 50,
  MAX_BANK_ACCOUNTS: 25,
  MIN_WINNERS: 1,
  MAX_WINNERS: 50,
  TITLE_MAX: 120,
  NAME_MAX: 100,
  PHONE_MIN: 4,
  PHONE_MAX: 30,
  BANK_CODE_MAX: 32,
  BANK_NAME_MAX: 100,
  ACCOUNT_NUMBER_MAX: 60,
  REFERENCE_MAX: 80,
  BONUS_NOTE_MAX: 200,
  NOTES_MAX: 300,
  DESCRIPTION_MAX: 200,
} as const;

export interface BankAccountConfig {
  id: string;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
  isActive: boolean;
}

export interface LotteryRound {
  id: string;
  ownerId: string;
  title: string;
  roundNumber: number;
  startNumber?: number;
  totalSlots: number;
  ticketPrice: number;
  grandPrize: number;
  winnerCount: number;
  status: RoundStatus;
  ethDateCreated: string;
  ethTimeCreated: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface PublicRound {
  roundId: string;
  ownerId: string;
  title: string;
  roundNumber: number;
  startNumber: number;
  totalSlots: number;
  ticketPrice: number;
  grandPrize: number;
  winnerCount: number;
  status: RoundStatus;
  bankAccounts: BankAccountConfig[];
  updatedAt?: Timestamp | unknown;
}

export interface PublicSlot {
  ticketNumber: number;
  roundId: string;
  status: 'taken' | 'pending';
  orderId?: string;
  customerUid?: string;
  updatedAt?: Timestamp | unknown;
}

export interface BankOrder {
  id: string;
  roundId: string;
  ownerId: string;
  customerUid: string;
  buyerName: string;
  buyerPhone: string;
  ticketNumbers: number[];
  ticketCount: number;
  expectedAmount: number;
  paidAmount: number;
  bankCode: string;
  bankName: string;
  recipientAccountNumber: string;
  referenceNumber: string;
  note: string;
  status: BankOrderStatus;
  ethDate: string;
  ethTime: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface Ticket {
  ticketNumber: number;
  roundId: string;
  ownerId: string;
  buyerName: string;
  buyerPhone: string;
  ticketPrice: number;
  paidAmount: number;
  remainingAmount: number;
  bonusAmount: number;
  bonusNote: string;
  paymentStatus: PaymentStatus;
  notes: string;
  ethDate: string;
  ethTime: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface Winner {
  id: string;
  roundId: string;
  ownerId: string;
  rank: number;
  ticketNumber: number;
  winnerName: string;
  winnerPhone: string;
  prizeAmount: number;
  bonusAmount: number;
  payoutStatus: PayoutStatus;
  ethDate: string;
  ethTime: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface Transaction {
  id: string;
  roundId: string;
  ownerId: string;
  type: TransactionType;
  category: TransactionCategory;
  description: string;
  amount: number;
  ticketNumber: number;
  ethDate: string;
  ethTime: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export type DashboardTab =
  | 'overview'
  | 'grid'
  | 'participants'
  | 'winners'
  | 'finance'
  | 'bank'
  | 'report';
