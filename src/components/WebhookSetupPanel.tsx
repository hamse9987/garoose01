import {
  Ban,
  Check,
  Code2,
  Copy,
  Download,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { authFetch } from '../lib/firebase';
import type { SmsWebhookKeyRecord } from '../shared/types';

export function WebhookSetupPanel() {
  const [keys, setKeys] = useState<SmsWebhookKeyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [newPlainKey, setNewPlainKey] = useState<{
    key: string;
    label: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showKotlin, setShowKotlin] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/sms/webhook`
      : 'https://YOUR_APP_URL/api/sms/webhook';

  const kotlinSnippet = `// SmsReceiver.kt — Android APK BroadcastReceiver
// Manifest permissions: RECEIVE_SMS, INTERNET
class SmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
    val sender = messages.firstOrNull()?.originatingAddress ?: ""
    val body = messages.joinToString("") { it.messageBody ?: "" }

    // Filter only approved eDahab / ZAAD notifications
    val isSupported = Regex("edahab|somtel|zaad|telesom", RegexOption.IGNORE_CASE)
      .containsMatchIn("$sender $body")
    if (!isSupported) return

    Thread {
      val url = URL("${webhookUrl}")
      val conn = (url.openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        setRequestProperty("Content-Type", "application/json")
        setRequestProperty("X-Webhook-Key", "PASTE_YOUR_WEBHOOK_KEY_HERE")
        doOutput = true
      }
      val payload = JSONObject()
        .put("senderHeader", sender)
        .put("rawSms", body)
        .toString()
      conn.outputStream.use { it.write(payload.toByteArray()) }
      conn.responseCode
      conn.disconnect()
    }.start()
  }
}

// Optional WebView foreground instant bridge (MainActivity.kt):
// webView.evaluateJavascript(
//   "window.onGarooseAndroidSms(\${JSONObject.quote(sender)}, \${JSONObject.quote(body)})",
//   null
// )`;

  const loadKeys = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/webhook-keys');
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || 'Failed to load SMS webhook keys.');
      }
      setKeys(body.keys as SmsWebhookKeyRecord[]);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  async function copyText(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setError('Could not copy automatically. Select and copy the text manually.');
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await authFetch('/api/admin/webhook-keys', {
        method: 'POST',
        body: JSON.stringify({
          label: label.trim() || 'Android SMS Receiver',
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || 'Failed to create webhook key.');
      }
      setNewPlainKey({
        key: body.plainKey as string,
        label: body.key.label as string,
      });
      setLabel('');
      await loadKeys();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(id: string) {
    setError(null);
    try {
      const res = await authFetch(`/api/admin/webhook-keys/${id}/revoke`, {
        method: 'PATCH',
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || 'Failed to revoke webhook key.');
      }
      await loadKeys();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDownloadZip() {
    setError(null);
    setDownloadingZip(true);
    try {
      const res = await authFetch('/api/admin/export-android-apk');
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Failed to export Android project ZIP.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'garoose-exchange-android-apk-project.zip';
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDownloadingZip(false);
    }
  }

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <Smartphone className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Automatic Android APK SMS Receiver (Webhook)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connect your Android APK BroadcastReceiver, SMS Forwarder, or Tasker to automatically push incoming eDahab and ZAAD SMS messages straight into the Live Queue.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={downloadingZip}
            onClick={handleDownloadZip}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloadingZip ? 'Preparing...' : 'Download APK Project (ZIP)'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowKotlin((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{showKotlin ? 'Hide APK Code' : 'Android Kotlin Code'}</span>
          </button>
          <button
            type="button"
            onClick={loadKeys}
            aria-label="Refresh webhook keys"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Endpoint URL */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-slate-500">
            POST Webhook Endpoint · Header: <span className="font-mono text-slate-700">X-Webhook-Key</span>
          </div>
          <div className="font-mono text-xs text-slate-900 break-all mt-0.5">
            {webhookUrl}
          </div>
        </div>
        <button
          type="button"
          onClick={() => copyText(webhookUrl, 'url')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          {copiedId === 'url' ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-700" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy URL</span>
            </>
          )}
        </button>
      </div>

      {showKotlin && (
        <div className="bg-slate-900 text-slate-100 rounded-lg p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">
              Android Kotlin SmsReceiver + WebView Bridge
            </span>
            <button
              type="button"
              onClick={() => copyText(kotlinSnippet, 'kotlin')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-900 bg-white hover:bg-slate-100 rounded-md transition-colors"
            >
              {copiedId === 'kotlin' ? (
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
          <pre className="font-mono text-[11px] leading-relaxed overflow-x-auto text-emerald-200 whitespace-pre">
            {kotlinSnippet}
          </pre>
        </div>
      )}

      {/* Create Key Form */}
      <form
        onSubmit={handleCreate}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
      >
        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Device label (e.g. Hargeisa Counter Phone)"
          maxLength={80}
          className="flex-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
        />
        <button
          type="submit"
          disabled={creating}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{creating ? 'Generating...' : 'Create Webhook Key'}</span>
        </button>
      </form>

      {newPlainKey && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              <span>New Webhook Key · {newPlainKey.label}</span>
            </div>
            <button
              type="button"
              onClick={() => copyText(newPlainKey.key, 'newkey')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-md transition-colors"
            >
              {copiedId === 'newkey' ? (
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
          <div className="font-mono text-xs font-bold break-all text-slate-900 bg-white border border-emerald-200 rounded-md px-3 py-2 select-all">
            {newPlainKey.key}
          </div>
          <p className="text-[11px] text-emerald-800">
            Save this key inside your Android APK or SMS Forwarder header (`X-Webhook-Key`). For security it is shown only once.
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
              <th className="py-2 pr-3">Device / Key Hint</th>
              <th className="py-2 px-2">Status</th>
              <th className="py-2 px-2">Last Received SMS</th>
              <th className="py-2 pl-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={4} className="py-5 text-center text-slate-500">
                  Loading webhook keys...
                </td>
              </tr>
            ) : keys.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-5 text-center text-slate-500">
                  No Android webhook keys created yet. Generate one above to enable automatic SMS ingestion.
                </td>
              </tr>
            ) : (
              keys.map((k) => (
                <tr key={k.id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-medium text-slate-900">{k.label}</div>
                    <div className="font-mono text-slate-500">{k.keyHint}</div>
                  </td>
                  <td className="py-2.5 px-2">
                    <span
                      className={
                        k.status === 'active'
                          ? 'font-medium text-emerald-700'
                          : 'font-medium text-red-700'
                      }
                    >
                      {k.status === 'active' ? 'Active' : 'Revoked'}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 text-slate-600 font-mono tabular-nums">
                    {k.lastUsedAt
                      ? new Date(k.lastUsedAt).toLocaleString()
                      : 'Never used'}
                  </td>
                  <td className="py-2.5 pl-2 text-right">
                    {k.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() => handleRevoke(k.id)}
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
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
