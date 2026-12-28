import { AlertTriangle, CheckCircle2, MessageSquare, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  calculateSosAmount,
  generateUssdCode,
  getProviderUssdPrefix,
  parseIncomingSms,
} from '../shared/exchangeEngine';
import type { AdminSettings, SmsParserRule } from '../shared/types';

interface SmsIngestModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AdminSettings;
  parsers: SmsParserRule[];
  onSubmitSms: (payload: { rawSms: string; senderHeader: string }) => Promise<void>;
}

const SAMPLE_PRESETS = [
  {
    id: 'edahab_20',
    label: 'eDahab $20 (634433912)',
    senderHeader: 'eDahab',
    body: () =>
      `eDahab: Waxaad ka heshay $20.00 number 634433912. Ref: EDH${Math.floor(
        100000 + Math.random() * 900000
      )} Date: 2026-12-16 15:10`,
  },
  {
    id: 'zaad_75',
    label: 'ZAAD $75.50 (634190284)',
    senderHeader: 'ZAAD',
    body: () =>
      `ZAAD Service: Waxaad $75.50 ka heshay number: +252634190284, Tix: ZAD${Math.floor(
        100000 + Math.random() * 900000
      )}, 2026-12-16 15:14`,
  },
  {
    id: 'duplicate_test',
    label: 'Duplicate Ref Test (EDH908412)',
    senderHeader: 'eDahab',
    body: () =>
      'eDahab: Waxaad ka heshay $20.00 number 634433912. Ref: EDH908412 Date: 2026-12-16 14:22',
  },
  {
    id: 'unrelated_sms',
    label: 'Unrelated Personal SMS',
    senderHeader: '+252634001122',
    body: () =>
      'Asc walaal, maanta xafiiska imaw 4pm si aan uga wada hadalno xisaabaadka.',
  },
];

export function SmsIngestModal({
  isOpen,
  onClose,
  settings,
  parsers,
  onSubmitSms,
}: SmsIngestModalProps) {
  const [senderHeader, setSenderHeader] = useState('eDahab');
  const [rawSms, setRawSms] = useState(
    'eDahab: Waxaad ka heshay $20.00 number 634433912. Ref: EDH914502 Date: 2026-12-16 15:10'
  );
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const livePreview = useMemo(() => {
    const parsed = parseIncomingSms(
      rawSms,
      senderHeader,
      parsers,
      new Date().toISOString()
    );
    if (!parsed.matched || !parsed.usdAmount || !parsed.senderPhone) {
      return { parsed, sosAmount: null, ussdCode: null };
    }
    try {
      const sosAmount = calculateSosAmount(
        parsed.usdAmount,
        settings.exchangeRate
      );
      const prefix = getProviderUssdPrefix(
        parsed.provider || '',
        settings.edahabUssdPrefix,
        settings.zaadUssdPrefix
      );
      const ussdCode = generateUssdCode(
        parsed.senderPhone,
        sosAmount,
        prefix
      );
      return { parsed, sosAmount, ussdCode };
    } catch {
      return { parsed, sosAmount: null, ussdCode: null };
    }
  }, [
    rawSms,
    senderHeader,
    parsers,
    settings.exchangeRate,
    settings.edahabUssdPrefix,
    settings.zaadUssdPrefix,
  ]);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    setSubmitting(true);
    try {
      await onSubmitSms({ rawSms, senderHeader });
      onClose();
    } catch (err) {
      setServerError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ingest-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-5 h-5 text-emerald-700" />
            <h2
              id="ingest-modal-title"
              className="font-display text-base font-semibold text-slate-900"
            >
              Incoming SMS Processor & Simulator
            </h2>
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

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-500">
                Real SMS Clipboard Import or Test Message
              </p>
              <button
                type="button"
                onClick={async () => {
                  setServerError(null);
                  try {
                    const text = await navigator.clipboard.readText();
                    if (!text.trim()) {
                      setServerError('Clipboard is empty. Copy an eDahab or ZAAD SMS first.');
                      return;
                    }
                    setRawSms(text.trim());
                    if (/edahab|somtel/i.test(text)) {
                      setSenderHeader('eDahab');
                    } else if (/zaad|telesom/i.test(text)) {
                      setSenderHeader('ZAAD');
                    }
                  } catch {
                    setServerError(
                      'Clipboard access was blocked by the browser. Paste the SMS text directly into the box below.'
                    );
                  }
                }}
                className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                Paste SMS from Phone
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {SAMPLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setSenderHeader(preset.senderHeader);
                    setRawSms(preset.body());
                    setServerError(null);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              Auto APK webhook: <span className="font-mono text-slate-700">POST /api/sms/webhook</span> with header <span className="font-mono text-slate-700">X-Webhook-Key</span> (create in <span className="font-medium text-slate-700">Admin &amp; Keys</span>).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="sms-sender-header"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                SMS Sender Header
              </label>
              <input
                id="sms-sender-header"
                type="text"
                value={senderHeader}
                onChange={(e) => {
                  setSenderHeader(e.target.value);
                  setServerError(null);
                }}
                placeholder="e.g. eDahab or ZAAD"
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:border-emerald-700"
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="sms-raw-body"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Raw Incoming SMS Body
              </label>
              <textarea
                id="sms-raw-body"
                rows={3}
                value={rawSms}
                onChange={(e) => {
                  setRawSms(e.target.value);
                  setServerError(null);
                }}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:border-emerald-700"
              />
            </div>
          </div>

          {/* Live dry-run parser extraction preview */}
          <div className="border border-slate-200 rounded-lg bg-slate-50 p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-700">
                Live Parser & USSD Preview
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Rate: {Number(settings.exchangeRate).toLocaleString()} SOS / USD
              </span>
            </div>

            {livePreview.parsed.matched ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-slate-500">Provider</div>
                  <div className="font-medium text-slate-900 mt-0.5 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>{livePreview.parsed.provider}</span>
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Sender Phone</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                    {livePreview.parsed.senderPhone}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">USD Amount</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                    ${livePreview.parsed.usdAmount}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Reference</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                    {livePreview.parsed.smsReference}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Calculated SOS</div>
                  <div className="font-mono tabular-nums font-semibold text-emerald-800 mt-0.5">
                    {livePreview.sosAmount
                      ? `${Number(livePreview.sosAmount).toLocaleString()} SOS`
                      : 'Pending manual calc'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Generated USSD</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {livePreview.ussdCode || '—'}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2 text-xs text-amber-800">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{livePreview.parsed.reason}</span>
              </div>
            )}
          </div>

          {!settings.autoSmsReading && (
            <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Automatic SMS reading is currently disabled in Admin settings. Re-enable it to ingest incoming messages.
            </div>
          )}

          {serverError && (
            <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {serverError}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 min-h-[40px] text-sm font-medium text-slate-700 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !settings.autoSmsReading}
              className="px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {submitting ? 'Processing...' : 'Process Incoming SMS'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
