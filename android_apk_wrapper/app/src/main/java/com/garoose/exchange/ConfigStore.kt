package com.garoose.exchange

import android.content.Context

object ConfigStore {
    private const val PREFS_NAME = "garoose_exchange_prefs"
    private const val KEY_APP_URL = "app_url"
    private const val KEY_WEBHOOK_KEY = "webhook_key"

    const val DEFAULT_APP_URL =
        "https://ais-pre-uymboyb5bf6usacf6ubf2q-73791301960.europe-west2.run.app"

    fun getAppUrl(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_APP_URL, DEFAULT_APP_URL)?.trim().orEmpty()
        return raw.ifEmpty { DEFAULT_APP_URL }.trimEnd('/')
    }

    fun getWebhookKey(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(KEY_WEBHOOK_KEY, "")?.trim().orEmpty()
    }

    fun saveConfig(context: Context, appUrl: String, webhookKey: String) {
        val normalizedUrl = appUrl.trim().trimEnd('/')
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(KEY_APP_URL, normalizedUrl.ifEmpty { DEFAULT_APP_URL })
            .putString(KEY_WEBHOOK_KEY, webhookKey.trim())
            .apply()
    }
}
