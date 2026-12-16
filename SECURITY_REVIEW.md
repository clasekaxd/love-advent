# Revisión de seguridad de eventos

> El diagnóstico inicial de `query.endAt` que sigue abajo es histórico. La integración activa ya usa posiciones individuales; sus resultados no describen el mecanismo desplegado por esta rama.

Estado de esta rama: no autorizada para despliegue hasta la aprobación final. Se añadió `tests/index-rule-diagnostic.test.js`, con reglas aisladas y datos falsos. El Emulator acepta auth+rol, `query.orderByChild`, `query.endAt != null` y `query.endAt == 1000`. Deniega `query.endAt == '1000'`, `query.endAt < 1001`, `query.endAt <= 1000` y `query.endAt <= now`. El diagnóstico localizó el fallo en operadores relacionales sobre el límite de consulta, no en autenticación ni en presencia del parámetro.

En aquella fase, la referencia oficial de condiciones documentaba `query.endAt` como `string | number | boolean | null`, con límites derivados de la consulta. Esto era consistente con la igualdad numérica observada, pero el resultado relacional del Emulator difería del comportamiento que necesitaba la regla. Referencias: https://firebase.google.com/docs/database/security/rules-conditions , https://firebase.google.com/docs/reference/security/database/ , https://firebase.google.com/docs/database/security/core-syntax . La limitación se resolvió abandonando la consulta por rangos, no relajando las reglas.

## Modelo de acceso

La cuenta lectora comprueba individualmente tres posiciones genéricas; solo recibe las que Firebase autoriza según la hora del servidor. Las rutas de calendario actuales siguen intactas. Las rutas nuevas de borradores y programación requieren rol administrador. Las publicaciones y adjuntos exigen fecha vencida, posición coherente y revisión vigente.

El SDK consulta el índice cada diez segundos mientras la conexión está activa, además de consultar al recuperar foco y conexión. La autorización se comprueba en Firebase. La fecha local solo determina cuándo volver a preguntar.

## Preparación privada de producción

La configuración privada para producción no está versionada ni se generó en esta revisión. Cuando exista autorización de migración, se preparará fuera del repositorio con tres identificadores opacos, fechas y borradores vacíos. Su importación deberá limitarse a las rutas nuevas mediante una actualización parcial; el contenido se redactará desde el panel privado tras aprobar el despliegue.

## Límites

La cuenta atrás mostrada después de abrir la primera carta permite deducir su fecha objetivo. El código estático revela que existe una función de eventos genéricos. Los datos personales de los eventos permanecen en Firebase. Los navegadores pueden conservar en memoria una carta ya descargada durante la sesión, como ocurre con las cartas existentes.

## Resultados de diagnóstico inicial (históricos)

- En la etapa de diagnóstico `npm test` registró 8 superadas y 1 fallida: falló la consulta basada en índice. Ese mecanismo ya no está en las reglas activas.
- `npx playwright install --with-deps chromium webkit` descargó los navegadores pero la instalación de dependencias del sistema falló porque el contenedor no permite elevar a root (`su: Authentication failure`). La validación de WebKit se trasladó a GitHub Actions.

## Prototipo aislado de posiciones

Se añadió `prototypes/positions.rules.json` y `tests/position-prototype.test.js`; el frontend y las reglas definitivas no se cambiaron. `npm run test:positions` ejecutado con Auth y Database Emulator: 1/1 test pasó. Verifica una publicación vencida, posición futura, retirada, ausente, lecturas de nodos superiores, contenido futuro, borrador de admin, solicitud anónima y REST con Firebase Auth Emulator. Los casos denegados REST para futuro/retirado/ausente devuelven todos HTTP 401 y `{ "error": "Permission denied" }`. Añadir un parámetro REST `now` falso tampoco cambia la denegación. Este resultado valida el mecanismo individual para los casos probados; no valida todavía integración, descubrimiento periódico, administración de publicaciones ni todos los vectores REST.

## Integración por posiciones en esta rama

El índice de rangos se retiró de las reglas activas. La aplicación consulta tres posiciones genéricas individuales (`01`–`03`) y Firebase autoriza cada posición contra `eventSchedule.releaseAt` y `now`; los detalles/adjuntos requieren también una publicación activa, una posición correspondiente y revisión coherente. Las lecturas padre siguen denegadas. La posición retirada se elimina junto con el estado `retired` mediante una actualización multi-path. El cliente pregunta al iniciar sesión, al reconectar, al recuperar foco y cada 10 segundos; los errores por slot se ignoran individualmente. La hora local solo anima la cuenta atrás.

