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

## Cómo entrar a la configuración
Tocá **5 veces seguidas la esquina de arriba a la izquierda** → PIN (de fábrica **1234**, cambialo en Opciones).
La primera vez se abre sola.

## Cómo instalarla
1. En GitHub, en la sección **Releases** del repo, entrá a "Kiosco Tótem - última versión" y descargá `KioscoTotem.apk`
   (se genera solo cada vez que se cambia algo en esta carpeta).
2. Pasala a la tablet e instalala (Android va a pedir permitir "instalar apps desconocidas").
3. Abrila, poné el link y en **Opciones**:
   - "Usar como pantalla de inicio del equipo" → elegí *Kiosco Tótem* (así el botón Inicio siempre vuelve al tótem).
   - "Dar permisos" → activá *Mostrar sobre otras apps* (para que se abra sola al encender en Android 10 o más nuevo).
   - Si querés, tildá "Bloquear la app".

Las actualizaciones se instalan encima sin perder el historial.
