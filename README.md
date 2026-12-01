# Love Advent

Calendario de Adviento privado para dos. GitHub Pages sirve la interfaz estática desde `docs/`. Firebase Authentication y Realtime Database en el plan Spark controlan la sesión, la edición y la apertura de las sorpresas.

## Configuración inicial

1. Crea un proyecto en [Firebase Console](https://console.firebase.google.com/) con el plan **Spark**. Registra una app web y copia su objeto público `firebaseConfig` en [docs/firebase-config.js](docs/firebase-config.js).
2. En **Authentication → Métodos de acceso**, habilita **Correo electrónico/contraseña**. En **Usuarios**, crea dos cuentas y copia sus UID. Introduce las contraseñas en Firebase y compártelas por un canal privado. En **Configuración → Dominios autorizados**, añade el dominio de GitHub Pages.
3. En **Realtime Database**, crea la base en **Bélgica (europe-west1)** en modo bloqueado. En **Reglas**, pega [database.rules.json](database.rules.json) completo y pulsa **Publicar**.
4. Abre el archivo privado de inicialización entregado con el proyecto. Sustituye las claves `ADMIN_UID` y `LECTORA_UID` por los UID correspondientes. Con la base recién creada y vacía, abre **Datos → ⋮ → Importar JSON** en la raíz e importa el archivo privado. El archivo incluye únicamente la bienvenida, las fechas, los roles y los borradores vacíos. Guárdalo fuera del repositorio.
5. En GitHub, abre **Settings → Pages**, elige **Deploy from a branch**, selecciona **main** y **/docs** y guarda. Activa **Enforce HTTPS** cuando esté disponible.

Comprueba ambos accesos en el enlace HTTPS antes de compartirlo. En la web, introduce `admin` o `mipeque` como nombre de usuario, sin añadir el dominio. La cuenta lectora puede consultar el regalo. La cuenta administradora puede además abrir **Editor** desde la cabecera.

## Editar una sorpresa

Selecciona un día. Escribe la carta o añade un vale o adjunto. Usa **Guardar borrador** para seguir editando o **Previsualizar** para revisar el resultado. **Programar** y **Confirmar** guardan la versión que se abrirá a las 00:00 de Madrid del día correspondiente. Si esa fecha ya pasó, se abrirá al confirmar. Para actualizar una versión aprobada, vuelve a programarla tras editarla.

Los archivos admitidos incluyen fotos en JPEG, PNG, WebP o GIF, clips en MP4 o WebM y audio en MP3, MP4, AAC, Ogg o WAV. El límite es de 6 MiB por archivo y 8 MiB en total por carta. Para móvil se recomienda vídeo MP4 con H.264. La cuenta lectora descarga cada archivo cuando lo abre. El jardín y las marcas de lectura se guardan en el navegador.

Firebase Spark incluye 1 GB de almacenamiento y 10 GB mensuales de descarga para Realtime Database. Consulta **Uso** en la consola si el acceso se interrumpe por cuota. Las fechas permiten seguir abriendo las cartas aprobadas tras el 24 de diciembre.

## Pruebas

Con Node.js 22 o superior y Java 21, ejecuta:

```bash
npm ci
npx playwright install --with-deps chromium webkit
npm test
```

Las pruebas usan emuladores con un proyecto local y datos ficticios. El sitio de producción solo incluye el contenido publicado desde `docs/`. Para las comprobaciones unitarias sin navegador ni emulador, ejecuta `npm run test:unit`.
