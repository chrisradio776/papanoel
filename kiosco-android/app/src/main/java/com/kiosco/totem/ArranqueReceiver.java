package com.kiosco.totem;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Abre el tótem solo cuando se enciende el equipo (o se actualiza la app). */
public class ArranqueReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (!new Config(context).arranque()) return;
        Intent i = new Intent(context, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { context.startActivity(i); } catch (Exception ignored) { }
    }
}
