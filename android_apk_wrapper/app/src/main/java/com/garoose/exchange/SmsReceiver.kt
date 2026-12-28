package com.garoose.exchange

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
        if (messages.isNullOrEmpty()) return

        val senderHeader = messages.firstOrNull()?.originatingAddress.orEmpty()
        val rawSms = messages.joinToString(separator = "") { it.messageBody.orEmpty() }
        if (rawSms.isBlank()) return

        // Only process approved eDahab / ZAAD notifications; ignore personal SMS and OTPs.
        val isSupported = SUPPORTED_PATTERN.containsMatchIn("$senderHeader $rawSms")
        if (!isSupported) return

        // Notify foreground WebView immediately if the app is open.
        val localIntent = Intent(ACTION_SMS_FORWARDED).apply {
            setPackage(context.packageName)
            putExtra(EXTRA_SENDER, senderHeader)
            putExtra(EXTRA_BODY, rawSms)
        }
        context.sendBroadcast(localIntent)

        // Forward in background via secure HTTPS webhook so SMS is captured even when closed.
        val appUrl = ConfigStore.getAppUrl(context)
        val webhookKey = ConfigStore.getWebhookKey(context)
        if (!appUrl.startsWith("https://") || webhookKey.isBlank()) return

        val pendingResult = goAsync()
        executor.execute {
            var conn: HttpURLConnection? = null
            try {
                val endpoint = URL("$appUrl/api/sms/webhook")
                conn = (endpoint.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 10_000
                    readTimeout = 15_000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                    setRequestProperty("X-Webhook-Key", webhookKey)
                }

                val payload = JSONObject()
                    .put("senderHeader", senderHeader)
                    .put("rawSms", rawSms)
                    .toString()

                conn.outputStream.use { stream ->
                    stream.write(payload.toByteArray(Charsets.UTF_8))
                }
                conn.responseCode
            } catch (_: Exception) {
                // Silent failure; operator can still inspect or paste SMS in app if offline.
            } finally {
                conn?.disconnect()
                pendingResult.finish()
            }
        }
    }

    companion object {
        const val ACTION_SMS_FORWARDED = "com.garoose.exchange.SMS_FORWARDED"
        const val EXTRA_SENDER = "sender_header"
        const val EXTRA_BODY = "raw_sms"

        private val SUPPORTED_PATTERN =
            Regex("(edahab|somtel|zaad|telesom)", RegexOption.IGNORE_CASE)
        private val executor = Executors.newSingleThreadExecutor()
    }
}
