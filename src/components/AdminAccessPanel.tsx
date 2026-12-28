import {
  Ban,
  Check,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { authFetch } from '../lib/firebase';
import type {
  AccountRole,
  ActivationKeyRecord,
  AdminAccessPayload,
  AppUser,
} from '../shared/types';

interface AdminAccessPanelProps {
  currentUser: AppUser;
  onUserUpdated?: () => void;
}

export function AdminAccessPanel({
  currentUser,
  onUserUpdated,
}: AdminAccessPanelProps) {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [keys, setKeys] = useState<ActivationKeyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [label, setLabel] = useState('');
  const [role, setRole] = useState<AccountRole>('user');
  const [expiresInDays, setExpiresInDays] = useState<string>('30');
  const [creating, setCreating] = useState(false);

  const [newPlainKey, setNewPlainKey] = useState<{
    key: string;
    role: AccountRole;
    label: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadAccess = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/access');
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || 'Failed to load users and activation keys.');
      }
      const payload = body as AdminAccessPayload;
      setUsers(payload.users);
      setKeys(payload.activationKeys);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAccess();
  }, [loadAccess]);

  async function handleGenerateKey(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCreating(true);
    setCopied(false);
    try {
      const parsedDays =
        expiresInDays === 'never' ? null : Number(expiresInDays);
      const res = await authFetch('/api/admin/activation-keys', {
        method: 'POST',
        body: JSON.stringify({
          label: label.trim(),
          role,
          expiresInDays: parsedDays,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || 'Failed to generate activation key.');
      }
      setNewPlainKey({
        key: body.plainKey as string,
        role: body.key.role as AccountRole,
        label: body.key.label as string,
      });
      setLabel('');
      await loadAccess();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function handleCopyKey() {
    if (!newPlainKey) return;
    try {
      await navigator.clipboard.writeText(newPlainKey.key);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy automatically. Select and copy the key manually.');
    }
  }

  async function handleRevokeKey(id: string) {
    setError(null);
    try {
      const res = await authFetch(`/api/admin/activation-keys/${id}/revoke`, {
        method: 'PATCH',
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || 'Failed to revoke key.');
      }
      await loadAccess();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleUpdateUser(
    uid: string,
    patch: { role?: AccountRole; isActive?: boolean }
  ) {
    setError(null);
    try {
      const res = await authFetch(`/api/admin/users/${uid}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || 'Failed to update account.');
      }
      await loadAccess();
      onUserUpdated?.();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Activation Keys Generator & Registry */}
      <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <KeyRound className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Activation Keys (Active Keys)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Generate one-time keys to activate new User or Admin accounts. Keys are stored hashed and shown only once.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadAccess}
            aria-label="Refresh users and keys"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={handleGenerateKey}
          className="grid grid-cols-1 sm:grid-cols-12 gap-3"
        >
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (e.g. Branch Cashier)"
            maxLength={80}
            className="sm:col-span-5 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as AccountRole)}
            className="sm:col-span-2 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
          <select
            value={expiresInDays}
            onChange={(e) => setExpiresInDays(e.target.value)}
            className="sm:col-span-2 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            <option value="7">7 days</option>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
            <option value="never">No expiry</option>
          </select>
          <button
            type="submit"
            disabled={creating}
            className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{creating ? 'Creating...' : 'Create Key'}</span>
          </button>
        </form>

        {newPlainKey && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                <span>
                  New {newPlainKey.role.toUpperCase()} Active Key
                  {newPlainKey.label ? ` · ${newPlainKey.label}` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopyKey}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-md transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Key</span>
                  </>
                )}
              </button>
            </div>
            <div className="font-mono text-sm font-bold tracking-wider text-slate-900 bg-white border border-emerald-200 rounded-md px-3 py-2 select-all">
              {newPlainKey.key}
            </div>
            <p className="text-[11px] text-emerald-800">
              Copy and share this key now — for security it will not be shown again once you leave or refresh.
            </p>
          </div>
        )}

        {error && (
          <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3">Key</th>
                <th className="py-2 px-2">Role</th>
                <th className="py-2 px-2">Status</th>
                <th className="py-2 px-2">Used / Expiry</th>
                <th className="py-2 pl-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    Loading activation keys...
                  </td>
                </tr>
              ) : keys.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    No activation keys created yet. Generate one above to invite a User or Admin.
                  </td>
                </tr>
              ) : (
                keys.map((k) => {
                  const expired =
                    k.status === 'active' &&
                    k.expiresAt &&
                    new Date(k.expiresAt).getTime() <= Date.now();
                  return (
                    <tr key={k.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-mono font-medium text-slate-900">
                          {k.keyHint}
                        </div>
                        {k.label && (
                          <div className="text-slate-500 truncate max-w-[160px]">
                            {k.label}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2 font-medium text-slate-700 capitalize">
                        {k.role}
                      </td>
                      <td className="py-2.5 px-2">
                        <span
                          className={
                            k.status === 'active' && !expired
                              ? 'font-medium text-emerald-700'
                              : k.status === 'used'
                                ? 'font-medium text-slate-700'
                                : 'font-medium text-red-700'
                          }
                        >
                          {expired
                            ? 'Expired'
                            : k.status === 'active'
                              ? 'Active'
                              : k.status === 'used'
                                ? 'Used'
                                : 'Revoked'}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-slate-600">
                        {k.usedByEmail
                          ? k.usedByEmail
                          : k.expiresAt
                            ? `Exp ${new Date(k.expiresAt).toLocaleDateString()}`
                            : 'Never expires'}
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        {k.status === 'active' && !expired ? (
                          <button
                            type="button"
                            onClick={() => handleRevokeKey(k.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md transition-colors"
                          >
                            <Ban className="w-3 h-3" />
                            <span>Revoke</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Registered Google Accounts (Admin & User) */}
      <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-start gap-2.5">
          <Users className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Admin & User Accounts
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Promote users to Admin or activate/suspend accounts directly.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3">Account</th>
                <th className="py-2 px-2">Role</th>
                <th className="py-2 pl-2 text-right">Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-slate-500">
                    Loading accounts...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-slate-500">
                    No registered accounts yet.
                  </td>
                </tr>
              ) : (
                users.map((acct) => {
                  const isSelf = acct.uid === currentUser.uid;
                  return (
                    <tr key={acct.uid}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900">
                          {acct.displayName}
                          {isSelf && (
                            <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                              (You)
                            </span>
                          )}
                        </div>
                        <div className="text-slate-500 truncate max-w-[180px]">
                          {acct.email}
                        </div>
                      </td>
                      <td className="py-2.5 px-2">
                        <select
                          value={acct.role}
                          disabled={isSelf}
                          onChange={(e) =>
                            handleUpdateUser(acct.uid, {
                              role: e.target.value as AccountRole,
                            })
                          }
                          className="px-2 py-1 text-xs bg-white border border-slate-300 rounded-md disabled:bg-slate-50 disabled:text-slate-500"
                        >
                          <option value="user">User</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        <input
                          type="checkbox"
                          checked={acct.isActive}
                          disabled={isSelf}
                          aria-label={`Toggle active status for ${acct.email}`}
                          onChange={(e) =>
                            handleUpdateUser(acct.uid, {
                              isActive: e.target.checked,
                            })
                          }
                          className="h-4 w-4 rounded border-slate-300 text-emerald-700 disabled:opacity-50"
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
