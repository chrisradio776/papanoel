package com.kiosco.totem;

import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

/** Consulta al servidor qué link corresponde a un código de pantalla. */
public class Codigos {

    public interface Respuesta {
        /** url y nombre vienen llenos si salió bien; si no, error explica qué pasó. */
        void listo(String url, String nombre, String error);
    }

    public static void buscar(final String servidor, final String codigo, final Respuesta r) {
        final Handler principal = new Handler(Looper.getMainLooper());
        new Thread(new Runnable() {
            @Override public void run() {
                String url = null, nombre = null, error = null;
                HttpURLConnection con = null;
                try {
                    if (servidor == null || servidor.length() == 0) {
                        throw new IllegalStateException("Falta la dirección del servidor (Opciones).");
                    }
                    con = (HttpURLConnection) new URL(servidor + "/api/pantalla/"
                            + codigo.replaceAll("\\D", "")).openConnection();
                    con.setConnectTimeout(10000);
                    con.setReadTimeout(10000);
                    con.setUseCaches(false);
                    int estado = con.getResponseCode();
                    if (estado == 404) {
                        error = "Ese código no existe. Revisalo en el panel.";
                    } else if (estado != 200) {
                        error = "El servidor respondió con un error (" + estado + ").";
                    } else {
                        StringBuilder sb = new StringBuilder();
                        BufferedReader in = new BufferedReader(new InputStreamReader(con.getInputStream(), "UTF-8"));
                        String linea;
                        while ((linea = in.readLine()) != null) sb.append(linea);
                        in.close();
                        JSONObject o = new JSONObject(sb.toString());
                        url = o.optString("url", "");
                        nombre = o.optString("nombre", "");
                        if (url.length() == 0) error = "El código no tiene link.";
                    }
                } catch (IllegalStateException e) {
                    error = e.getMessage();
                } catch (Exception e) {
                    error = "No se pudo conectar con el servidor. Revisá el WiFi.";
                } finally {
                    if (con != null) con.disconnect();
                }
                final String fu = url, fn = nombre, fe = error;
                principal.post(new Runnable() {
                    @Override public void run() { r.listo(fe == null ? fu : null, fn, fe); }
                });
            }
        }).start();
    }
}
