import {
  Check,
  CheckCircle2,
  Copy,
  PhoneCall,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import {
  calculateSosAmount,
  generateUssdCode,
  getProviderUssdPrefix,
  isValidUssdCode,
} from '../shared/exchangeEngine';
import {
  isBiometricLockEnabled,
  verifyBiometricLock,
} from '../shared/biometrics';
import type {
  ExchangeTransaction,
  PaymentStatus,
  ProviderName,
} from '../shared/types';

interface DialerConfirmModalProps {
  transaction: ExchangeTransaction | null;
  edahabUssdPrefix: string;
  zaadUssdPrefix: string;
  canOpenDialer: boolean;
  canConfirmPayment: boolean;
  onClose: () => void;
  onPrepareDialer: (id: string, targetProvider: ProviderName) => Promise<void>;
  onConfirmPayment: (
    id: string,
    outcome: PaymentStatus,
    notes: string
  ) => Promise<void>;
}

export function DialerConfirmModal({
  transaction,
  edahabUssdPrefix,
  zaadUssdPrefix,
  canOpenDialer,
  canConfirmPayment,
  onClose,
  onPrepareDialer,
  onConfirmPayment,
}: DialerConfirmModalProps) {
  const [operatorVerified, setOperatorVerified] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!transaction) return null;

  const sosAmount =
    transaction.sosAmount && transaction.sosAmount !== '0'
      ? transaction.sosAmount
      : (() => {
          try {
            return calculateSosAmount(
              transaction.usdAmount,
              transaction.exchangeRate
            );
          } catch {
            return '0';
          }
        })();

  const edahabPrefix = getProviderUssdPrefix(
    'eDahab Dollar',
    edahabUssdPrefix,
    zaadUssdPrefix
  );
  const zaadPrefix = getProviderUssdPrefix(
    'ZAAD Dollar',
    edahabUssdPrefix,
    zaadUssdPrefix
  );

  let edahabCode = '';
  let zaadCode = '';
  try {
    edahabCode = generateUssdCode(transaction.senderPhone, sosAmount, edahabPrefix);
  } catch {
    edahabCode = '';
  }
  try {
    zaadCode = generateUssdCode(transaction.senderPhone, sosAmount, zaadPrefix);
  } catch {
    zaadCode = '';
  }

  const validEdahab = isValidUssdCode(edahabCode, edahabPrefix);
  const validZaad = isValidUssdCode(zaadCode, zaadPrefix);
  const validUssd = validEdahab || validZaad;

  async function handleCopy() {
    if (!transaction) return;
    await navigator.clipboard.writeText(
      transaction.provider === 'eDahab Dollar' ? edahabCode : zaadCode
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleOpenProviderDialer(targetProvider: ProviderName) {
    if (!transaction || !operatorVerified) return;
    const code = targetProvider === 'eDahab Dollar' ? edahabCode : zaadCode;
    if (!code) return;

    setError(null);
    setBusy(true);
    try {
      if (isBiometricLockEnabled()) {
        const verified = await verifyBiometricLock();
        if (!verified) {
          setError('Fingerprint or Face ID verification did not succeed.');
          return;
        }
      }
      await onPrepareDialer(transaction.id, targetProvider);
      window.location.href = `tel:${encodeURIComponent(code)}`;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleOutcome(outcome: PaymentStatus) {
    if (!transaction) return;
    setError(null);
    setBusy(true);
    try {
      await onConfirmPayment(transaction.id, outcome, notes);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialer-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2
              id="dialer-modal-title"
              className="font-display text-base font-semibold text-slate-900"
            >
              Review & Confirm USSD Payment
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {transaction.id} · {transaction.provider} · Ref{' '}
              <span className="font-mono">{transaction.smsReference}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-slate-100">
            <div>
              <div className="text-xs text-slate-500">Sender Phone</div>
              <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
                {transaction.senderPhone}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">USD Received</div>
              <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
                ${transaction.usdAmount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Locked Rate</div>
              <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
                {Number(transaction.exchangeRate).toLocaleString()} SOS
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Payout Amount</div>
              <div className="font-mono tabular-nums text-sm font-bold text-emerald-800 mt-1">
                {Number(transaction.sosAmount).toLocaleString()} SOS
              </div>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs text-slate-500">
                  Validated USSD Dialer String
                </div>
                <div className="font-mono tabular-nums text-xl font-bold text-slate-900 mt-1 tracking-tight">
                  {transaction.ussdCode || 'Not calculated'}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!validUssd}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Code</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-slate-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              Opening the Android phone dialer only prefills{' '}
              <span className="font-mono font-semibold">
                {transaction.ussdCode}
              </span>{' '}
              via <span className="font-mono">Intent.ACTION_DIAL</span>. It will
              never transmit money automatically. You must manually press Call
              on the handset and confirm the telecom USSD response below.
            </div>
          </div>

          <label className="flex items-start gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={operatorVerified}
              onChange={(e) => setOperatorVerified(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
            />
            <span className="text-sm text-slate-700">
              I verified recipient{' '}
              <span className="font-mono font-semibold">
                {transaction.senderPhone}
              </span>{' '}
              and payout{' '}
              <span className="font-mono font-semibold">
                {Number(transaction.sosAmount).toLocaleString()} SOS
              </span>
              .
            </span>
          </label>

          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={!validEdahab || !operatorVerified || !canOpenDialer || busy}
                onClick={() => handleOpenProviderDialer('eDahab Dollar')}
                className="flex flex-col items-start gap-1 px-4 py-3 min-h-[56px] text-left text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors"
              >
                <span className="inline-flex items-center gap-2 text-sm font-semibold whitespace-nowrap">
                  <PhoneCall className="w-4 h-4 shrink-0" />
                  <span>eDahab Dialer (*{edahabPrefix}*)</span>
                </span>
                <span className="font-mono text-xs text-emerald-100 tabular-nums">
                  {edahabCode || 'Invalid number/amount'}
                </span>
              </button>

              <button
                type="button"
                disabled={!validZaad || !operatorVerified || !canOpenDialer || busy}
                onClick={() => handleOpenProviderDialer('ZAAD Dollar')}
                className="flex flex-col items-start gap-1 px-4 py-3 min-h-[56px] text-left text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors"
              >
                <span className="inline-flex items-center gap-2 text-sm font-semibold whitespace-nowrap">
                  <PhoneCall className="w-4 h-4 shrink-0" />
                  <span>ZAAD Dialer (*{zaadPrefix}*)</span>
                </span>
                <span className="font-mono text-xs text-slate-300 tabular-nums">
                  {zaadCode || 'Invalid number/amount'}
                </span>
              </button>
            </div>
            {!canOpenDialer && (
              <span className="block text-xs text-red-700">
                Active staff role cannot open the dialer.
              </span>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="text-xs font-semibold text-slate-700">
              Post-Dialer Session Outcome
            </div>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional USSD confirmation or failure note (e.g. Telesom MMI confirmed)"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />

            {error && (
              <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={!canConfirmPayment || busy}
                onClick={() => handleOutcome('Successful')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Mark Payment Confirmed</span>
              </button>
              <button
                type="button"
                disabled={!canConfirmPayment || busy}
                onClick={() => handleOutcome('Failed')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Mark Payment Failed</span>
              </button>
              <button
                type="button"
                disabled={!canConfirmPayment || busy}
                onClick={() => handleOutcome('Pending')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <span>Keep Pending</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
