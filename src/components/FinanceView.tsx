import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  LOTTERY_LIMITS,
  type LotteryRound,
  type Transaction,
  type TransactionCategory,
  type TransactionType,
} from '../types/lottery';
import { formatBirr } from '../utils/ethiopianCalendar';

interface FinanceViewProps {
  round: LotteryRound;
  canEdit: boolean;
  transactions: Transaction[];
  onAddTransaction: (params: {
    type: TransactionType;
    category: TransactionCategory;
    description: string;
    amount: number;
  }) => Promise<void>;
  onUpdateTransaction: (params: {
    txId: string;
    type: TransactionType;
    category: TransactionCategory;
    description: string;
    amount: number;
    ticketNumber?: number;
  }) => Promise<void>;
  onDeleteTransaction: (txId: string) => Promise<void>;
}

const CATEGORY_LABELS: Record<TransactionCategory, string> = {
  ticket_sale: 'የዕጣ ሽያጭ',
  balance_payment: 'ቀሪ ክፍያ',
  other_income: 'ሌላ ገቢ',
  prize_payout: 'የሽልማት ክፍያ',
  bonus: 'የተሰጠ ቦነስ',
  operational_expense: 'የስራ / አስተዳደር ወጪ',
  commission: 'የሽያጭ ኮሚሽን',
};

