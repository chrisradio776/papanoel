# Kiosco Tótem — app propia para los tótems (Android)

App tipo "Fully Kiosk" pero propia y en español.

## Qué hace
- Muestra tu link a pantalla completa, sin barras ni botones.
- **Historial de links**: cada link que ponés queda guardado con nombre, fecha y cantidad de usos.
  Para volver a uno viejo: buscalo (por nombre o parte del link) y tocá "Mostrar este link".
- Pantalla siempre encendida, se abre sola al prender el equipo.
- Videos con sonido sin tener que tocar, y permiso de micrófono/cámara para la página.
- Si se corta internet muestra un aviso y reintenta sola cada 10 segundos.
- Opcional: recargar cada X minutos, volver al inicio si nadie toca la pantalla, bloquear la app.

## Códigos de pantalla (vidrieras en TV)
1. En el panel (`/admin` → **📺 Pantallas**) creás un código: nombre + link. Ej: `4821` → "Vidriera Samsung".
2. En el TV, en la app, escribís el código y "Usar código". Listo.
3. Si después cambiás el link de ese código en el panel, el TV se actualiza **solo en ~1 minuto**.
   (Si en el equipo elegís a mano otro link, deja de seguir el código hasta que lo vuelvas a elegir.)

## Cómo entrar a la configuración
- Pantalla táctil: tocá **5 veces seguidas la esquina de arriba a la izquierda**.
- TV: apretá **5 veces seguidas Atrás** (o Menú) en el control.
Después pide el PIN (de fábrica **1234**, cambialo en Opciones). La primera vez se abre sola.

## Página de descargas
`/descargas` muestra tus APK y páginas con su QR (se cargan desde el panel → Pantallas).
Para un TV: instalá **Downloader** desde la Play Store del TV y escribí `TU-SERVIDOR/apk`.

## Cómo instalarla
1. En GitHub, en la sección **Releases** del repo, entrá a "Kiosco Tótem - última versión" y descargá `KioscoTotem.apk`
   (se genera solo cada vez que se cambia algo en esta carpeta).
2. Pasala a la tablet e instalala (Android va a pedir permitir "instalar apps desconocidas").
3. Abrila, poné el link y en **Opciones**:
   - "Usar como pantalla de inicio del equipo" → elegí *Kiosco Tótem* (así el botón Inicio siempre vuelve al tótem).
   - "Dar permisos" → activá *Mostrar sobre otras apps* (para que se abra sola al encender en Android 10 o más nuevo).
   - Si querés, tildá "Bloquear la app".

Las actualizaciones se instalan encima sin perder el historial.
