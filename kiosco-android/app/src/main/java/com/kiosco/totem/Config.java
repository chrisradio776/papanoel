package com.kiosco.totem;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/** Guarda la configuración y el historial de links en el equipo. */
public class Config {

    public static final String ACCION_CAMBIO = "com.kiosco.totem.CAMBIO";

    private static final String PREFS = "kiosco";
    private final SharedPreferences p;

    public Config(Context c) {
        p = c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ---------- Opciones ----------
    public String urlActual() { return p.getString("url", ""); }
    public String pin() { return p.getString("pin", "1234"); }
    public boolean bloquear() { return p.getBoolean("bloquear", false); }
    public boolean arranque() { return p.getBoolean("arranque", true); }
    public boolean pantallaEncendida() { return p.getBoolean("pantalla", true); }
    public boolean atrasNavega() { return p.getBoolean("atras", false); }
    public int recargaMin() { return p.getInt("recarga", 0); }
    public int inactividadMin() { return p.getInt("inactividad", 0); }
    /** Código de pantalla en uso ("" si el link se eligió a mano). */
    public String codigoActual() { return p.getString("codigo", ""); }
    public String servidor() {
        String s = p.getString("servidor", "");
        return s.length() > 0 ? s : BuildConfig.SERVIDOR;
    }

    public void setUrlActual(String v) { p.edit().putString("url", v).apply(); }
    public void setPin(String v) { p.edit().putString("pin", v).apply(); }
    public void setBloquear(boolean v) { p.edit().putBoolean("bloquear", v).apply(); }
    public void setArranque(boolean v) { p.edit().putBoolean("arranque", v).apply(); }
    public void setPantallaEncendida(boolean v) { p.edit().putBoolean("pantalla", v).apply(); }
    public void setAtrasNavega(boolean v) { p.edit().putBoolean("atras", v).apply(); }
    public void setRecargaMin(int v) { p.edit().putInt("recarga", Math.max(0, v)).apply(); }
    public void setInactividadMin(int v) { p.edit().putInt("inactividad", Math.max(0, v)).apply(); }
    public void setCodigoActual(String v) { p.edit().putString("codigo", v == null ? "" : v).apply(); }
    public void setServidor(String v) {
        String s = normalizarUrl(v);
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        p.edit().putString("servidor", s.equals(BuildConfig.SERVIDOR) ? "" : s).apply();
    }

    // ---------- Historial ----------
    public static class Link {
        public String url;
        public String nombre;
        public long ultimoUso;
        public int usos;
        public String codigo = "";
    }

    public List<Link> historial() {
        List<Link> lista = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(p.getString("historial", "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                Link l = new Link();
                l.url = o.optString("url");
                l.nombre = o.optString("nombre");
                l.ultimoUso = o.optLong("ultimoUso");
                l.usos = o.optInt("usos");
                l.codigo = o.optString("codigo", "");
                if (l.url.length() > 0) lista.add(l);
            }
        } catch (Exception ignored) { }
        Collections.sort(lista, new Comparator<Link>() {
            @Override public int compare(Link a, Link b) {
                return Long.compare(b.ultimoUso, a.ultimoUso);
            }
        });
        return lista;
    }

    private void guardarHistorial(List<Link> lista) {
        JSONArray arr = new JSONArray();
        try {
            for (Link l : lista) {
                JSONObject o = new JSONObject();
                o.put("url", l.url);
                o.put("nombre", l.nombre == null ? "" : l.nombre);
                o.put("ultimoUso", l.ultimoUso);
                o.put("usos", l.usos);
                o.put("codigo", l.codigo == null ? "" : l.codigo);
                arr.put(o);
            }
        } catch (Exception ignored) { }
        p.edit().putString("historial", arr.toString()).apply();
    }

    /** Pone el link en pantalla y lo guarda (o actualiza) en el historial. */
    public void usarLink(String url, String nombre) {
        usarLink(url, nombre, null);
    }

    /**
     * codigo: null = se eligió a mano (si ese link venía de un código, se vuelve a seguir ese código);
     * "" = link escrito a mano, sin código; "1234" = link que viene de un código de pantalla.
     */
    public void usarLink(String url, String nombre, String codigo) {
        List<Link> lista = historial();
        Link existente = null;
        for (Link l : lista) if (l.url.equals(url)) existente = l;
        if (existente == null) {
            existente = new Link();
            existente.url = url;
            existente.nombre = "";
            lista.add(existente);
        }
        if (nombre != null && nombre.trim().length() > 0) existente.nombre = nombre.trim();
        if (codigo != null) existente.codigo = codigo;
        existente.ultimoUso = System.currentTimeMillis();
        existente.usos++;
        guardarHistorial(lista);
        setUrlActual(url);
        setCodigoActual(existente.codigo);
    }

    public void renombrar(String url, String nombre) {
        List<Link> lista = historial();
        for (Link l : lista) if (l.url.equals(url)) l.nombre = nombre.trim();
        guardarHistorial(lista);
    }

    public void borrar(String url) {
        List<Link> lista = historial();
        List<Link> nueva = new ArrayList<>();
        for (Link l : lista) if (!l.url.equals(url)) nueva.add(l);
        guardarHistorial(nueva);
    }

    public void borrarTodo() {
        guardarHistorial(new ArrayList<Link>());
    }

    // ---------- Utilidades ----------

    /** Agrega https:// si falta y limpia espacios. Devuelve "" si no sirve. */
    public static String normalizarUrl(String texto) {
        if (texto == null) return "";
        String u = texto.trim().replace(" ", "");
        if (u.length() == 0) return "";
        String bajo = u.toLowerCase(Locale.ROOT);
        if (!bajo.startsWith("http://") && !bajo.startsWith("https://")
                && !bajo.startsWith("file://")) {
            u = "https://" + u;
        }
        return u;
    }

    /** Pasa a minúsculas y saca tildes, para buscar "papa" y encontrar "Papá". */
    public static String simplificar(String s) {
        if (s == null) return "";
        String n = Normalizer.normalize(s, Normalizer.Form.NFD);
        return n.replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT);
    }
}
