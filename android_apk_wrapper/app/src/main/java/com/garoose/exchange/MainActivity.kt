package com.garoose.exchange

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private var receiverRegistered = false

    private val localSmsReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != SmsReceiver.ACTION_SMS_FORWARDED) return
            val sender = intent.getStringExtra(SmsReceiver.EXTRA_SENDER).orEmpty()
            val body = intent.getStringExtra(SmsReceiver.EXTRA_BODY).orEmpty()
            if (body.isBlank()) return

            val js = "window.onGarooseAndroidSms && window.onGarooseAndroidSms(${JSONObject.quote(sender)}, ${JSONObject.quote(body)});"
            webView.post {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.WHITE)
        }

        // Compact native control bar for SMS Setup & Reload
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#0F172A"))
            val padH = dp(12)
            val padV = dp(6)
            setPadding(padH, padV, padH, padV)
        }

        val titleView = TextView(this).apply {
            text = "Garoose Exchange APK"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val setupBtn = Button(this).apply {
            text = "SMS Setup"
            isAllCaps = false
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setOnClickListener { showSetupDialog() }
        }

        val reloadBtn = Button(this).apply {
            text = "Reload"
            isAllCaps = false
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setOnClickListener { webView.reload() }
        }

        topBar.addView(titleView)
        topBar.addView(setupBtn)
        topBar.addView(reloadBtn)

        webView = WebView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.setSupportMultipleWindows(false)
            // Adjust UA so Google Sign-In works smoothly in standard mobile web mode.
            settings.userAgentString = settings.userAgentString.replace("; wv", "")
        }

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val uri = request.url ?: return false
                val scheme = uri.scheme?.lowercase().orEmpty()
                if (scheme == "tel") {
                    // Open handset dialer with prefilled *770*...# or *220*...#; never auto-call.
                    val dialIntent = Intent(Intent.ACTION_DIAL, uri)
                    try {
                        startActivity(dialIntent)
                    } catch (_: Exception) {
                        Toast.makeText(
                            this@MainActivity,
                            "Phone dialer not available on this device.",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                    return true
                }
                if (scheme == "https") {
                    return false
                }
                return true
            }
        }

        root.addView(topBar)
        root.addView(webView)
        setContentView(root)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        requestSmsPermissionIfNeeded()
        loadConfiguredApp()
    }

    override fun onResume() {
        super.onResume()
        if (!receiverRegistered) {
            val filter = IntentFilter(SmsReceiver.ACTION_SMS_FORWARDED)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(localSmsReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                @Suppress("DEPRECATION")
                registerReceiver(localSmsReceiver, filter)
            }
            receiverRegistered = true
        }
    }

    override fun onPause() {
        super.onPause()
        if (receiverRegistered) {
            try {
                unregisterReceiver(localSmsReceiver)
            } catch (_: Exception) {
            }
            receiverRegistered = false
        }
    }

    private fun loadConfiguredApp() {
        val url = ConfigStore.getAppUrl(this)
        if (url.startsWith("https://")) {
            webView.loadUrl(url)
        } else {
            webView.loadUrl(ConfigStore.DEFAULT_APP_URL)
        }
    }

    private fun requestSmsPermissionIfNeeded() {
        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECEIVE_SMS
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            ActivityCompat.requestPermissions(
                this,
                arrayOf(Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS),
                REQ_SMS_PERMISSION
            )
        }
    }

    private fun showSetupDialog() {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val pad = dp(20)
            setPadding(pad, dp(12), pad, dp(4))
        }

        val urlLabel = TextView(this).apply {
            text = "App HTTPS URL"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        }
        val urlInput = EditText(this).apply {
            setText(ConfigStore.getAppUrl(this@MainActivity))
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            hint = "https://..."
        }

        val keyLabel = TextView(this).apply {
            text = "SMS Webhook Key (from Admin & Keys)"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(0, dp(12), 0, 0)
        }
        val keyInput = EditText(this).apply {
            setText(ConfigStore.getWebhookKey(this@MainActivity))
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            hint = "grx_wh_..."
        }

        val hasSmsPerm = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECEIVE_SMS
        ) == PackageManager.PERMISSION_GRANTED
        val statusText = TextView(this).apply {
            text = if (hasSmsPerm) {
                "SMS Permission: Granted (eDahab & ZAAD auto-read ready)"
            } else {
                "SMS Permission: Not granted yet"
            }
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(0, dp(12), 0, 0)
            setTextColor(Color.parseColor(if (hasSmsPerm) "#047857" else "#B45309"))
        }

        container.addView(urlLabel)
        container.addView(urlInput)
        container.addView(keyLabel)
        container.addView(keyInput)
        container.addView(statusText)

        AlertDialog.Builder(this)
            .setTitle("Automatic SMS Setup")
            .setView(container)
            .setPositiveButton("Save & Reload") { _, _ ->
                val nextUrl = urlInput.text.toString().trim()
                if (!nextUrl.startsWith("https://")) {
                    Toast.makeText(
                        this,
                        "App URL must start with https://",
                        Toast.LENGTH_LONG
                    ).show()
                    return@setPositiveButton
                }
                ConfigStore.saveConfig(this, nextUrl, keyInput.text.toString())
                requestSmsPermissionIfNeeded()
                loadConfiguredApp()
                Toast.makeText(this, "Saved SMS receiver settings.", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    companion object {
        private const val REQ_SMS_PERMISSION = 1001
    }
}
