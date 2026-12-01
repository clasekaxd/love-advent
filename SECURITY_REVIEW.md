# Revisión de seguridad de eventos

Estado de esta rama: **bloqueada para despliegue**. Firebase Emulator Suite deniega incluso la consulta autorizada al índice. La evaluación de `query.endAt <= now` no produce un valor booleano en la cobertura del emulador, aunque ambos operandos son numéricos. Se probaron también `< now`, aritmética con cero y una fecha de prueba pequeña, sin éxito. Se conserva la condición de servidor para que el fallo sea cerrado. No debe desplegarse hasta resolverlo y volver a ejecutar todas las pruebas.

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
