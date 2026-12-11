# Costura

Aplicación web para gestionar lotes de confección. En producción, Express publica el frontend compilado y la API en el mismo origen; MySQL/MariaDB solo es accesible desde el servidor.

## Estructura

```text
client/
  index.html
  src/                 # API del navegador, vistas, alertas, lotes y cuenta regresiva
  vite.config.js       # proxy local hacia la API
server/
  src/
    routes/            # endpoints de lotes, alertas, chats e otros módulos
    app.js             # middleware, rutas y publicación del frontend
    config.js          # configuración validada al arrancar
    database.js        # pool y comprobación MySQL
    index.js           # arranque y cierre ordenado
    utils.js           # validación y mapeo de datos
  uploads/chat/        # archivos de chat guardados en el servidor
database/
  costura.sql          # esquema MySQL/MariaDB vacío
.env.example           # plantilla local de WampServer
```

La aplicación tiene vistas para Resumen, Lotes, Alertas, Chat, Historial, Usuarios y Perfil. El nombre de usuario del encabezado y la opción Perfil del menú abren los datos de la cuenta y permiten cambiar la contraseña confirmando la actual; al cambiarla, se cierran las demás sesiones de esa cuenta. Cualquier visitante puede crear una cuenta de trabajador desde el inicio de sesión; el rol de esa cuenta lo fija el servidor y no se puede escoger en el registro. Solo un administrador autenticado puede cambiar el rol entre trabajador y gerente o eliminar esas cuentas. Las cuentas administradoras no aparecen en ese panel y solo se crean, cambian o eliminan directamente en la base de datos. Eliminar un trabajador o gerente también elimina sus sesiones, asignaciones y mensajes de chat; haz una copia de seguridad antes de hacerlo. Los trabajadores solo ven lotes y conversaciones asignados. El gerente usa el resumen de trabajador, puede registrar y eliminar lotes, crear y eliminar alertas, consultar el historial y abrir el chat global; el administrador conserva la gestión de usuarios y asignaciones, además de acceso al chat global. Las alertas permanecen hasta que un gerente o administrador las elimina. El chat admite mensajes, imágenes y audios, con archivos limitados a 12 MB y servidos únicamente a usuarios autorizados del lote. Las asignaciones se gestionan con casillas que permiten agregar o quitar integrantes.

El esquema se crea al importar `database/costura.sql`; las tablas de flujo de trabajo y chat también se verifican y actualizan al iniciar la API. Los archivos adjuntos se almacenan en `server/uploads/chat`, por lo que en producción debe conservarse ese directorio junto con la base de datos.

Los mensajes del chat, incluidas las imágenes y los audios, se conservan durante 30 días. Al iniciar la API y cada seis horas, el servidor elimina los mensajes vencidos y sus archivos adjuntos. La fecha de expiración se guarda en `chat_mensajes.expires_at`; los archivos se eliminan del directorio configurado mediante `CHAT_UPLOAD_DIR`. Para conservarlos de forma permanente, usa un volumen persistente y exporta regularmente la base de datos y ese volumen.

Los trabajadores pueden editar o eliminar sus propios mensajes. Los mensajes editados muestran la etiqueta `editado`; los eliminados permanecen como marcadores visibles con el texto `Mensaje eliminado`. Los administradores y gerentes pueden eliminar mensajes individuales y vaciar el chat de un lote o de todos los lotes.

En Perfil, los trabajadores pueden consultar las cuentas de trabajador registradas. Los gerentes pueden consultar trabajadores y otros gerentes, crear trabajadores y promoverlos a gerente. Para eliminar otro gerente, primero deben convertirlo a trabajador. Las cuentas administradoras no aparecen en las listas de perfil y se mantienen en el módulo Usuarios para administración exclusiva del rol administrador.

## Desarrollo local con WampServer

Necesitas Node.js 20 o superior, npm y WampServer con MySQL/MariaDB activo.

1. En phpMyAdmin, importa `database/costura.sql`. El esquema crea `costura` y las tablas de lotes, asignaciones, alertas, chat e historial, sin insertar registros de demostración.
2. Ya preparé el archivo `.env` local con la configuración predeterminada de WampServer (`root` sin contraseña). Si tu instalación usa otras credenciales, modifica ese archivo en la raíz del proyecto.
3. Desde la raíz del proyecto, instala una sola vez:
   ```powershell
   npm install
   ```
4. Arranca la API en una terminal:
   ```powershell
   npm run dev:api
   ```
   Debe indicar que conectó `costura`. Puedes comprobar `http://localhost:3001/api/health`.
