# Ensayo manual en Firebase Cloud

Este paquete está destinado **únicamente** al proyecto de pruebas `love-advent-test`. No contiene la API key, contraseñas ni tokens. Los títulos, textos y recuerdos son ficticios. El árbol de datos incluye los UIDs ficticios facilitados por el propietario.

La importación JSON desde la consola sustituye el árbol en la ruta elegida. Estas instrucciones solo permiten importar en la raíz si el proyecto está vacío o si se acepta reemplazarlo por completo con este fixture. Detente si hay cualquier dato que no sea de ensayo.

## Archivos

- `legacy.rules.json`: reglas del calendario anterior para establecer el baseline ficticio.
- `migration.rules.json`: reglas candidatas de la rama `feature/secret-events`.
- `generate-data.html`: generador local sin red ni credenciales. Descarga el baseline ficticio y un snapshot migrado con tres eventos futuros. Los horarios de eventos se calculan al pulsar el botón, con intervalos de 10 minutos.
- `browser-probe.html`: verificación REST desde el navegador. Pide la API key pública y contraseñas solo en campos locales; no usa `localStorage`, no imprime los tokens y los mantiene únicamente en memoria hasta cerrar sesión o la pestaña.

## Preparación

1. Abre Firebase Console y confirma que el selector de proyecto muestra `love-advent-test`. En Realtime Database confirma la URL `https://love-advent-test-default-rtdb.europe-west1.firebasedatabase.app/`.
2. En **Realtime Database → Data**, revisa el árbol. Si no está vacío, expórtalo a una ubicación segura fuera del repositorio y no continúes hasta confirmar que se puede reemplazar. Guarda también una copia de las reglas actualmente publicadas.
3. En **Realtime Database → Rules**, pega el contenido completo de `legacy.rules.json` y pulsa **Publish**. Así se establece el estado de reglas anterior en la base de pruebas.
4. Abre `generate-data.html` en un navegador local. Pulsa **Descargar baseline** y guarda el JSON. Impórtalo en la raíz del proyecto de pruebas. Comprueba en Data que existen `settings/roles`, `settings/days`, `welcome`, `drafts` (24 entradas) y la publicación ficticia `publications/01`.
5. Abre `browser-probe.html` localmente, inicia como lectora y valida `settings/days` y `publications/01/details`; verifica que `drafts/24/details` y el nodo superior de eventos se deniegan. Cierra sesión, inicia como administrador y verifica que puede leer el borrador vacío `drafts/24/details`.
6. Exporta el árbol baseline desde **Realtime Database → Data** y guárdalo de forma privada como respaldo del ensayo. No lo subas a GitHub.
7. Cuando estés listo para probar, vuelve al generador y pulsa **Descargar snapshot migrado**. Impórtalo en la raíz. Es un reemplazo deliberado del baseline por el mismo calendario ficticio más tres eventos igualmente ficticios. Los eventos se programan para +10, +20 y +30 minutos desde el instante de generación. Si tardas demasiado, vuelve a descargarlo justo antes de importarlo.
8. En **Realtime Database → Rules**, pega el contenido completo de `migration.rules.json` y pulsa **Publish**. Verifica que la consola indica publicación correcta.
9. En `browser-probe.html`, vuelve a iniciar como lectora. Copia la `apiKey` pública desde **Configuración del proyecto → General → Tus aplicaciones → app web**. Completa el campo y usa las cuentas ficticias existentes; las contraseñas se escriben solo en el campo local y no se envían por chat. Para comprobar acceso directo al contenido futuro, copia los UUID de evento del JSON migrado y pégalos en el campo opcional del probe.

## Pruebas desde el navegador

En `browser-probe.html`:

1. Pulsa **Probar anónimo**. Las lecturas de `eventDiscoveries/01` y del nodo superior deben devolver 401/denegado.
2. Inicia sesión como lectora. Comprueba que puede leer `settings/days` y `publications/01/details`, pero no `eventSchedule`, `eventDiscoveries`, `eventPublications` ni `eventDrafts` como nodos superiores. Las posiciones aún futuras, una posición inexistente y el contenido de un evento futuro deben devolver el mismo resultado de denegación.
3. Comprueba el reloj del dispositivo sin cambiarlo: adelantarlo en la interfaz no concede lectura. Las reglas de Firebase comparan cada posición con `now` del servidor. El probe no utiliza la hora local para decidir autorización.
4. Mantén abierta la pestaña y pulsa **Iniciar sondeo cada 15 s**. Consulta únicamente las tres posiciones; cuando Firebase autorice una nueva, el probe pide ese texto ficticio una sola vez. No utiliza el reloj local para habilitar la lectura.
5. Cierra sesión e inicia como administrador. Debe poder leer el calendario, `eventSchedule` y los borradores. La cuenta lectora no debe poder escribir en ninguno de esos nodos, cambiar fechas o publicar/retirar eventos.
6. Repite una posición ya publicada, una futura y la inexistente `04`. Las futuras y la inexistente deben ser indistinguibles para la lectora en resultado/estado HTTP; nunca deben devolver datos de metadatos. Comprueba también un UUID ficticio del JSON migrado mientras todavía sea futuro: la lectura directa del contenido debe denegarse igual que un UUID aleatorio.
7. Cierra y vuelve a abrir la pestaña después de un desbloqueo. Inicia sesión de nuevo y repite la consulta; el permiso debe reflejar el tiempo de servidor actual.

No abras la web pública de GitHub Pages para este ensayo: está configurada para producción. El probe verifica Firebase REST, datos y autorización temporal; no representa ni certifica las animaciones del frontend. Las transiciones visuales continúan cubiertas por las pruebas de navegador contra Emulator/CI ya registradas en la PR.

## Reversión

1. Anota los resultados finales del probe y cierra sesión.
2. En Firebase Console, importa el respaldo baseline exportado en el paso 6 en la raíz de la **base de pruebas**. Esto elimina los tres eventos ficticios y restaura el calendario ficticio anterior.
3. En **Realtime Database → Rules**, restaura `legacy.rules.json` para volver a la configuración anterior del calendario de ensayo. Si prefieres dejar el proyecto de prueba limpio, elimina el árbol ficticio y restaura las reglas bloqueadas guardadas en el paso 2. No importes nada en producción.
4. Comprueba `settings/roles`, las 24 fechas, los 24 borradores y `publications/01` en el árbol restaurado. Repite una lectura anónima para confirmar que sigue denegada.

Si una pantalla, URL o estado no coincide con los descritos, detente y confirma antes de importar o publicar. No edites manualmente datos de producción.
