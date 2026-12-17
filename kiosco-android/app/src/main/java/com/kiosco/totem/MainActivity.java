package com.kiosco.totem;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.RenderProcessGoneDetail;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/** Pantalla del tótem: muestra el link a pantalla completa. */
public class MainActivity extends Activity {

    private static final int TOQUES_PARA_ABRIR = 5;
    private static final long VENTANA_TOQUES_MS = 4000;
    private static final long REINTENTO_MS = 10000;
    private static final int PEDIDO_PERMISOS = 10;

    private Config config;
    private WebView web;
    private TextView aviso;
    private final Handler h = new Handler(Looper.getMainLooper());

    private String urlCargada = "";
    private boolean huboError = false;

    private int toques = 0;
    private long primerToque = 0;
    private long ultimoToque = System.currentTimeMillis();
    private boolean reinicioPorInactividadHecho = false;
    private long ultimaRecarga = System.currentTimeMillis();

    private int teclas = 0;
    private long primeraTecla = 0;
    private int vueltasTic = 0;
    private boolean consultandoCodigo = false;

    private PermissionRequest pedidoWebPendiente;
    private AlertDialog dialogoPin;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        config = new Config(this);

        FrameLayout raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.BLACK);

        web = new WebView(this);
        configurarWeb(web);
        raiz.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        aviso = new TextView(this);
        aviso.setBackgroundColor(Color.parseColor("#E6000000"));
        aviso.setTextColor(Color.WHITE);
        aviso.setTextSize(24);
        aviso.setGravity(Gravity.CENTER);
        aviso.setPadding(60, 60, 60, 60);
        aviso.setVisibility(View.GONE);
        raiz.addView(aviso, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(raiz);
        pedirPermisosAndroid();

        // Primera vez: no hay link, abrimos la configuración directo (sin PIN).
        if (config.urlActual().length() == 0) {
            startActivity(new Intent(this, AjustesActivity.class));
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configurarWeb(WebView w) {
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // videos con sonido sin tocar
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setGeolocationEnabled(true);
        if (Build.VERSION.SDK_INT >= 21) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
            CookieManager.getInstance().setAcceptThirdPartyCookies(w, true);
        }
        CookieManager.getInstance().setAcceptCookie(true);
        w.setBackgroundColor(Color.BLACK);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);

        w.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                huboError = false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!huboError) ocultarAviso();
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int code, String desc, String failingUrl) {
                if (Build.VERSION.SDK_INT < 23) errorDeCarga();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (Build.VERSION.SDK_INT >= 23 && req.isForMainFrame()) errorDeCarga();
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                // Tablets viejas a veces no tienen los certificados al día:
                // seguimos igual para que el tótem no quede trabado.
                handler.proceed();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Si el navegador interno se cae, reiniciamos la pantalla.
                h.post(new Runnable() { @Override public void run() { recreate(); } });
                return true;
            }
        });

        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override public void run() { atenderPermisoWeb(request); }
                });
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin,
                    GeolocationPermissions.Callback callback) {
                callback.invoke(origin, true, false);
            }
        });
    }

    // ---------- Ciclo de vida ----------

    @Override
    protected void onResume() {
        super.onResume();
        aplicarPantalla();
        cargarSiCambio(false);
        if (config.bloquear() && Build.VERSION.SDK_INT >= 21) {
            try { startLockTask(); } catch (Exception ignored) { }
        }
        h.removeCallbacks(tic);
        h.postDelayed(tic, 30000);
        web.onResume();
        revisarCodigo();
    }

    @Override
    protected void onPause() {
        super.onPause();
        h.removeCallbacks(tic);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent != null && intent.getBooleanExtra("salir", false)) {
            if (Build.VERSION.SDK_INT >= 21) {
                try { stopLockTask(); } catch (Exception ignored) { }
            }
            finish();
            return;
        }
        if (intent != null && intent.getBooleanExtra("recargar", false)) {
            cargarSiCambio(true);
        }
    }

    @Override
    protected void onDestroy() {
        h.removeCallbacksAndMessages(null);
        if (web != null) web.destroy();
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) pantallaCompleta();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (config.atrasNavega() && web.canGoBack()) web.goBack();
        // Si no, el botón Atrás no hace nada: el tótem no se cierra.
    }

    // ---------- Pantalla ----------

    private void aplicarPantalla() {
        if (config.pantallaEncendida()) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        pantallaCompleta();
    }

    @SuppressWarnings("deprecation")
    private void pantallaCompleta() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    private void cargarSiCambio(boolean forzar) {
        String url = config.urlActual();
        if (url.length() == 0) {
            mostrarAviso("No hay ningún link configurado.\n\n"
                    + "Para abrir la configuración:\n"
                    + "• En pantalla táctil: tocá " + TOQUES_PARA_ABRIR + " veces seguidas la esquina de arriba a la izquierda.\n"
                    + "• En un TV: apretá " + TOQUES_PARA_ABRIR + " veces seguidas el botón Atrás (o Menú) del control.");
            return;
        }
        if (forzar || !url.equals(urlCargada)) {
            urlCargada = url;
            ultimaRecarga = System.currentTimeMillis();
            web.loadUrl(url);
        }
    }

    private void errorDeCarga() {
        huboError = true;
        mostrarAviso("Sin conexión a internet o la página no responde.\n\nReintentando en unos segundos…");
        h.removeCallbacks(reintentar);
        h.postDelayed(reintentar, REINTENTO_MS);
    }

    private final Runnable reintentar = new Runnable() {
        @Override public void run() {
            if (config.urlActual().length() > 0) cargarSiCambio(true);
        }
    };

    private void mostrarAviso(String texto) {
        aviso.setText(texto);
        aviso.setVisibility(View.VISIBLE);
    }

    private void ocultarAviso() {
        aviso.setVisibility(View.GONE);
    }

    /** Se ejecuta cada 30 segundos: recarga periódica y vuelta al inicio por inactividad. */
    private final Runnable tic = new Runnable() {
        @Override public void run() {
            long ahora = System.currentTimeMillis();
            int recarga = config.recargaMin();
            int inactividad = config.inactividadMin();
            if (recarga > 0 && ahora - ultimaRecarga >= recarga * 60000L
                    && ahora - ultimoToque > 60000L) {
                cargarSiCambio(true);
            }
            if (inactividad > 0 && !reinicioPorInactividadHecho
                    && ahora - ultimoToque >= inactividad * 60000L) {
                reinicioPorInactividadHecho = true;
                cargarSiCambio(true);
            }
            // Cada 1 minuto: si el link de este código cambió en el panel, lo cargamos.
            vueltasTic++;
            if (vueltasTic % 2 == 0) revisarCodigo();
            h.postDelayed(this, 30000);
        }
    };

    private void revisarCodigo() {
        final String codigo = config.codigoActual();
        if (codigo.length() == 0 || consultandoCodigo || config.servidor().length() == 0) return;
        consultandoCodigo = true;
        Codigos.buscar(config.servidor(), codigo, new Codigos.Respuesta() {
            @Override public void listo(String url, String nombre, String error) {
                consultandoCodigo = false;
                // Si falla (sin internet, etc.) seguimos mostrando lo último que había.
                if (error != null || !codigo.equals(config.codigoActual())) return;
                if (!url.equals(config.urlActual())) {
                    config.usarLink(url, nombre, codigo);
                    cargarSiCambio(true);
                }
            }
        });
    }

    // ---------- Acceso oculto a la configuración ----------

    /** En los TV: 5 veces Atrás o Menú en el control abre el PIN. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent ev) {
        int k = ev.getKeyCode();
        if (ev.getAction() == KeyEvent.ACTION_DOWN) {
            ultimoToque = System.currentTimeMillis();
            reinicioPorInactividadHecho = false;
            if ((k == KeyEvent.KEYCODE_BACK || k == KeyEvent.KEYCODE_MENU
                    || k == KeyEvent.KEYCODE_ESCAPE) && ev.getRepeatCount() == 0) {
                long ahora = System.currentTimeMillis();
                if (ahora - primeraTecla > VENTANA_TOQUES_MS) {
                    primeraTecla = ahora;
                    teclas = 0;
                }
                teclas++;
                if (teclas >= TOQUES_PARA_ABRIR) {
                    teclas = 0;
                    primeraTecla = 0;
                    pedirPin();
                    return true;
                }
            }
        }
        if (k == KeyEvent.KEYCODE_MENU) return true; // que el Menú no haga otra cosa
        return super.dispatchKeyEvent(ev);
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        if (ev.getActionMasked() == MotionEvent.ACTION_DOWN) {
            long ahora = System.currentTimeMillis();
            ultimoToque = ahora;
            reinicioPorInactividadHecho = false;

            float lado = 110 * getResources().getDisplayMetrics().density;
            if (ev.getX() < lado && ev.getY() < lado) {
                if (ahora - primerToque > VENTANA_TOQUES_MS) {
                    primerToque = ahora;
                    toques = 0;
                }
                toques++;
                if (toques >= TOQUES_PARA_ABRIR) {
                    toques = 0;
                    primerToque = 0;
                    pedirPin();
                }
            } else {
                toques = 0;
            }
        }
        return super.dispatchTouchEvent(ev);
    }

    private void pedirPin() {
        if (dialogoPin != null && dialogoPin.isShowing()) return;
        final EditText campo = new EditText(this);
        campo.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        campo.setHint("PIN");
        campo.setGravity(Gravity.CENTER);
        campo.setTextSize(28);

        dialogoPin = new AlertDialog.Builder(this)
                .setTitle("Configuración del tótem")
                .setMessage("Ingresá el PIN")
                .setView(campo)
                .setPositiveButton("Entrar", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int w) {
                        if (campo.getText().toString().equals(config.pin())) {
                            startActivity(new Intent(MainActivity.this, AjustesActivity.class));
                        } else {
                            Toast.makeText(MainActivity.this, "PIN incorrecto", Toast.LENGTH_SHORT).show();
                        }
                    }
                })
                .setNegativeButton("Cancelar", null)
                .create();
        dialogoPin.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE);
        dialogoPin.show();
        // Si nadie escribe nada en 30 segundos, se cierra solo.
        h.postDelayed(new Runnable() {
            @Override public void run() {
                if (dialogoPin != null && dialogoPin.isShowing()) dialogoPin.dismiss();
            }
        }, 30000);
    }

    // ---------- Permisos (micrófono / cámara) ----------

    private void pedirPermisosAndroid() {
        if (Build.VERSION.SDK_INT < 23) return;
        List<String> faltan = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
            faltan.add(Manifest.permission.RECORD_AUDIO);
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED)
            faltan.add(Manifest.permission.CAMERA);
        if (!faltan.isEmpty()) requestPermissions(faltan.toArray(new String[0]), PEDIDO_PERMISOS);
    }

    private void atenderPermisoWeb(PermissionRequest request) {
        if (Build.VERSION.SDK_INT < 21) return;
        boolean faltaAlgo = false;
        if (Build.VERSION.SDK_INT >= 23) {
            for (String r : request.getResources()) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)
                        && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
                    faltaAlgo = true;
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)
                        && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED)
                    faltaAlgo = true;
            }
        }
        if (faltaAlgo) {
            pedidoWebPendiente = request;
            pedirPermisosAndroid();
        } else {
            request.grant(request.getResources());
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (pedidoWebPendiente != null && Build.VERSION.SDK_INT >= 21) {
            try { pedidoWebPendiente.grant(pedidoWebPendiente.getResources()); } catch (Exception ignored) { }
            pedidoWebPendiente = null;
        }
    }
}
