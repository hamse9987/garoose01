import Decimal from 'decimal.js';
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  MessageSquarePlus,
  PhoneCall,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import type {
  AdminSettings,
  ExchangeTransaction,
  PaymentStatus,
  ProviderName,
  StaffMember,
} from '../shared/types';
import { StatusText } from './StatusText';

import {
  calculateSosAmount,
  generateUssdCode,
} from '../shared/exchangeEngine';

interface LiveQueueViewProps {
  settings: AdminSettings;
  transactions: ExchangeTransaction[];
  activeStaff: StaffMember;
  onOpenIngest: () => void;
  onCalculateTx: (id: string) => Promise<void>;
  onSelectForDialer: (tx: ExchangeTransaction) => void;
  onQuickConfirm: (id: string, outcome: PaymentStatus) => Promise<void>;
  onOpenAllTransactions: () => void;
}

export function LiveQueueView({
  settings,
  transactions,
  activeStaff,
  onOpenIngest,
  onCalculateTx,
  onSelectForDialer,
  onQuickConfirm,
  onOpenAllTransactions,
}: LiveQueueViewProps) {
  const [providerFilter, setProviderFilter] = useState<'ALL' | ProviderName>('ALL');

  const allPendingQueue = transactions.filter(
    (t) =>
      t.processingStatus !== 'Payment Confirmed' &&
      t.processingStatus !== 'Payment Failed'
  );

  const edahabPendingCount = allPendingQueue.filter(
    (t) => t.provider === 'eDahab Dollar'
  ).length;
  const zaadPendingCount = allPendingQueue.filter(
    (t) => t.provider === 'ZAAD Dollar'
  ).length;

  const pendingQueue =
    providerFilter === 'ALL'
      ? allPendingQueue
      : allPendingQueue.filter((t) => t.provider === providerFilter);

  const confirmedTxs = transactions.filter(
    (t) => t.paymentStatus === 'Successful'
  );

  const totalUsdVolume = confirmedTxs
    .reduce((acc, t) => acc.plus(new Decimal(t.usdAmount)), new Decimal(0))
    .toFixed(2);

  const totalSosPaid = confirmedTxs
    .reduce((acc, t) => acc.plus(new Decimal(t.sosAmount)), new Decimal(0))
    .toFixed(0);

  const providerTransactions =
    providerFilter === 'ALL'
      ? transactions
      : transactions.filter((t) => t.provider === providerFilter);

  const focalTx = pendingQueue[0] ?? providerTransactions[0] ?? null;

  return (
    <div className="space-y-8">
      {/* 4-Column Summary Strip (flat hairline surface, zero nested cards) */}
      <section
        aria-label="Daily Exchange Summary"
        className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
      >
        <div className="p-5">
          <div className="text-xs text-slate-500">Active Admin Rate</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
            {Number(settings.exchangeRate).toLocaleString()} SOS
          </div>
          <div className="text-xs text-slate-500 mt-1">Per 1.00 USD received</div>
        </div>

        <div className="p-5">
          <div className="text-xs text-slate-500">Pending Queue</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
            {allPendingQueue.length}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            eDahab: {edahabPendingCount} · ZAAD: {zaadPendingCount}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs text-slate-500">Confirmed USD Volume</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
            ${totalUsdVolume}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {confirmedTxs.length} settled payouts
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs text-slate-500">Settled SOS Disbursed</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-emerald-800 mt-1">
            {Number(totalSosPaid).toLocaleString()} SOS
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Rate locked per transaction
          </div>
        </div>
      </section>

      {/* Primary Operational Split: Active Dispatch Card + Pending SMS-to-USSD Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Focal Active Transaction Verification & USSD Workbench */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Next USSD Dispatch
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Verify extracted SMS details before opening the phone dialer
              </p>
            </div>
            {focalTx && <StatusText status={focalTx.processingStatus} />}
          </div>

          {focalTx ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-y-4 gap-x-6 py-4 border-y border-slate-100 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Provider</div>
                  <div className="font-medium text-slate-900 mt-0.5">
                    {focalTx.provider}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">SMS Reference</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                    {focalTx.smsReference}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Sender Phone</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {focalTx.senderPhone}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">USD Received</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    ${focalTx.usdAmount}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Exchange Rate Used</div>
                  <div className="font-mono tabular-nums text-slate-700 mt-0.5">
                    {Number(focalTx.exchangeRate).toLocaleString()} SOS
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Calculated Payout</div>
                  <div className="font-mono tabular-nums font-bold text-emerald-800 mt-0.5">
                    {Number(focalTx.sosAmount).toLocaleString()} SOS
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                  <span>Prepared USSD Code</span>
                  <span className="font-mono">
                    {focalTx.provider === 'eDahab Dollar'
                      ? `*${settings.edahabUssdPrefix}*PHONE*SOS#`
                      : `*${settings.zaadUssdPrefix}*PHONE*SOS#`}
                  </span>
                </div>
                <div className="font-mono tabular-nums text-xl font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 tracking-tight">
                  {focalTx.ussdCode || 'Pending calculation'}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-500 mb-1">Original SMS</div>
                <p className="font-mono text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                  {focalTx.rawSms}
                </p>
              </div>

              <div className="space-y-2.5 pt-1">
                {focalTx.processingStatus === 'SMS Received' ? (
                  <button
                    type="button"
                    onClick={() => onCalculateTx(focalTx.id)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Calculator className="w-4 h-4" />
                    <span>Calculate SOS & USSD</span>
                  </button>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={!activeStaff.canOpenDialer}
                      onClick={() =>
                        onSelectForDialer({
                          ...focalTx,
                          provider: 'eDahab Dollar',
                          ussdCode: (() => {
                            try {
                              const sos =
                                focalTx.sosAmount !== '0'
                                  ? focalTx.sosAmount
                                  : calculateSosAmount(
                                      focalTx.usdAmount,
                                      focalTx.exchangeRate
                                    );
                              return generateUssdCode(
                                focalTx.senderPhone,
                                sos,
                                settings.edahabUssdPrefix
                              );
                            } catch {
                              return focalTx.ussdCode;
                            }
                          })(),
                        })
                      }
                      className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <PhoneCall className="w-4 h-4 shrink-0" />
                      <span>eDahab Dialer (*{settings.edahabUssdPrefix}*)</span>
                    </button>

                    <button
                      type="button"
                      disabled={!activeStaff.canOpenDialer}
                      onClick={() =>
                        onSelectForDialer({
                          ...focalTx,
                          provider: 'ZAAD Dollar',
                          ussdCode: (() => {
                            try {
                              const sos =
                                focalTx.sosAmount !== '0'
                                  ? focalTx.sosAmount
                                  : calculateSosAmount(
                                      focalTx.usdAmount,
                                      focalTx.exchangeRate
                                    );
                              return generateUssdCode(
                                focalTx.senderPhone,
                                sos,
                                settings.zaadUssdPrefix
                              );
                            } catch {
                              return focalTx.ussdCode;
                            }
                          })(),
                        })
                      }
                      className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <PhoneCall className="w-4 h-4 shrink-0" />
                      <span>ZAAD Dialer (*{settings.zaadUssdPrefix}*)</span>
                    </button>
                  </div>
                )}

                {focalTx.processingStatus === 'Dialer Opened' &&
                  activeStaff.canConfirmPayment && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onQuickConfirm(focalTx.id, 'Successful')
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Confirm Paid</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickConfirm(focalTx.id, 'Failed')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Mark Failed</span>
                      </button>
                    </>
                  )}
              </div>
            </div>
          ) : (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                No incoming eDahab or ZAAD transactions in the queue yet.
              </p>
              <button
                type="button"
                onClick={onOpenIngest}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span>Simulate Incoming SMS</span>
              </button>
            </div>
          )}
        </section>

        {/* Right: Active Processing Queue Table */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  SMS-to-USSD Action Queue
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Separated carrier routing: eDahab (*{settings.edahabUssdPrefix}*) and Telesom ZAAD (*{settings.zaadUssdPrefix}*)
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAllTransactions}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:text-emerald-900 whitespace-nowrap shrink-0"
              >
                <span>View Full Ledger</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'ALL', label: `All (${allPendingQueue.length})` },
                  {
                    id: 'eDahab Dollar',
                    label: `eDahab *${settings.edahabUssdPrefix}* (${edahabPendingCount})`,
                  },
                  {
                    id: 'ZAAD Dollar',
                    label: `ZAAD *${settings.zaadUssdPrefix}* (${zaadPendingCount})`,
                  },
                ] as const
              ).map((tab) => {
                const active = providerFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setProviderFilter(tab.id)}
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
          </div>

          {pendingQueue.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                All received SMS receipts have been resolved.
              </p>
              <button
                type="button"
                onClick={onOpenIngest}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span>Process Another SMS</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Provider / Ref</th>
                    <th className="py-3 px-4">Sender</th>
                    <th className="py-3 px-4 text-right">USD</th>
                    <th className="py-3 px-4 text-right">SOS Payout</th>
                    <th className="py-3 px-4">USSD Code</th>
                    <th className="py-3 px-4">Stage</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {pendingQueue.map((tx) => (
                    <tr
                      key={tx.id}
                      className="hover:bg-slate-50 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">
                          {tx.provider}
                        </div>
                        <div className="font-mono text-xs text-slate-500">
                          {tx.smsReference}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-800">
                        {tx.senderPhone}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        ${tx.usdAmount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-800">
                        {tx.sosAmount === '0'
                          ? '—'
                          : Number(tx.sosAmount).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700">
                        {tx.ussdCode || 'Pending calc'}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={tx.processingStatus} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        {tx.processingStatus === 'SMS Received' ? (
                          <button
                            type="button"
                            onClick={() => onCalculateTx(tx.id)}
                            className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors whitespace-nowrap"
                          >
                            Calculate
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!activeStaff.canOpenDialer}
                            onClick={() => onSelectForDialer(tx)}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
                          >
                            {tx.processingStatus === 'Dialer Opened'
                              ? 'Confirm'
                              : 'Open Dialer'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
