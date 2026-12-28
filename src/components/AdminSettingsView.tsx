import {
  CheckCircle2,
  Fingerprint,
  Save,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  clearBiometricEnrollment,
  enrollBiometricLock,
  isBiometricLockEnabled,
  isPlatformBiometricAvailable,
  verifyBiometricLock,
} from '../shared/biometrics';
import {
  calculateSosAmount,
  parseIncomingSms,
} from '../shared/exchangeEngine';
import type {
  AdminSettings,
  AppUser,
  AuditLogEntry,
  SmsParserRule,
  StaffMember,
  StaffRole,
} from '../shared/types';
import { AdminAccessPanel } from './AdminAccessPanel';
import { WebhookSetupPanel } from './WebhookSetupPanel';

interface AdminSettingsViewProps {
  currentUser: AppUser;
  settings: AdminSettings;
  parsers: SmsParserRule[];
  staff: StaffMember[];
  auditLogs: AuditLogEntry[];
  activeStaff: StaffMember;
  onUpdateSettings: (payload: Partial<AdminSettings>) => Promise<void>;
  onSaveParser: (rule: SmsParserRule) => Promise<void>;
  onAddStaff: (name: string, role: StaffRole) => Promise<void>;
  onUpdateStaff: (
    id: string,
    patch: Partial<StaffMember>
  ) => Promise<void>;
  onUserUpdated?: () => void;
}

