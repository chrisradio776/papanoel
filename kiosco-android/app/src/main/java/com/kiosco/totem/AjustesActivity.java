package com.kiosco.totem;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.DialogInterface;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.widget.AdapterView;
import android.widget.BaseAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ListView;
import android.widget.TextView;
import android.widget.Toast;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/** Configuración del tótem: link actual, link nuevo, historial y opciones. */
public class AjustesActivity extends Activity {

    private Config config;
    private TextView txtActual, txtVacio, txtTituloHistorial;
    private EditText editUrl, editNombre, editBuscar, editCodigo;
    private Button btnCodigo;
    private Adaptador adaptador;
    private final List<Config.Link> visibles = new ArrayList<>();
    private final SimpleDateFormat formato =
            new SimpleDateFormat("dd/MM/yyyy HH:mm", new Locale("es", "AR"));

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_ajustes);
        config = new Config(this);

        txtActual = (TextView) findViewById(R.id.txtActual);
        txtVacio = (TextView) findViewById(R.id.txtVacio);
        txtTituloHistorial = (TextView) findViewById(R.id.txtTituloHistorial);
        editUrl = (EditText) findViewById(R.id.editUrl);
        editNombre = (EditText) findViewById(R.id.editNombre);
        editBuscar = (EditText) findViewById(R.id.editBuscar);
        editCodigo = (EditText) findViewById(R.id.editCodigo);
        btnCodigo = (Button) findViewById(R.id.btnCodigo);
        ListView lista = (ListView) findViewById(R.id.lista);

        adaptador = new Adaptador();
        lista.setAdapter(adaptador);
        lista.setOnItemClickListener(new AdapterView.OnItemClickListener() {
            @Override public void onItemClick(AdapterView<?> parent, View view, int pos, long id) {
                opcionesDeLink(visibles.get(pos));
            }
        });

        btnCodigo.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { usarCodigo(); }
        });
        editCodigo.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override public boolean onEditorAction(TextView v, int actionId, KeyEvent event) {
                if (actionId == EditorInfo.IME_ACTION_DONE) { usarCodigo(); return true; }
                return false;
            }
        });
        findViewById(R.id.btnMostrar).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { guardarYMostrar(); }
        });
        editNombre.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override public boolean onEditorAction(TextView v, int actionId, KeyEvent event) {
                if (actionId == EditorInfo.IME_ACTION_DONE) { guardarYMostrar(); return true; }
                return false;
            }
        });
        editBuscar.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) { refrescar(); }
            @Override public void afterTextChanged(Editable s) { }
        });
        findViewById(R.id.btnOpciones).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { abrirOpciones(); }
        });
        findViewById(R.id.btnRecargar).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { volverAlTotem(true); }
        });
        findViewById(R.id.btnVolver).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { volverAlTotem(false); }
        });

        refrescar();
        // Primera vez (o en un TV): el cursor arranca en el código.
        if (config.urlActual().length() == 0) editCodigo.requestFocus();
        else findViewById(R.id.btnVolver).requestFocus();
    }

    private void usarCodigo() {
        final String codigo = editCodigo.getText().toString().replaceAll("\\D", "");
        if (codigo.length() < 3) {
            Toast.makeText(this, "Escribí el código de la pantalla", Toast.LENGTH_SHORT).show();
            return;
        }
        if (config.servidor().length() == 0) {
            Toast.makeText(this, "Primero poné la dirección del servidor en Opciones", Toast.LENGTH_LONG).show();
            abrirOpciones();
            return;
        }
        btnCodigo.setEnabled(false);
        btnCodigo.setText("Buscando…");
        Codigos.buscar(config.servidor(), codigo, new Codigos.Respuesta() {
            @Override public void listo(String url, String nombre, String error) {
                btnCodigo.setEnabled(true);
                btnCodigo.setText("Usar código");
                if (error != null) {
                    new AlertDialog.Builder(AjustesActivity.this)
                            .setTitle("Código " + codigo)
                            .setMessage(error)
                            .setPositiveButton("Entendido", null)
                            .show();
                    return;
                }
                config.usarLink(url, nombre, codigo);
                editCodigo.setText("");
                Toast.makeText(AjustesActivity.this, "Código " + codigo + ": " + nombre, Toast.LENGTH_LONG).show();
                volverAlTotem(true);
            }
        });
    }

    private void refrescar() {
        String actual = config.urlActual();
        String nombreActual = config.codigoActual().length() > 0
                ? "Código " + config.codigoActual() + " (se actualiza solo)" : "";
        List<Config.Link> todos = config.historial();
        for (Config.Link l : todos) {
            if (l.url.equals(actual) && l.nombre.length() > 0) {
                nombreActual = nombreActual.length() > 0 ? l.nombre + " · " + nombreActual : l.nombre;
            }
        }
        if (actual.length() == 0) {
            txtActual.setText("(ningún link todavía)");
        } else if (nombreActual.length() > 0) {
            txtActual.setText(nombreActual + "\n" + actual);
        } else {
            txtActual.setText(actual);
        }

        String filtro = Config.simplificar(editBuscar.getText().toString().trim());
        visibles.clear();
        for (Config.Link l : todos) {
            if (filtro.length() == 0
                    || Config.simplificar(l.nombre).contains(filtro)
                    || Config.simplificar(l.url).contains(filtro)) {
                visibles.add(l);
            }
        }
        txtTituloHistorial.setText("Historial de links (" + todos.size() + ")");
        if (visibles.isEmpty()) {
            txtVacio.setVisibility(View.VISIBLE);
            txtVacio.setText(todos.isEmpty()
                    ? "Todavía no hay links guardados. Los que pongas van a quedar acá."
                    : "No se encontró nada con esa búsqueda.");
        } else {
            txtVacio.setVisibility(View.GONE);
        }
        adaptador.notifyDataSetChanged();
    }

    private void guardarYMostrar() {
        String url = Config.normalizarUrl(editUrl.getText().toString());
        if (url.length() == 0 || !url.contains(".") && !url.contains("localhost")) {
            Toast.makeText(this, "Escribí un link válido", Toast.LENGTH_SHORT).show();
            return;
        }
        config.usarLink(url, editNombre.getText().toString(), "");
        editUrl.setText("");
        editNombre.setText("");
        Toast.makeText(this, "Link guardado. Mostrando en el tótem…", Toast.LENGTH_SHORT).show();
        volverAlTotem(true);
    }

    private void opcionesDeLink(final Config.Link link) {
        String titulo = link.nombre.length() > 0 ? link.nombre : link.url;
        String[] opciones = {
                "▶ Mostrar este link en el tótem",
                "✎ Cambiar el nombre",
                "⧉ Copiar arriba para editarlo",
                "🗑 Borrar del historial"
        };
        new AlertDialog.Builder(this)
                .setTitle(titulo)
                .setItems(opciones, new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int cual) {
                        if (cual == 0) {
                            config.usarLink(link.url, null);
                            volverAlTotem(true);
                        } else if (cual == 1) {
                            renombrar(link);
                        } else if (cual == 2) {
                            editUrl.setText(link.url);
                            editNombre.setText(link.nombre);
                            editUrl.requestFocus();
                            editUrl.setSelection(editUrl.getText().length());
                        } else {
                            confirmarBorrado(link);
                        }
                    }
                })
                .setNegativeButton("Cerrar", null)
                .show();
    }

    private void renombrar(final Config.Link link) {
        final EditText campo = new EditText(this);
        campo.setText(link.nombre);
        campo.setSelection(campo.getText().length());
        campo.setHint("Nombre");
        new AlertDialog.Builder(this)
                .setTitle("Nombre del link")
                .setMessage(link.url)
                .setView(campo)
                .setPositiveButton("Guardar", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int w) {
                        config.renombrar(link.url, campo.getText().toString());
                        refrescar();
                    }
                })
                .setNegativeButton("Cancelar", null)
                .show();
    }

    private void confirmarBorrado(final Config.Link link) {
        new AlertDialog.Builder(this)
                .setTitle("¿Borrar este link del historial?")
                .setMessage(link.url)
                .setPositiveButton("Borrar", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int w) {
                        config.borrar(link.url);
                        refrescar();
                    }
                })
                .setNegativeButton("Cancelar", null)
                .show();
    }

    private void abrirOpciones() {
        View v = LayoutInflater.from(this).inflate(R.layout.dialog_opciones, null);
        final CheckBox chkBloquear = (CheckBox) v.findViewById(R.id.chkBloquear);
        final CheckBox chkArranque = (CheckBox) v.findViewById(R.id.chkArranque);
        final CheckBox chkPantalla = (CheckBox) v.findViewById(R.id.chkPantalla);
        final CheckBox chkAtras = (CheckBox) v.findViewById(R.id.chkAtras);
        final EditText editRecarga = (EditText) v.findViewById(R.id.editRecarga);
        final EditText editInactividad = (EditText) v.findViewById(R.id.editInactividad);
        final EditText editPin = (EditText) v.findViewById(R.id.editPin);
        final EditText editServidor = (EditText) v.findViewById(R.id.editServidor);
        editServidor.setText(config.servidor());

        chkBloquear.setChecked(config.bloquear());
        chkArranque.setChecked(config.arranque());
        chkPantalla.setChecked(config.pantallaEncendida());
        chkAtras.setChecked(config.atrasNavega());
        editRecarga.setText(String.valueOf(config.recargaMin()));
        editInactividad.setText(String.valueOf(config.inactividadMin()));
        editPin.setText(config.pin());

        ((Button) v.findViewById(R.id.btnInicio)).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View b) { elegirPantallaDeInicio(); }
        });
        ((Button) v.findViewById(R.id.btnPermisos)).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View b) { abrirPermisos(); }
        });
        ((Button) v.findViewById(R.id.btnBorrarTodo)).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View b) { confirmarBorrarTodo(); }
        });
        ((Button) v.findViewById(R.id.btnSalir)).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View b) { salirDeLaApp(); }
        });

        new AlertDialog.Builder(this)
                .setTitle("Opciones")
                .setView(v)
                .setPositiveButton("Guardar", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int w) {
                        String pin = editPin.getText().toString().trim();
                        if (pin.length() < 4) {
                            Toast.makeText(AjustesActivity.this,
                                    "El PIN tiene que tener al menos 4 números. No se cambió.",
                                    Toast.LENGTH_LONG).show();
                        } else {
                            config.setPin(pin);
                        }
                        config.setBloquear(chkBloquear.isChecked());
                        config.setArranque(chkArranque.isChecked());
                        config.setPantallaEncendida(chkPantalla.isChecked());
                        config.setAtrasNavega(chkAtras.isChecked());
                        config.setRecargaMin(numero(editRecarga));
                        config.setInactividadMin(numero(editInactividad));
                        config.setServidor(editServidor.getText().toString());
                        if (!chkBloquear.isChecked()) soltarBloqueo();
                        Toast.makeText(AjustesActivity.this, "Opciones guardadas", Toast.LENGTH_SHORT).show();
                    }
                })
                .setNegativeButton("Cancelar", null)
                .show();
    }

    private static int numero(EditText e) {
        try { return Integer.parseInt(e.getText().toString().trim()); }
        catch (Exception ex) { return 0; }
    }

    private void confirmarBorrarTodo() {
        new AlertDialog.Builder(this)
                .setTitle("¿Borrar TODO el historial?")
                .setMessage("Se borran todos los links guardados. El que se está mostrando sigue igual.")
                .setPositiveButton("Borrar todo", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int w) {
                        config.borrarTodo();
                        refrescar();
                    }
                })
                .setNegativeButton("Cancelar", null)
                .show();
    }

    private void soltarBloqueo() {
        if (Build.VERSION.SDK_INT >= 21) {
            try { stopLockTask(); } catch (Exception ignored) { }
        }
    }

    private void elegirPantallaDeInicio() {
        soltarBloqueo();
        try {
            if (Build.VERSION.SDK_INT >= 21) {
                startActivity(new Intent(Settings.ACTION_HOME_SETTINGS));
                return;
            }
        } catch (ActivityNotFoundException ignored) { }
        try {
            startActivity(new Intent(Settings.ACTION_SETTINGS));
        } catch (ActivityNotFoundException ignored) { }
    }

    private void abrirPermisos() {
        soltarBloqueo();
        // "Mostrar sobre otras apps" hace falta en Android 10+ para abrirse sola al encender.
        if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this)) {
            Toast.makeText(this,
                    "Activá \"Mostrar sobre otras apps\" para que se abra sola al encender",
                    Toast.LENGTH_LONG).show();
            try {
                startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + getPackageName())));
                return;
            } catch (ActivityNotFoundException ignored) { }
        }
        try {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getPackageName())));
        } catch (ActivityNotFoundException ignored) { }
    }

    private void salirDeLaApp() {
        soltarBloqueo();
        Intent i = new Intent(this, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
        i.putExtra("salir", true);
        startActivity(i);
        finish();
    }

    private void volverAlTotem(boolean recargar) {
        Intent i = new Intent(this, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        i.putExtra("recargar", recargar);
        startActivity(i);
        finish();
    }

    // ---------- Lista del historial ----------

    private class Adaptador extends BaseAdapter {
        @Override public int getCount() { return visibles.size(); }
        @Override public Object getItem(int pos) { return visibles.get(pos); }
        @Override public long getItemId(int pos) { return pos; }

        @Override
        public View getView(int pos, View convertView, ViewGroup parent) {
            View v = convertView != null ? convertView
                    : LayoutInflater.from(AjustesActivity.this)
                        .inflate(R.layout.item_historial, parent, false);
            Config.Link l = visibles.get(pos);
            TextView nombre = (TextView) v.findViewById(R.id.itemNombre);
            TextView url = (TextView) v.findViewById(R.id.itemUrl);
            TextView fecha = (TextView) v.findViewById(R.id.itemFecha);

            boolean esActual = l.url.equals(config.urlActual());
            String n = l.nombre.length() > 0 ? l.nombre : "(sin nombre)";
            nombre.setText(esActual ? "● " + n + "  — EN PANTALLA" : n);
            url.setText(l.url);
            String cod = l.codigo != null && l.codigo.length() > 0 ? "Código " + l.codigo + "  ·  " : "";
            fecha.setText(cod + "Último uso: " + formato.format(new Date(l.ultimoUso))
                    + "  ·  usado " + l.usos + (l.usos == 1 ? " vez" : " veces"));
            return v;
        }
    }
}