export const FinanceView: React.FC<FinanceViewProps> = ({
  canEdit,
  transactions,
  onAddTransaction,
  onUpdateTransaction,
  onDeleteTransaction,
}) => {
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [category, setCategory] = useState<TransactionCategory>('operational_expense');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'income' | 'expense'>('all');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const summary = useMemo(() => {
    let totalIncome = 0;
    let totalExpensesOnly = 0;
    let totalBonus = 0;
    let totalPrizes = 0;

    for (const tx of transactions) {
      if (tx.type === 'income') {
        totalIncome += tx.amount;
      } else {
        if (tx.category === 'bonus') totalBonus += tx.amount;
        else if (tx.category === 'prize_payout') totalPrizes += tx.amount;
        else totalExpensesOnly += tx.amount;
      }
    }

    const totalOutflow = totalExpensesOnly + totalBonus + totalPrizes;
    return {
      totalIncome,
      totalExpensesOnly,
      totalBonus,
      totalPrizes,
      totalOutflow,
      netBalance: totalIncome - totalOutflow,
    };
  }, [transactions]);

  const filtered = useMemo(() => {
    if (filterType === 'all') return transactions;
    return transactions.filter((tx) => tx.type === filterType);
  }, [transactions, filterType]);

  const handleTypeSwitch = (nextType: TransactionType) => {
    setTxType(nextType);
    setCategory(nextType === 'income' ? 'other_income' : 'operational_expense');
  };

  const startEditTx = (tx: Transaction) => {
    setEditingTx(tx);
    setTxType(tx.type);
    setCategory(tx.category);
    setDescription(tx.description);
    setAmount(String(tx.amount));
    setError(null);
  };

  const cancelEditTx = () => {
    setEditingTx(null);
    setTxType('expense');
    setCategory('operational_expense');
    setDescription('');
    setAmount('');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!description.trim()) {
      setError('እባክዎ የገቢ ወይም የወጪ ዝርዝር መግለጫ ያስገቡ።');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount < 0) {
      setError('እባክዎ ትክክለኛ የብር መጠን ያስገቡ።');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editingTx) {
        await onUpdateTransaction({
          txId: editingTx.id,
          type: txType,
          category,
          description: description.trim(),
          amount: numericAmount,
          ticketNumber: editingTx.ticketNumber,
        });
        cancelEditTx();
      } else {
        if (numericAmount <= 0) {
          setError('እባክዎ ከ 0 በላይ ትክክለኛ የብር መጠን ያስገቡ።');
          setSaving(false);
          return;
        }
        await onAddTransaction({
          type: txType,
          category,
          description: description.trim(),
          amount: numericAmount,
        });
        setDescription('');
        setAmount('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'መመዝገብ አልተቻለም።');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 4-column financial summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">ጠቅላላ የተሰበሰበ ገቢ</p>
          <p className="text-xl font-bold font-mono text-emerald-700 tabular-nums">
            {formatBirr(summary.totalIncome)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">የስራ እና ኮሚሽን ወጪ</p>
          <p className="text-xl font-bold font-mono text-red-700 tabular-nums">
            {formatBirr(summary.totalExpensesOnly)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">የተሰጠ ቦነስ + ሽልማት</p>
          <p className="text-xl font-bold font-mono text-amber-700 tabular-nums">
            {formatBirr(summary.totalBonus + summary.totalPrizes)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 mb-1">የተጣራ ቀሪ ገንዘብ (Net)</p>
          <p
            className={`text-xl font-bold font-mono tabular-nums ${
              summary.netBalance >= 0 ? 'text-slate-900' : 'text-red-700'
            }`}
          >
            {formatBirr(summary.netBalance)}
          </p>
        </div>
      </div>

      {/* Add / Edit Income or Expense Form */}
      {(canEdit || editingTx) && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900">
              {editingTx ? 'የገቢ / ወጪ መዝገብ ማስተካከያ (ኤዲት)' : 'አዲስ ገቢ ወይም ወጪ መመዝገቢያ'}
            </h3>
            <div className="flex items-center gap-2">
              {editingTx && (
                <button
                  type="button"
                  onClick={cancelEditTx}
                  className="inline-flex items-center gap-1 px-3 py-1 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <X className="w-3.5 h-3.5" />
                  ተመለስ
                </button>
              )}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => handleTypeSwitch('expense')}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                    txType === 'expense' ? 'bg-white text-red-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  ወጪ መዝግብ
                </button>
                <button
                  type="button"
                  onClick={() => handleTypeSwitch('income')}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                    txType === 'income' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  ሌላ ገቢ መዝግብ
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">ምድብ</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TransactionCategory)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {txType === 'expense' ? (
                  <>
                    <option value="operational_expense">የስራ / አስተዳደር ወጪ</option>
                    <option value="commission">የሽያጭ ኮሚሽን</option>
                    <option value="bonus">ቦነስ በውሳኔ</option>
                    <option value="prize_payout">የሽልማት ክፍያ</option>
                  </>
                ) : (
                  <>
                    <option value="other_income">ሌላ ገቢ</option>
                    <option value="ticket_sale">የዕጣ ሽያጭ</option>
                    <option value="balance_payment">ቀሪ ክፍያ</option>
                  </>
                )}
              </select>
            </div>

            <div className="md:col-span-5">
              <label className="block text-xs font-medium text-slate-700 mb-1">ዝርዝር መግለጫ</label>
              <input
                type="text"
                required
                maxLength={LOTTERY_LIMITS.DESCRIPTION_MAX}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  txType === 'expense' ? 'ለምሳሌ የቲኬት ህትመት ወይም የኮሚሽን ክፍያ' : 'ለምሳሌ ተጨማሪ ገቢ'
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">መጠን (ብር)</label>
              <input
                type="number"
                min={0}
                step="any"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={saving}
                className={`w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  txType === 'expense'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                <Plus className="w-4 h-4" />
                {saving ? 'በማስቀመጥ ላይ...' : editingTx ? 'ለውጡን አስቀምጥ' : 'መዝግብ'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Ledger Filter & Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">
            የገቢ እና ወጪ ዝርዝር መዝገብ ({filtered.length})
          </h3>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: 'ሁሉም' },
                { id: 'income', label: 'ገቢ ብቻ' },
                { id: 'expense', label: 'ወጪ ብቻ' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilterType(item.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  filterType === item.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            እስካሁን የተመዘገበ የገቢ ወይም የወጪ እንቅስቃሴ የለም።
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">ዓይነት</th>
                  <th className="py-2.5 px-4">ምድብ</th>
                  <th className="py-2.5 px-4">መግለጫ</th>
                  <th className="py-2.5 px-4">ቀን እና ሰዓት (ኢትዮጵያ)</th>
                  <th className="py-2.5 px-4 text-right">መጠን (ብር)</th>
                  <th className="py-2.5 px-4 text-right">እርምጃ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      {tx.type === 'income' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                          ገቢ
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          ወጪ
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">
                      {CATEGORY_LABELS[tx.category] ?? tx.category}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900 font-medium">{tx.description}</td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {tx.ethDate} · <span className="font-mono">{tx.ethTime}</span>
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono font-bold tabular-nums ${
                        tx.type === 'income' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {formatBirr(tx.amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => startEditTx(tx)}
                            className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 text-slate-700 hover:bg-slate-100 text-[11px] font-semibold rounded transition-colors whitespace-nowrap"
                          >
                            <Pencil className="w-3 h-3" />
                            ኤዲት
                          </button>
                        )}
                        {confirmDeleteId === tx.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                void onDeleteTransaction(tx.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1 bg-red-600 text-white text-[11px] font-semibold rounded whitespace-nowrap"
                            >
                              አረጋግጥ
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-1 text-[11px] text-slate-500 hover:text-slate-900"
                            >
                              ×
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(tx.id)}
                            aria-label="Delete transaction"
                            title="ሰርዝ"
                            className="p-1.5 rounded border border-slate-200 text-slate-500 hover:text-red-700 hover:border-red-300 hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
