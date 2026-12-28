import { Download, Eye, PhoneCall, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ExchangeTransaction, ProcessingStatus } from '../shared/types';
import { StatusText } from './StatusText';

interface TransactionsViewProps {
  transactions: ExchangeTransaction[];
  canOpenDialer: boolean;
  onSelectForDialer: (tx: ExchangeTransaction) => void;
}

const STATUS_FILTERS: { id: 'ALL' | ProcessingStatus; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'Awaiting Confirmation', label: 'Awaiting' },
  { id: 'Dialer Opened', label: 'Dialer Opened' },
  { id: 'Payment Confirmed', label: 'Confirmed' },
  { id: 'Payment Failed', label: 'Failed' },
];

export function TransactionsView({
  transactions,
  canOpenDialer,
  onSelectForDialer,
}: TransactionsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ProcessingStatus>(
    'ALL'
  );
  const [providerFilter, setProviderFilter] = useState<string>('ALL');
  const [inspectedTx, setInspectedTx] = useState<ExchangeTransaction | null>(
    null
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (statusFilter !== 'ALL' && tx.processingStatus !== statusFilter) {
        return false;
      }
      if (providerFilter !== 'ALL' && tx.provider !== providerFilter) {
        return false;
      }
      if (!q) return true;
      return (
        tx.id.toLowerCase().includes(q) ||
        tx.senderPhone.toLowerCase().includes(q) ||
        tx.smsReference.toLowerCase().includes(q) ||
        tx.ussdCode.toLowerCase().includes(q) ||
        tx.provider.toLowerCase().includes(q)
      );
    });
  }, [transactions, search, statusFilter, providerFilter]);

  function handleExportCsv() {
    const headers = [
      'ID',
      'Provider',
      'SenderPhone',
      'USDAmount',
      'ExchangeRate',
      'SOSAmount',
      'USSDCode',
      'SMSReference',
      'SMSTimestamp',
      'ProcessingStatus',
      'PaymentStatus',
      'Operator',
      'Notes',
    ];
    const rows = filtered.map((t) =>
      [
        t.id,
        t.provider,
        t.senderPhone,
        t.usdAmount,
        t.exchangeRate,
        t.sosAmount,
        t.ussdCode,
        t.smsReference,
        t.smsTimestamp,
        t.processingStatus,
        t.paymentStatus,
        t.operatorName,
        (t.notes ?? '').replace(/"/g, '""'),
      ]
        .map((v) => `"${v}"`)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `garoose-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search phone, SMS reference, USSD code, or ID..."
              aria-label="Search transactions"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            aria-label="Filter by provider"
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            <option value="ALL">All Providers</option>
            <option value="eDahab Dollar">eDahab Dollar (*770*)</option>
            <option value="ZAAD Dollar">ZAAD Dollar / Telesom (*220*)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {STATUS_FILTERS.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-600">
            No transactions match the current search or status filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">ID / Timestamp</th>
                  <th className="py-3 px-4">Provider</th>
                  <th className="py-3 px-4">Sender Phone</th>
                  <th className="py-3 px-4 text-right">USD</th>
                  <th className="py-3 px-4 text-right">Rate</th>
                  <th className="py-3 px-4 text-right">SOS Payout</th>
                  <th className="py-3 px-4">USSD Code</th>
                  <th className="py-3 px-4">SMS Ref</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((tx) => (
                  <tr
                    key={tx.id}
                    className="hover:bg-slate-50 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-mono text-xs font-medium text-slate-900">
                        {tx.id}
                      </div>
                      <div className="font-mono text-xs text-slate-500 tabular-nums">
                        {tx.smsTimestamp}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-800 whitespace-nowrap">
                      {tx.provider}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-900">
                      {tx.senderPhone}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      ${tx.usdAmount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {Number(tx.exchangeRate).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {Number(tx.sosAmount).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700">
                      {tx.ussdCode || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">
                      {tx.smsReference}
                    </td>
                    <td className="py-3 px-4">
                      <StatusText status={tx.processingStatus} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setInspectedTx(tx)}
                          title="Inspect audit details"
                          className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {tx.paymentStatus === 'Pending' && (
                          <button
                            type="button"
                            disabled={!canOpenDialer}
                            onClick={() => onSelectForDialer(tx)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
                          >
                            <PhoneCall className="w-3 h-3" />
                            <span>Dial / Confirm</span>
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

      {/* Transaction Detail Inspection Drawer */}
      {inspectedTx && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Transaction Details"
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
        >
          <div className="w-full max-w-md bg-white h-full border-l border-slate-200 p-6 overflow-y-auto space-y-6">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Transaction Record {inspectedTx.id}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {inspectedTx.provider} · Ref {inspectedTx.smsReference}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedTx(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Processing Status</span>
                <StatusText status={inspectedTx.processingStatus} />
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Payment Outcome</span>
                <span className="font-medium text-slate-900">
                  {inspectedTx.paymentStatus}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Sender Number</span>
                <span className="font-mono tabular-nums font-medium">
                  {inspectedTx.senderPhone}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">USD Received</span>
                <span className="font-mono tabular-nums font-medium">
                  ${inspectedTx.usdAmount}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Frozen Exchange Rate</span>
                <span className="font-mono tabular-nums">
                  {Number(inspectedTx.exchangeRate).toLocaleString()} SOS / USD
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Calculated Payout</span>
                <span className="font-mono tabular-nums font-bold text-emerald-800">
                  {Number(inspectedTx.sosAmount).toLocaleString()} SOS
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Generated USSD</span>
                <span className="font-mono tabular-nums font-semibold">
                  {inspectedTx.ussdCode}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Operator</span>
                <span className="text-slate-900">{inspectedTx.operatorName}</span>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-500 mb-1.5">
                Original SMS Payload (Read-Only)
              </div>
              <pre className="font-mono text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 whitespace-pre-wrap break-words">
                {inspectedTx.rawSms}
              </pre>
            </div>

            {inspectedTx.notes && (
              <div>
                <div className="text-xs font-medium text-slate-500 mb-1">
                  Operator Notes
                </div>
                <p className="text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  {inspectedTx.notes}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
