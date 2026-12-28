import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Fingerprint,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminSettingsView } from './components/AdminSettingsView';
import { DialerConfirmModal } from './components/DialerConfirmModal';
import { LiveQueueView } from './components/LiveQueueView';
import { SmsIngestModal } from './components/SmsIngestModal';
import { type NavTab, TopBar } from './components/TopBar';
import { TransactionsView } from './components/TransactionsView';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase';
import {
  isBiometricLockEnabled,
  verifyBiometricLock,
} from './shared/biometrics';
import type {
  AdminSettings,
  AppUser,
  BootstrapPayload,
  ExchangeTransaction,
  PaymentStatus,
  ProviderName,
  SmsParserRule,
  StaffMember,
  StaffRole,
} from './shared/types';

declare global {
  interface Window {
    onGarooseAndroidSms?: (
      senderHeader: string,
      rawSms: string,
      receivedAt?: string
    ) => Promise<void>;
  }
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activationKeyInput, setActivationKeyInput] = useState('');
  const [activating, setActivating] = useState(false);
  const [activationError, setActivationError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('queue');
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeStaffId, setActiveStaffId] = useState<string>('staff_admin_1');
  const [ingestOpen, setIngestOpen] = useState(false);
  const [dialerTx, setDialerTx] = useState<ExchangeTransaction | null>(null);
  const [locked, setLocked] = useState<boolean>(() => isBiometricLockEnabled());
  const [unlockError, setUnlockError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setAppUser(null);
        setData(null);
        setError(null);
        setActivationError(null);
        setActivationKeyInput('');
        setDialerTx(null);
        setIngestOpen(false);
      }
    });
    return () => unsubscribe();
  }, []);

  const loadBootstrap = useCallback(async (silent = false) => {
    if (!user) return;
    if (!silent) setLoading(true);
    try {
      const res = await authFetch('/api/bootstrap');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (body.code === 'ACTIVATION_REQUIRED') {
          setAppUser((prev) => (prev ? { ...prev, isActive: false } : prev));
          setData(null);
          return;
        }
        if (!silent) {
          throw new Error(body.error || 'Failed to load exchange data.');
        }
        return;
      }
      const payload = body as BootstrapPayload;
      setAppUser(payload.currentUser);
      setData(payload);
      if (!silent) setError(null);
    } catch (err) {
      if (!silent) {
        setError((err as Error).message);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [user]);

  const loadProfile = useCallback(async () => {
    if (!user) return;
    setProfileLoading(true);
    try {
      const res = await authFetch('/api/me');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || 'Unable to verify account status.');
      }
      const fetchedUser = body.user as AppUser;
      setAppUser(fetchedUser);
      setError(null);
      if (fetchedUser.isActive) {
        await loadBootstrap();
      } else {
        setData(null);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setProfileLoading(false);
    }
  }, [user, loadBootstrap]);

  useEffect(() => {
    if (user) {
      loadProfile();
    }
  }, [user, loadProfile]);

  const isAdmin = appUser?.role === 'admin' && appUser.isActive;

  useEffect(() => {
    if (!isAdmin && activeTab === 'admin') {
      setActiveTab('queue');
    }
  }, [isAdmin, activeTab]);

  const activeStaff: StaffMember | undefined =
    data?.staff.find((s) => s.id === activeStaffId) ?? data?.staff[0];

  // Auto-refresh Live Queue silently so SMS pushed via Android webhook appear automatically
  useEffect(() => {
    if (!user || !appUser?.isActive || locked) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadBootstrap(true);
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [user, appUser?.isActive, locked, loadBootstrap]);

  // Foreground Android APK WebView bridge (window.onGarooseAndroidSms & 'garoose:sms' event)
  useEffect(() => {
    if (!user || !appUser?.isActive) {
      delete window.onGarooseAndroidSms;
      return;
    }

    const handleNativeSms = async (
      senderHeader: string,
      rawSms: string,
      receivedAt?: string
    ) => {
      if (typeof rawSms !== 'string' || !rawSms.trim()) return;
      try {
        const res = await authFetch('/api/sms/ingest', {
          method: 'POST',
          body: JSON.stringify({
            senderHeader: String(senderHeader || '').slice(0, 100),
            rawSms: rawSms.slice(0, 1000),
            receivedAt: receivedAt ? String(receivedAt).slice(0, 64) : undefined,
            actorId: activeStaff?.id,
            operatorName: activeStaff?.name || appUser.displayName,
          }),
        });
        if (res.ok) {
          await loadBootstrap(true);
        }
      } catch {
        // Ignore transient network errors; background webhook handles retries
      }
    };

    window.onGarooseAndroidSms = handleNativeSms;

    const onCustomSmsEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<{
        senderHeader?: string;
        rawSms?: string;
        receivedAt?: string;
      }>).detail;
      if (detail?.rawSms) {
        void handleNativeSms(
          detail.senderHeader || '',
          detail.rawSms,
          detail.receivedAt
        );
      }
    };

    window.addEventListener('garoose:sms', onCustomSmsEvent);
    return () => {
      delete window.onGarooseAndroidSms;
      window.removeEventListener('garoose:sms', onCustomSmsEvent);
    };
  }, [user, appUser?.isActive, appUser?.displayName, activeStaff?.id, activeStaff?.name, loadBootstrap]);

  async function handleSignIn() {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to sign in right now.'
      );
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    await logOut();
    setActiveTab('queue');
  }

  async function handleActivateKey(e: React.FormEvent) {
    e.preventDefault();
    setActivationError(null);
    setActivating(true);
    try {
      const res = await authFetch('/api/auth/activate-key', {
        method: 'POST',
        body: JSON.stringify({ key: activationKeyInput }),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || 'Activation failed.');
      }
      setAppUser(body.user as AppUser);
      setActivationKeyInput('');
      await loadBootstrap();
    } catch (err) {
      setActivationError((err as Error).message);
    } finally {
      setActivating(false);
    }
  }

  async function handleIngestSms(payload: {
    rawSms: string;
    senderHeader: string;
  }) {
    const res = await authFetch('/api/sms/ingest', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        actorId: activeStaff?.id,
        operatorName: activeStaff?.name,
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(body.error || 'Failed to process SMS.');
    }
    await loadBootstrap();
  }

  async function handleCalculateTx(id: string) {
    const res = await authFetch(`/api/transactions/${id}/calculate`, {
      method: 'POST',
      body: JSON.stringify({ actorId: activeStaff?.id }),
    });
    if (!res.ok) {
      const body = await res.json();
      setError(body.error || 'Calculation failed.');
      return;
    }
    await loadBootstrap();
  }

  async function handlePrepareDialer(
    id: string,
    targetProvider: ProviderName
  ) {
    const res = await authFetch(`/api/transactions/${id}/prepare-dialer`, {
      method: 'POST',
      body: JSON.stringify({
        actorId: activeStaff?.id,
        userConfirmed: true,
        targetProvider,
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(body.error || 'Failed to prepare dialer.');
    }
    setDialerTx(body.transaction);
    await loadBootstrap();
  }

  async function handleConfirmPayment(
    id: string,
    outcome: PaymentStatus,
    notes: string
  ) {
    const res = await authFetch(`/api/transactions/${id}/confirm-payment`, {
      method: 'POST',
      body: JSON.stringify({ actorId: activeStaff?.id, outcome, notes }),
    });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(body.error || 'Failed to confirm payment.');
    }
    await loadBootstrap();
  }

  async function handleUpdateSettings(patch: Partial<AdminSettings>) {
    const res = await authFetch('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ ...patch, actorId: activeStaff?.id }),
    });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(body.error || 'Failed to update Admin settings.');
    }
    await loadBootstrap();
  }

  async function handleSaveParser(rule: SmsParserRule) {
    const res = await authFetch(`/api/parsers/${rule.id}`, {
      method: 'PUT',
      body: JSON.stringify({ ...rule, actorId: activeStaff?.id }),
    });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(body.error || 'Failed to save parser rule.');
    }
    await loadBootstrap();
  }

  async function handleAddStaff(name: string, role: StaffRole) {
    const res = await authFetch('/api/staff', {
      method: 'POST',
      body: JSON.stringify({ actorId: activeStaff?.id, name, role }),
    });
    if (res.ok) await loadBootstrap();
  }

  async function handleUpdateStaff(id: string, patch: Partial<StaffMember>) {
    const res = await authFetch(`/api/staff/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ ...patch, actorId: activeStaff?.id }),
    });
    if (res.ok) await loadBootstrap();
  }

  if (!authReady || (user && profileLoading && !appUser)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Loading Garoose Exchange...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 space-y-6">
          <div className="space-y-2 text-center">
            <div className="w-12 h-12 mx-auto rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-emerald-700" />
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Garoose Exchange
            </h1>
            <p className="text-sm text-slate-600">
              eDahab Dollar & ZAAD Dollar SMS-to-USSD operations console. Sign in to manage exchange rates, transactions, and dialer payouts.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs border-y border-slate-100 py-4">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="text-slate-500">eDahab (Somtel)</div>
              <div className="font-mono font-semibold text-slate-900 mt-0.5">
                *770*NUMBER*SOS#
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="text-slate-500">ZAAD (Telesom)</div>
              <div className="font-mono font-semibold text-slate-900 mt-0.5">
                *220*NUMBER*SOS#
              </div>
            </div>
          </div>

          {authError && (
            <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={handleSignIn}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors"
          >
            <LogIn className="w-4 h-4" />
            <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
        </div>
      </div>
    );
  }

  // Activation Key Gate for newly registered User accounts
  if (appUser && !appUser.isActive) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 space-y-6">
          <div className="space-y-2 text-center">
            <div className="w-12 h-12 mx-auto rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center">
              <KeyRound className="w-6 h-6 text-emerald-700" />
            </div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Account Activation Required
            </h1>
            <p className="text-xs text-slate-600">
              Signed in as <span className="font-medium text-slate-900">{appUser.email}</span>. Enter a one-time Active Key from your Admin to unlock Garoose Exchange.
            </p>
          </div>

          <form onSubmit={handleActivateKey} className="space-y-4">
            <div>
              <label
                htmlFor="activation-key-input"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Activation Key
              </label>
              <input
                id="activation-key-input"
                type="text"
                autoComplete="off"
                placeholder="GRX-XXXX-XXXX-XXXX"
                value={activationKeyInput}
                onChange={(e) => {
                  setActivationKeyInput(e.target.value.toUpperCase());
                  setActivationError(null);
                }}
                className="w-full px-3 py-2.5 text-sm font-mono tracking-wider uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            {activationError && (
              <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {activationError}
              </div>
            )}

            <button
              type="submit"
              disabled={activating || !activationKeyInput.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors"
            >
              <KeyRound className="w-4 h-4" />
              <span>{activating ? 'Activating...' : 'Activate Account'}</span>
            </button>
          </form>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={loadProfile}
              className="text-emerald-700 hover:text-emerald-800 font-medium"
            >
              Check activation status
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (locked) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center">
            <Fingerprint className="w-7 h-7 text-emerald-700" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900">
              Garoose Exchange Locked
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Verify with your device Fingerprint or Face ID to access SMS and dialer actions.
            </p>
          </div>
          {unlockError && (
            <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {unlockError}
            </div>
          )}
          <button
            type="button"
            onClick={async () => {
              setUnlockError(null);
              try {
                const ok = await verifyBiometricLock();
                if (ok) setLocked(false);
                else setUnlockError('Verification was cancelled.');
              } catch (err) {
                setUnlockError((err as Error).message);
              }
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
          >
            <Lock className="w-4 h-4" />
            <span>Unlock with Fingerprint / Face ID</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div id="top" className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <TopBar
        activeTab={activeTab}
        isAdmin={isAdmin}
        onSelectTab={setActiveTab}
        onOpenIngest={() => setIngestOpen(true)}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {data && activeStaff && appUser && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">
                {activeTab === 'queue' && 'SMS-to-USSD Operations Queue'}
                {activeTab === 'transactions' && 'Exchange Transaction Ledger'}
                {activeTab === 'admin' && 'Admin Controls, Users & Active Keys'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                eDahab Dollar (*770*) & ZAAD Dollar (*220*) · Exact decimal calculation · Manual USSD dialer confirmation
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="text-xs text-slate-600 whitespace-nowrap">
                <span className="font-semibold text-slate-900 capitalize">
                  {appUser.role}
                </span>
                {' · '}
                <span>{appUser.email}</span>
              </div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="active-operator-select"
                  className="text-xs text-slate-500 whitespace-nowrap"
                >
                  Operator
                </label>
                <select
                  id="active-operator-select"
                  value={activeStaff.id}
                  onChange={(e) => setActiveStaffId(e.target.value)}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  {data.staff.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name} ({member.role})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                title={user.email || 'Sign out'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg px-4 py-3">
            {error}
          </div>
        )}

        {loading || !data || !activeStaff || !appUser ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Loading Garoose Exchange ledger...
          </div>
        ) : (
          <>
            {activeTab === 'queue' && (
              <LiveQueueView
                settings={data.settings}
                transactions={data.transactions}
                activeStaff={activeStaff}
                onOpenIngest={() => setIngestOpen(true)}
                onCalculateTx={handleCalculateTx}
                onSelectForDialer={(tx) => setDialerTx(tx)}
                onQuickConfirm={(id, outcome) =>
                  handleConfirmPayment(id, outcome, '')
                }
                onOpenAllTransactions={() => setActiveTab('transactions')}
              />
            )}

            {activeTab === 'transactions' && (
              <TransactionsView
                transactions={data.transactions}
                canOpenDialer={activeStaff.canOpenDialer}
                onSelectForDialer={(tx) => setDialerTx(tx)}
              />
            )}

            {activeTab === 'admin' && isAdmin && (
              <AdminSettingsView
                currentUser={appUser}
                settings={data.settings}
                parsers={data.parsers}
                staff={data.staff}
                auditLogs={data.auditLogs}
                activeStaff={activeStaff}
                onUpdateSettings={handleUpdateSettings}
                onSaveParser={handleSaveParser}
                onAddStaff={handleAddStaff}
                onUpdateStaff={handleUpdateStaff}
                onUserUpdated={loadProfile}
              />
            )}
          </>
        )}
      </main>

      {data && (
        <SmsIngestModal
          isOpen={ingestOpen}
          onClose={() => setIngestOpen(false)}
          settings={data.settings}
          parsers={data.parsers}
          onSubmitSms={handleIngestSms}
        />
      )}

      {data && activeStaff && (
        <DialerConfirmModal
          transaction={dialerTx}
          edahabUssdPrefix={data.settings.edahabUssdPrefix}
          zaadUssdPrefix={data.settings.zaadUssdPrefix}
          canOpenDialer={activeStaff.canOpenDialer}
          canConfirmPayment={activeStaff.canConfirmPayment}
          onClose={() => setDialerTx(null)}
          onPrepareDialer={handlePrepareDialer}
          onConfirmPayment={handleConfirmPayment}
        />
      )}
    </div>
  );
}
