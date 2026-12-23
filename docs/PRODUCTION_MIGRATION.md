# Guía de migración a producción

Esta guía es un procedimiento futuro y no se ha aplicado a Firebase de producción. El ensayo local aislado con Firebase Emulator está completado; cualquier ensayo alojado adicional debe hacerse en un proyecto separado con datos ficticios.

## Ensayo aislado ejecutado

El ensayo versionado está en `tests/migration-rehearsal.test.js`. Usa el proyecto demo `demo-love-advent` y Auth/Realtime Database Emulator en `127.0.0.1`; no usa `docs/firebase-config.js`, credenciales reales ni servicios de Firebase alojados. El fixture `tests/fixtures/legacy-calendar.rules.json` conserva las reglas del calendario anterior; los datos de inicio se generan en cada ejecución con roles ficticios, 24 días, 24 borradores vacíos y una carta anterior de prueba.

El test exporta el árbol inicial a un JSON temporal, lee y compara la copia, aplica `database.rules.json` mediante el endpoint de reglas del Emulator, conserva la lectura del calendario anterior y publica tres eventos con identificadores aleatorios y fechas relativas. Comprueba los accesos antes/después de cada desbloqueo, retira todas las posiciones, restaura la copia y vuelve a las reglas anteriores. El JSON temporal se borra al terminar; no se conserva una copia ficticia como si fuera un respaldo de producción.

Para repetir solo ese ensayo, con Node y dependencias instaladas:

```sh
npx firebase emulators:exec --project demo-love-advent --only auth,database "node --test tests/migration-rehearsal.test.js"
```

La suite `npm test` también lo ejecuta. Este ensayo comprueba el comportamiento aislado de reglas/datos en Emulator; no certifica el flujo de Firebase Console, IAM, facturación, despliegue de reglas en un backend alojado ni permisos reales de cuentas.

Para una comprobación adicional en Firebase Cloud, el propietario tendría que:

1. Crear un proyecto separado bajo el plan Spark, sin vincularlo a producción.
2. Habilitar Authentication con Email/Password y crear una Realtime Database vacía en la región elegida.
3. Crear dos usuarios exclusivamente ficticios para lector y administrador, sin reutilizar cuentas ni contraseñas de producción.
4. Compartir únicamente el `projectId`, la URL de Realtime Database, la configuración web pública de esa app y los UIDs ficticios de prueba. No enviar contraseñas, tokens, claves de cuenta de servicio ni copias de datos personales.

El ensayo local actual no requiere ese proyecto. Para una prueba hospedada, el propietario también tendría que ejecutar manualmente las operaciones privilegiadas de consola (importar el árbol ficticio, respaldarlo y publicar/revertir reglas); no hace falta conceder acceso a producción ni guardar credenciales en este repositorio. Ejecuta primero el ensayo local y no conectes el sitio publicado al proyecto de prueba.

## 1. Preparar una ventana de cambio

1. Confirma la aprobación del propietario y congela temporalmente los cambios de contenido.
2. Anota el SHA de la versión desplegada y el estado de la rama/PR. Mantén disponible el artefacto anterior de GitHub Pages.
3. Usa una cuenta administradora ya autorizada. No crees cuentas, cambies roles ni guardes contraseñas en archivos de migración.

## 2. Crear copias de seguridad

1. Exporta una copia completa de Realtime Database desde Firebase Console y guárdala fuera del repositorio, con acceso restringido.
2. Exporta/copia también las reglas vigentes de Realtime Database desde la consola.
3. Registra los nombres de las rutas actuales de cartas, configuración, roles y adjuntos; verifica que el archivo exportado sea legible y tenga un tamaño plausible.
4. Conserva una copia independiente del frontend actualmente publicado y del SHA correspondiente.
5. No guardes estas copias, UID privados, credenciales ni exportaciones en GitHub, capturas o artefactos públicos.

## 3. Ensayar antes del cambio real