export function AdminSettingsView({
  currentUser,
  settings,
  parsers,
  staff,
  auditLogs,
  activeStaff,
  onUpdateSettings,
  onSaveParser,
  onAddStaff,
  onUpdateStaff,
  onUserUpdated,
}: AdminSettingsViewProps) {
  const [rateInput, setRateInput] = useState(settings.exchangeRate);
  const [edahabPrefixInput, setEdahabPrefixInput] = useState(
    settings.edahabUssdPrefix
  );
  const [zaadPrefixInput, setZaadPrefixInput] = useState(
    settings.zaadUssdPrefix
  );
  const [savingRate, setSavingRate] = useState(false);
  const [rateMessage, setRateMessage] = useState<string | null>(null);
  const [rateError, setRateError] = useState<string | null>(null);

  const [editingRuleId, setEditingRuleId] = useState<string>(
    parsers[0]?.id ?? ''
  );
  const [draftRules, setDraftRules] = useState<Record<string, SmsParserRule>>(
    () => Object.fromEntries(parsers.map((p) => [p.id, p]))
  );
  const [parserMessage, setParserMessage] = useState<string | null>(null);
  const [parserError, setParserError] = useState<string | null>(null);

  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('Cashier');

  const [bioAvailable, setBioAvailable] = useState<boolean | null>(null);
  const [bioEnabled, setBioEnabled] = useState<boolean>(() =>
    isBiometricLockEnabled()
  );
  const [bioMessage, setBioMessage] = useState<string | null>(null);
  const [bioError, setBioError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    isPlatformBiometricAvailable().then((ok) => {
      if (active) setBioAvailable(ok);
    });
    return () => {
      active = false;
    };
  }, []);

  const activeRule = draftRules[editingRuleId] ?? parsers[0];
  const ruleTestResult = activeRule
    ? parseIncomingSms(
        activeRule.sampleSms,
        activeRule.senderWhitelist.split(',')[0] ?? '',
        [activeRule],
        new Date().toISOString()
      )
    : null;

  let previewSos = '200000';
  try {
    previewSos = calculateSosAmount('20.00', rateInput);
  } catch {
    previewSos = '—';
  }

  async function handleSaveRate(e: React.FormEvent) {
    e.preventDefault();
    setRateMessage(null);
    setRateError(null);
    setSavingRate(true);
    try {
      await onUpdateSettings({
        exchangeRate: rateInput,
        edahabUssdPrefix: edahabPrefixInput,
        zaadUssdPrefix: zaadPrefixInput,
      });
      setRateMessage(
        'Exchange rate saved. Historical transactions remain locked at their original rates.'
      );
    } catch (err) {
      setRateError((err as Error).message);
    } finally {
      setSavingRate(false);
    }
  }

  async function handleToggleFlag(
    key: 'autoSmsReading' | 'autoCalculation' | 'autoDialerPrep',
    value: boolean
  ) {
    setRateError(null);
    try {
      await onUpdateSettings({ [key]: value });
    } catch (err) {
      setRateError((err as Error).message);
    }
  }

  async function handleSaveActiveParser() {
    if (!activeRule) return;
    setParserMessage(null);
    setParserError(null);
    try {
      await onSaveParser(activeRule);
      setParserMessage(`Saved parser configuration for ${activeRule.provider}.`);
    } catch (err) {
      setParserError((err as Error).message);
    }
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!newStaffName.trim()) return;
    await onAddStaff(newStaffName.trim(), newStaffRole);
    setNewStaffName('');
  }

  return (
    <div className="space-y-8">
      {/* Row 0: Admin & User Accounts + Activation Keys */}
      <AdminAccessPanel
        currentUser={currentUser}
        onUserUpdated={onUserUpdated}
      />

      {/* Row 0b: Automatic Android APK SMS Webhook */}
      <WebhookSetupPanel />

      {/* Row 1: Exchange Rate & Automation Policy */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Admin Exchange Rate Control
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Changes apply immediately to new SMS receipts without altering past records.
            </p>
          </div>

          <form onSubmit={handleSaveRate} className="space-y-4">
            <div>
              <label
                htmlFor="admin-exchange-rate"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Exchange Rate (SOS per 1 USD)
              </label>
              <input
                id="admin-exchange-rate"
                type="text"
                value={rateInput}
                disabled={!activeStaff.canEditRate}
                onChange={(e) => setRateInput(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="admin-edahab-prefix"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  eDahab (Somtel) USSD Prefix
                </label>
                <input
                  id="admin-edahab-prefix"
                  type="text"
                  value={edahabPrefixInput}
                  disabled={!activeStaff.canEditRate}
                  onChange={(e) => setEdahabPrefixInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-zaad-prefix"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  ZAAD (Telesom) USSD Prefix
                </label>
                <input
                  id="admin-zaad-prefix"
                  type="text"
                  value={zaadPrefixInput}
                  disabled={!activeStaff.canEditRate}
                  onChange={(e) => setZaadPrefixInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span>Example payout ($20.00 USD)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  $20.00 × {rateInput || '0'} ={' '}
                  {previewSos === '—'
                    ? 'Invalid'
                    : `${Number(previewSos).toLocaleString()} SOS`}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-slate-600">
                <span>eDahab Dialer Format</span>
                <span className="font-mono tabular-nums text-slate-900">
                  *{edahabPrefixInput.replace(/\D/g, '') || '770'}*634433912*
                  {previewSos === '—' ? 'AMOUNT' : previewSos}#
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-slate-600">
                <span>Telesom ZAAD Format</span>
                <span className="font-mono tabular-nums text-slate-900">
                  *{zaadPrefixInput.replace(/\D/g, '') || '220'}*634433912*
                  {previewSos === '—' ? 'AMOUNT' : previewSos}#
                </span>
              </div>
            </div>

            {rateMessage && (
              <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                {rateMessage}
              </div>
            )}
            {rateError && (
              <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {rateError}
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-slate-500">
                Last updated by {settings.updatedBy}
              </span>
              <button
                type="submit"
                disabled={!activeStaff.canEditRate || savingRate}
                className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Save className="w-4 h-4" />
                <span>{savingRate ? 'Saving...' : 'Update Rate'}</span>
              </button>
            </div>
          </form>
        </section>

        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Pipeline Automation & Safety Guardrails
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Control automatic stages while keeping manual dialer confirmation enforced.
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Automatic SMS Reading
                </div>
                <div className="text-xs text-slate-500">
                  Listen for incoming eDahab Dollar and ZAAD Dollar receipts
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoSmsReading}
                disabled={!activeStaff.canEditRate}
                onChange={(e) =>
                  handleToggleFlag('autoSmsReading', e.target.checked)
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
              />
            </label>

            <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Automatic SOS Calculation
                </div>
                <div className="text-xs text-slate-500">
                  Multiply incoming USD by active rate immediately on receipt
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoCalculation}
                disabled={!activeStaff.canEditRate}
                onChange={(e) =>
                  handleToggleFlag('autoCalculation', e.target.checked)
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
              />
            </label>

            <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Automatic Dialer Preparation
                </div>
                <div className="text-xs text-slate-500">
                  Validate and queue *{edahabPrefixInput.replace(/\D/g, '') || '770'}*NUMBER*AMOUNT# (eDahab) and *{zaadPrefixInput.replace(/\D/g, '') || '220'}*NUMBER*AMOUNT# (ZAAD)
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoDialerPrep}
                disabled={!activeStaff.canEditRate}
                onChange={(e) =>
                  handleToggleFlag('autoDialerPrep', e.target.checked)
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
              />
            </label>

            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <span>Manual Confirmation Before Dialer</span>
                </div>
                <div className="text-xs text-slate-500">
                  Mandatory safety policy: money is never sent without explicit operator approval
                </div>
              </div>
              <span className="text-xs font-medium text-emerald-800 whitespace-nowrap">
                Always Enforced
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Row 2: Configurable SMS Format Parsers */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Configurable Provider SMS Parsers
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Adjust regex extraction patterns and sender allowlists against real carrier SMS templates.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {parsers.map((rule) => (
              <button
                key={rule.id}
                type="button"
                onClick={() => {
                  setEditingRuleId(rule.id);
                  setParserMessage(null);
                  setParserError(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  editingRuleId === rule.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {rule.provider}
              </button>
            ))}
          </div>
        </div>

        {activeRule && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Sender ID Allowlist (comma separated)
                  </label>
                  <input
                    type="text"
                    disabled={!activeStaff.canEditParsers}
                    value={activeRule.senderWhitelist}
                    onChange={(e) =>
                      setDraftRules((prev) => ({
                        ...prev,
                        [activeRule.id]: {
                          ...activeRule,
                          senderWhitelist: e.target.value,
                        },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!activeStaff.canEditParsers}
                      checked={activeRule.enabled}
                      onChange={(e) =>
                        setDraftRules((prev) => ({
                          ...prev,
                          [activeRule.id]: {
                            ...activeRule,
                            enabled: e.target.checked,
                          },
                        }))
                      }
                      className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                    />
                    <span>Enable {activeRule.provider} parser</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    USD Amount Regex (Group 1)
                  </label>
                  <input
                    type="text"
                    disabled={!activeStaff.canEditParsers}
                    value={activeRule.amountRegex}
                    onChange={(e) =>
                      setDraftRules((prev) => ({
                        ...prev,
                        [activeRule.id]: {
                          ...activeRule,
                          amountRegex: e.target.value,
                        },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Sender Phone Regex (Group 1)
                  </label>
                  <input
                    type="text"
                    disabled={!activeStaff.canEditParsers}
                    value={activeRule.phoneRegex}
                    onChange={(e) =>
                      setDraftRules((prev) => ({
                        ...prev,
                        [activeRule.id]: {
                          ...activeRule,
                          phoneRegex: e.target.value,
                        },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Reference ID Regex (Group 1)
                  </label>
                  <input
                    type="text"
                    disabled={!activeStaff.canEditParsers}
                    value={activeRule.referenceRegex}
                    onChange={(e) =>
                      setDraftRules((prev) => ({
                        ...prev,
                        [activeRule.id]: {
                          ...activeRule,
                          referenceRegex: e.target.value,
                        },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Timestamp Regex (Group 1)
                  </label>
                  <input
                    type="text"
                    disabled={!activeStaff.canEditParsers}
                    value={activeRule.datetimeRegex}
                    onChange={(e) =>
                      setDraftRules((prev) => ({
                        ...prev,
                        [activeRule.id]: {
                          ...activeRule,
                          datetimeRegex: e.target.value,
                        },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {parserMessage && (
                <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  {parserMessage}
                </div>
              )}
              {parserError && (
                <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {parserError}
                </div>
              )}

              <button
                type="button"
                disabled={!activeStaff.canEditParsers}
                onClick={handleSaveActiveParser}
                className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>Save Parser Rule</span>
              </button>
            </div>

            <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-700">
                Sample Carrier Message Dry-Run Tester
              </div>
              <textarea
                rows={3}
                value={activeRule.sampleSms}
                onChange={(e) =>
                  setDraftRules((prev) => ({
                    ...prev,
                    [activeRule.id]: {
                      ...activeRule,
                      sampleSms: e.target.value,
                    },
                  }))
                }
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
              />
              {ruleTestResult?.matched ? (
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center gap-1.5 text-emerald-800 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Parser Matched Successfully</span>
                  </div>
                  <div className="font-mono text-slate-700">
                    USD: ${ruleTestResult.usdAmount} · Phone:{' '}
                    {ruleTestResult.senderPhone} · Ref:{' '}
                    {ruleTestResult.smsReference}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-red-700">
                  {ruleTestResult?.reason || 'Regex did not match sample SMS.'}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Row 3: Staff Permissions & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Staff Roles & Permissions
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Control who can edit exchange rates, open USSD dialer, or confirm payouts.
              </p>
            </div>
          </div>

          {activeStaff.role === 'Admin' && (
            <form
              onSubmit={handleCreateStaff}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                placeholder="New staff full name"
                className="flex-1 min-w-[160px] px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
              <select
                value={newStaffRole}
                onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="Cashier">Cashier</option>
                <option value="Auditor">Auditor</option>
                <option value="Admin">Admin</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add Staff</span>
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Name / Role</th>
                  <th className="py-2 px-2 text-center">Edit Rate</th>
                  <th className="py-2 px-2 text-center">Dialer</th>
                  <th className="py-2 px-2 text-center">Confirm</th>
                  <th className="py-2 pl-2 text-center">Parsers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staff.map((member) => (
                  <tr key={member.id}>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-slate-900">
                        {member.name}
                      </div>
                      <div className="text-slate-500">{member.role}</div>
                    </td>
                    {(
                      [
                        'canEditRate',
                        'canOpenDialer',
                        'canConfirmPayment',
                        'canEditParsers',
                      ] as const
                    ).map((permKey) => (
                      <td key={permKey} className="py-2.5 px-2 text-center">
                        <input
                          type="checkbox"
                          checked={member[permKey]}
                          disabled={activeStaff.role !== 'Admin'}
                          onChange={(e) =>
                            onUpdateStaff(member.id, {
                              [permKey]: e.target.checked,
                            })
                          }
                          className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Immutable Audit Trail
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every SMS ingestion, duplicate block, rate update, and USSD action is logged.
            </p>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-2.5 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900">
                    {log.action} · {log.actor}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <div className="text-slate-600">{log.details}</div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Row 4: Device Biometric Security (Fingerprint & Face ID) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Fingerprint className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Fingerprint & Face ID Device Lock
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {bioAvailable === null
                  ? 'Checking device biometric hardware...'
                  : bioAvailable
                    ? 'Platform Fingerprint / Face ID hardware detected on this device.'
                    : 'No WebAuthn platform Fingerprint/Face ID hardware detected in this browser. Biometric lock works on devices with Fingerprint or Face ID support.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {bioEnabled ? (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    setBioMessage(null);
                    setBioError(null);
                    try {
                      const ok = await verifyBiometricLock();
                      setBioMessage(
                        ok
                          ? 'Fingerprint / Face ID verification passed.'
                          : 'Verification cancelled.'
                      );
                    } catch (err) {
                      setBioError((err as Error).message);
                    }
                  }}
                  className="px-3.5 py-2 min-h-[40px] text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  Test Verify
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearBiometricEnrollment();
                    setBioEnabled(false);
                    setBioMessage('Biometric lock disabled on this device.');
                    setBioError(null);
                  }}
                  className="px-3.5 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  Disable Lock
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={bioAvailable === false}
                onClick={async () => {
                  setBioMessage(null);
                  setBioError(null);
                  try {
                    await enrollBiometricLock(activeStaff.name);
                    setBioEnabled(true);
                    setBioMessage(
                      'Fingerprint / Face ID enabled. Opening dialer buttons and app launch now require verification.'
                    );
                  } catch (err) {
                    setBioError((err as Error).message);
                  }
                }}
                className="px-4 py-2 min-h-[40px] text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                Enable Fingerprint / Face ID
              </button>
            )}
          </div>
        </div>

        {bioMessage && (
          <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
            {bioMessage}
          </div>
        )}
        {bioError && (
          <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {bioError}
          </div>
        )}
      </section>
    </div>
  );
}
