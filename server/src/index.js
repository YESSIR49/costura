import app from './app.js';
import { ensureInitialAccounts } from './bootstrap.js';
import { deleteExpiredChatMessages, startChatRetention } from './chatRetention.js';
import { config } from './config.js';
import { ensureWorkflowSchema, pool, verifyDatabase } from './database.js';

async function start() {
  await verifyDatabase();
  await ensureWorkflowSchema();
  await deleteExpiredChatMessages();
  startChatRetention();
  await ensureInitialAccounts();
  console.log(`Base de datos ${config.database.name} conectada.`);

  const server = app.listen(config.port, config.host, () => {
    console.log(`Costura escuchando en http://${config.host}:${config.port}`);
  });

  async function shutdown(signal) {
    console.log(`${signal}: cerrando Costura...`);
    server.close(async error => {
      try {
        await pool.end();
        if (error) {
          console.error('Error al cerrar el servidor HTTP:', error);
          process.exitCode = 1;
        }
      } catch (closeError) {
        console.error('Error al cerrar la conexión con MySQL:', closeError);
        process.exitCode = 1;
      }
    });
  }

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch(async error => {
  console.error('No se pudo iniciar Costura:', error.message);
  await pool.end();
  process.exitCode = 1;
});