Migración futura (no aplicada): mediante un administrador, respaldar los nodos actuales; asignar slots únicos a `eventSchedule`; mantener `state=draft` hasta que estén listas las publicaciones; publicar contenido y después activar la posición; retirar por actualización atómica de estado y posición. La configuración actual no contiene fechas ni textos reales de eventos. El editor crea UUIDs y deja hasta tres posiciones de capacidad; agregar capacidad requiere ampliar el conjunto fijo de probes y revisar reglas/tests en un cambio posterior.

## Auditoría funcional y visual

El calendario base, inicio de sesión, roles, cartas, adjuntos bajo demanda, estados leídos y jardín se conservaron. Se pulieron las experiencias especiales, cuenta atrás, persistencia, portada permanente, contador, editor privado, previsualización y retirada atómica. Hay capturas visuales ficticias en `test-artifacts/` y capturas nuevas desde el flujo de navegador real contra el emulador.

El contador calcula meses calendario en UTC sobre el timestamp configurado; para producción debe almacenarse el instante correcto de Europe/Madrid. El ensayo local de reglas/datos está completado; una validación adicional en Firebase Cloud solo es necesaria si se quiere verificar también Console/IAM del servicio alojado.

## Validación final de navegador y CI

La prueba de secuencia crea tres eventos ficticios con IDs aleatorios y desbloqueos reales del reloj del emulador separados por segundos. Verifica ausencia antes del instante y con el reloj local adelantado, que la cuenta atrás se oculte hasta abrir la carta, reconexión, aparición de la segunda experiencia sin recarga, transición automática al tercer evento, recuperación tras cerrar y reabrir el navegador, persistencia del estado leído y acceso a una carta previa del calendario original. La prueba se registra para Chromium y WebKit; solo Chromium puede arrancar localmente en este contenedor.

Última ejecución local de `npm test` contra Auth y Database Emulator: **19 pasaron, 0 fallaron y 2 se omitieron por el filtro local de Chromium**. Pasaron el E2E original del calendario, el nuevo E2E de tres eventos en Chromium 390×844 y el ensayo de migración. El E2E congeló la pestaña con CDP durante el siguiente desbloqueo y recuperó la portada al reactivarla/enfocarla. El resto incluyó reglas/REST, prototipo, contadores y adjuntos.

GitHub Actions registró para el commit E2E una ejecución `push` (#11) y otra `pull_request` (#12); ambas finalizaron correctamente. Cada una instaló Chromium y WebKit y ejecutó la suite completa: **20 pasaron, 0 fallaron y 0 se omitieron**, incluidos los dos E2E de secuencia. El estado combinado tradicional de commit no contenía estados porque estos resultados aparecen como workflow runs/checks.

## Ensayo final de migración (Emulator)

`tests/migration-rehearsal.test.js` pasó **1/1** cuando se ejecutó aisladamente. La suite completa la pasó también. El ensayo usa las reglas históricas de `main` como baseline y genera en tiempo de prueba roles/fechas ficticias, borradores vacíos y una carta original de compatibilidad. Verificó la copia temporal de toda la base ficticia, carga efectiva de las reglas nuevas, apertura de los tres eventos en secuencia, preservación de la carta anterior y los 24 días, retirada atómica de las posiciones y restauración del backup/reglas anteriores. La copia temporal se eliminó al terminar.

Esto valida el procedimiento contra Emulator, no contra Firebase Cloud Console/IAM. No se conectó un proyecto Firebase alojado y no se requieren credenciales de producción.

## Revisión de datos locales y recursos públicos

- `localStorage` contiene solo identificadores de días/eventos ya abiertos, para restaurar el indicador visual; no guarda contenido, fechas, títulos, medios ni metadatos de eventos futuros.
- Firebase Authentication mantiene la sesión persistente del navegador. La app no registra service worker ni usa Cache API para contenido. El cliente no configura persistencia offline de Realtime Database en disco.
- Cada posición se consulta por separado. Firebase deniega posiciones sin autorización; la interfaz omite esos resultados y no usa datos locales para conceder acceso.
- Las búsquedas de archivos y commits de esta rama no encontraron las fechas especiales reales ni textos personales en fuentes, fixtures o artefactos. Las fixtures/capturas son ficticias.
- `docs/firebase-config.js` contiene configuración web pública necesaria para conectar el frontend a Firebase. La API key web y los identificadores del proyecto no son una credencial de administrador; la autorización depende de Authentication y las reglas. No hay claves privadas de servicio ni contraseñas en archivos versionados.
- No se modificó Firebase de producción ni se hicieron solicitudes a su base de datos durante esta validación.

La guía de migración, respaldo, orden de aplicación y reversión está en [`docs/PRODUCTION_MIGRATION.md`](docs/PRODUCTION_MIGRATION.md). La capacidad sigue limitada a tres posiciones; ampliarla exige cambiar y volver a probar las reglas y el conjunto fijo de probes.
