# Revisión de seguridad de eventos

Estado de esta rama: **bloqueada para despliegue**. Se añadió `tests/index-rule-diagnostic.test.js`, con reglas aisladas y datos falsos. El Emulator acepta auth+rol, `query.orderByChild`, `query.endAt != null` y `query.endAt == 1000`. Deniega `query.endAt == '1000'`, `query.endAt < 1001`, `query.endAt <= 1000` y `query.endAt <= now`. El diagnóstico localizó el fallo en operadores relacionales sobre el límite de consulta, no en autenticación ni en presencia del parámetro. Las ocho aserciones de diagnóstico pasaron porque reflejan estos resultados esperados; esto no corrige la consulta dinámica.

La referencia oficial de condiciones documenta `query.endAt` como `string | number | boolean | null`, con límites derivados de la consulta. Esto es consistente con la igualdad numérica observada, pero el resultado relacional del Emulator difiere del comportamiento que necesita la regla. Referencias: https://firebase.google.com/docs/database/security/rules-conditions , https://firebase.google.com/docs/reference/security/database/ , https://firebase.google.com/docs/database/security/core-syntax . REST y `onValue` aún no se han comparado en esta ejecución. No reducir ni desplegar la regla hasta validar una arquitectura alternativa bajo SDK y REST.

## Modelo de acceso

La cuenta lectora conoce únicamente el índice filtrado por la hora del servidor. Las rutas de calendario actuales siguen intactas. Las rutas nuevas de borradores y programación requieren rol administrador. Las publicaciones y adjuntos exigen fecha vencida, índice coherente y revisión vigente. La escritura del índice requiere que la publicación exista y coincida con la programación.

El SDK consulta el índice cada diez segundos mientras la conexión está activa, además de consultar al recuperar foco y conexión. La autorización se comprueba en Firebase. La fecha local solo determina cuándo volver a preguntar.

## Preparación privada de producción

El archivo de configuración privada se entrega fuera del repositorio. Contiene tres identificadores UUID aleatorios, las fechas de apertura calculadas en Madrid y los borradores vacíos. Su importación deberá hacerse mediante una actualización parcial de las rutas nuevas. El contenido de las cartas se redactará desde el editor tras autorizar el despliegue.

## Límites

La cuenta atrás mostrada después de abrir la primera carta permite deducir su fecha objetivo. El código estático revela que existe una función de eventos genéricos. Los datos personales de los eventos permanecen en Firebase. Los navegadores pueden conservar en memoria una carta ya descargada durante la sesión, como ocurre con las cartas existentes.

## Pruebas ejecutadas

- `npm test` con Emulator Suite: 8 superadas y 1 fallida. Pasaron las pruebas del calendario original y los flujos móviles en Chromium y WebKit. Falló la primera lectura autorizada del índice de eventos, por lo que las aserciones posteriores de esa prueba no se ejecutaron.
- El archivo de prueba incluye casos para lecturas superiores, futuros, escritura de roles y publicaciones, y consultas SDK manipuladas. **No se consideran superados** hasta que la prueba completa termine correctamente.
- Pendientes: pruebas REST con parámetros alternativos, instantes límite, reconexión y transición automática en navegador, auditoría de artefactos e historial. No se hicieron pruebas con cuentas ni base de datos de producción.
- `npx playwright install --with-deps chromium webkit` descargó los navegadores pero la instalación de dependencias del sistema falló porque el contenedor no permite elevar a root (`su: Authentication failure`). Se añadió `.github/workflows/test.yml` para ejecutar la suite en GitHub Actions con `install --with-deps`; esta CI todavía no se ha ejecutado.

## Prototipo aislado de posiciones

Se añadió `prototypes/positions.rules.json` y `tests/position-prototype.test.js`; el frontend y las reglas definitivas no se cambiaron. `npm run test:positions` ejecutado con Auth y Database Emulator: 1/1 test pasó. Verifica una publicación vencida, posición futura, retirada, ausente, lecturas de nodos superiores, contenido futuro, borrador de admin, solicitud anónima y REST con Firebase Auth Emulator. Los casos denegados REST para futuro/retirado/ausente devuelven todos HTTP 401 y `{ "error": "Permission denied" }`. Añadir un parámetro REST `now` falso tampoco cambia la denegación. Este resultado valida el mecanismo individual para los casos probados; no valida todavía integración, descubrimiento periódico, administración de publicaciones ni todos los vectores REST.

## Integración por posiciones en esta rama

El índice de rangos se retiró de las reglas activas. La aplicación consulta tres posiciones genéricas individuales (`01`–`03`) y Firebase autoriza cada posición contra `eventSchedule.releaseAt` y `now`; los detalles/adjuntos requieren también una publicación activa, una posición correspondiente y revisión coherente. Las lecturas padre siguen denegadas. La posición retirada se elimina junto con el estado `retired` mediante una actualización multi-path. El cliente pregunta al iniciar sesión, al reconectar, al recuperar foco y cada 10 segundos; los errores por slot se ignoran individualmente. La hora local solo anima la cuenta atrás.

Migración futura (no aplicada): mediante un administrador, respaldar los nodos actuales; asignar slots únicos a `eventSchedule`; mantener `state=draft` hasta que estén listas las publicaciones; publicar contenido y después activar la posición; retirar por actualización atómica de estado y posición. La configuración actual no contiene fechas ni textos reales de eventos. El editor crea UUIDs y deja hasta tres posiciones de capacidad; agregar capacidad requiere ampliar el conjunto fijo de probes y revisar reglas/tests en un cambio posterior.

## Auditoría funcional y visual

El calendario base, inicio de sesión, roles, cartas, adjuntos bajo demanda, estados leídos y jardín ya existían y se conservaron. Se pulieron el sobre especial, estilos de carta nocturna, persistencia de apertura especial, contador permanente por años/meses/días/horas/minutos/segundos, edición privada de fechas Madrid/cuenta atrás/presentación/fecha de relación, creación de UUID y retirada atómica. Se añadieron capturas con datos de prueba en `test-artifacts/` para revisión móvil (390×844) y escritorio (1440×1000). Estas capturas usan los componentes DOM reales, pero las pantallas especiales se componen con contenido ficticio para revisión visual; las transiciones de fecha se validan en Emulator Suite por separado. WebKit sigue pendiente de CI: localmente falla por una librería del SO ausente; Chromium pasó. La CI completa todavía debe ejecutarse.

Pendiente: no se dispone todavía de pruebas de navegador end-to-end con el cambio de posición y transición especial en tiempo real; los tests de seguridad integrados y el test browser del calendario existente sí pasan. El contador calcula meses calendario en UTC sobre el timestamp configurado; para datos de pareja se debe almacenar la fecha de inicio como instante correcto de Europe/Madrid. Antes de publicar faltan smoke tests en CI para WebKit y una migración ensayada en proyecto Firebase de pruebas.