5. En otra terminal, arranca la web:
   ```powershell
   npm run dev
   ```
   Abre `http://localhost:5173`.

### Abrir la aplicación desde otro dispositivo de la misma red

1. Conecta el celular u otro dispositivo a la misma red Wi-Fi que la computadora donde corre Costura. No uses una red de invitados que aísle los dispositivos.
2. En la computadora, abre PowerShell y ejecuta `ipconfig`. Busca la dirección IPv4 del adaptador Wi-Fi o Ethernet, por ejemplo `192.168.1.25`.
3. Deja la API (`npm run dev:api`) y la web (`npm run dev`) ejecutándose en la computadora.
4. En el otro dispositivo abre `http://192.168.1.25:5173`, cambiando la dirección de ejemplo por la IPv4 de la computadora.
5. Si Windows Firewall pregunta, permite Node.js en redes privadas. Si no aparece el aviso, permite conexiones entrantes privadas al puerto TCP `5173`. No hace falta publicar el puerto `3001`: Vite reenvía las peticiones de la API dentro de la computadora.

La dirección puede cambiar al reiniciar el router; vuelve a consultar `ipconfig` si deja de funcionar. Este acceso es para desarrollo en una red local confiable, no publiques el servidor de desarrollo ni abras estos puertos a Internet.

## Compilar y arrancar el servidor

```powershell
npm run build
npm start
```

`npm start` exige configuración `NODE_ENV=production`, credenciales explícitas de MySQL, un usuario distinto de `root` y el certificado CA de MySQL en `DB_SSL_CA`; además, requiere el build creado por `npm run build`. El servidor valida el certificado TLS de la base de datos. `HOST` usa `0.0.0.0` por omisión en producción y `PORT` toma el puerto asignado por el alojamiento.

### Publicar usando MySQL de Aiven

Aiven MySQL aloja la base de datos, no esta aplicación web. Publica Costura como servicio Node.js en un alojamiento que admita Node.js 20 o superior y que pueda ejecutar `npm run build` y `npm start`; el servidor Express publica la API y el frontend en el mismo origen.

1. En Aiven, crea la base de datos `costura` en **Bases de datos**. Importa `database/costura.sql` en esa base. No publiques una base de datos de WampServer ni expongas sus puertos.
2. Descarga el certificado CA del servicio MySQL de Aiven desde su página de conexión. En el alojamiento configura `DB_SSL_CA` con el contenido PEM del certificado o con la ruta del archivo montado. No desactives la validación del certificado.
3. En la configuración de variables del servicio Node, define:
   - `NODE_ENV=production`
   - `PORT` con el puerto asignado automáticamente por el alojamiento.
   - `DB_HOST`, `DB_PORT`, `DB_USER` y `DB_PASSWORD` con los datos de conexión de Aiven.
   - `DB_NAME=costura`
   - `DB_SSL_CA` con el certificado CA.
   - `INITIAL_ADMIN_USERNAME`, `INITIAL_ADMIN_PASSWORD`, `INITIAL_WORKER_USERNAME` e `INITIAL_WORKER_PASSWORD` para la primera inicialización. Las contraseñas iniciales deben tener al menos 12 caracteres; solo se usan si la tabla de usuarios está vacía.
4. Configura el comando de compilación `npm run build` y el comando de inicio `npm start`. Verifica el despliegue en `https://<tu-dominio>/api/health`.
5. Configura un almacenamiento persistente y escribible para los adjuntos del chat. Define `CHAT_UPLOAD_DIR` con la ruta absoluta del volumen persistente. Si el disco del alojamiento es efímero, las fotos y los audios podrían perderse al reiniciar o volver a desplegar; Aiven guarda los datos de MySQL, no esos archivos.

No uses `root`, no pongas contraseñas en el repositorio y no subas `.env`. Los datos del servicio (host, puerto, usuario y base de datos) aparecen en la consola de Aiven; la contraseña y el certificado se deben configurar como variables/secretos del alojamiento. Usa HTTPS para la web y un usuario MySQL dedicado con permisos sobre la base `costura` para crear y actualizar el esquema. Nunca expongas las credenciales de Aiven en el frontend.

La aplicación incluye inicio de sesión y control de acceso por rol. Las contraseñas nuevas se guardan con scrypt; los hashes bcrypt existentes se aceptan y se migran a scrypt tras iniciar sesión correctamente. Las contraseñas guardadas en texto plano no se aceptan. Haz una copia de seguridad tanto de MySQL como del almacenamiento persistente de `server/uploads/chat`.