1. Restaura una copia saneada en un proyecto de prueba, sustituyendo identificadores y todo contenido personal por datos ficticios.
2. Aplica las reglas candidatas y ejecuta la suite de Emulator y las comprobaciones SDK/REST.
3. Simula publicación, lectura autorizada, retirada y recuperación tras recarga. Verifica los 24 días existentes y el acceso de ambas clases de usuario.
4. Confirma que las reglas actuales dejan denegadas las lecturas en raíz, nodos padre, eventos futuros, retirados y borradores para la cuenta lectora.

## 4. Aplicar reglas y configuración

1. En Firebase Console, publica el archivo completo de reglas revisado para la versión aprobada. No edites reglas parciales a mano durante el cambio.
2. Comprueba inmediatamente que la lectora aún puede iniciar sesión y abrir una carta de prueba ya disponible, y que un lector no puede leer `eventSchedule`, `eventPublications`, `eventDrafts` o `eventDiscoveries` como nodos superiores.
3. Mediante una actualización parcial autenticada como administrador, inicializa solamente las rutas nuevas necesarias. No reemplaces `/`, `settings`, `publications`, `drafts` ni ningún nodo existente.
4. Mantén todo evento nuevo en estado `draft`; prepara su identificador opaco, posición única y revisión. Las fechas y el contenido se introducen únicamente mediante el editor privado. Un guardado de borrador solo cambia `draftReleaseAt` y no adelanta el horario publicado.
5. Publica con la acción explícita del editor. La actualización atómica escribe la publicación, el horario aprobado, `publishedRevision` y la posición de descubrimiento; los cuatro deben conservar la misma revisión y fecha. Si la actualización falla, comprueba que la última publicación y posición válidas sigan activas.
6. Publica el frontend aprobado en GitHub Pages solo después de comprobar el SHA, la configuración pública de Firebase y el artefacto. La configuración pública no contiene contraseñas; Firebase Rules sigue siendo la frontera de autorización.

## 5. Comprobaciones posteriores

Con cuentas de prueba autorizadas, ejecuta las comprobaciones y guarda resultados fuera de cualquier repositorio público:

- Lector autenticado: lectura de posición disponible y de detalles/adjuntos autorizados.
- Lector autenticado: denegación de posición futura, borrador, retirado, identificador aleatorio inexistente y nodos superiores, tanto por SDK como por REST.
- Sin autenticar: denegación de contenido.
- Administrador: CRUD de borrador, vista previa, publicación y retirada; no modificar roles accidentalmente.
- Sitio: login persistente, 24 sobres y cartas históricas, adjuntos bajo demanda, refresco tras reconexión aunque no haya cambio de foco, y consola sin errores.
- Privacidad: buscar títulos/datos de prueba del evento en recursos públicos, fuente compilada, almacenamiento local, logs y respuestas no autorizadas.

No adelantes el reloj de producción para probar una apertura: el reloj del servidor decide. Usa únicamente el emulador para instantes límite.

## 6. Reversión

1. Detén nuevas publicaciones desde el panel.
2. Retira cada posición publicada mediante la operación de retirada y verifica desde una sesión lectora que Firebase deniega tanto posición como detalles y adjuntos.
3. Revierte GitHub Pages al artefacto/commit anterior desde el flujo de Pages, sin tocar las cartas ni los usuarios.
4. Si necesitas restaurar datos, compara la exportación con el estado actual y restaura rutas puntuales. No importes la copia completa sobre la base viva: podría borrar cartas, roles o cambios válidos posteriores.
5. Mantén las reglas restrictivas mientras existan datos nuevos. Solo restaura reglas antiguas después de retirar y verificar todas las rutas nuevas y de revisar que las reglas antiguas no permitan leer restos.
6. Comprueba nuevamente login, las 24 cartas, roles y lecturas denegadas. Documenta el SHA y las rutas cambiadas para un reintento.

## Límites operativos

La implementación tiene tres posiciones genéricas; no aumentes capacidad en producción hasta ampliar y probar el conjunto fijo de consultas y reglas. GitHub Pages es público y las reglas de Firebase, no la ocultación visual, protegen el contenido. La disponibilidad de Actions y Pages puede retrasarse; la publicación de un evento depende siempre de la hora y reglas del servidor.
