import express from 'express';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import alertsRouter from './routes/alerts.js';
import authRouter from './routes/auth.js';
import chatRouter from './routes/chat.js';
import historyRouter from './routes/history.js';
import lotsRouter from './routes/lots.js';
import usersRouter from './routes/users.js';
import { config } from './config.js';
import { asyncRoute } from './utils.js';
import { pool } from './database.js';

const app = express();
app.set('trust proxy', ['loopback', 'linklocal', 'uniquelocal']);
const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const clientDirectory = path.resolve(currentDirectory, '../../client/dist');

app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '32kb' }));
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/api/health', asyncRoute(async (_req, res) => {
  const [rows] = await pool.query('SELECT DATABASE() AS db');
  res.json({ ok: true, database: rows[0].db });
}));
app.use('/api/auth', authRouter);
app.use('/api/lots', lotsRouter);
app.use('/api/alerts', alertsRouter);
app.use('/api/chat', chatRouter);
app.use('/api/history', historyRouter);
app.use('/api/users', usersRouter);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta de API no encontrada.' }));

if (config.isProduction) {
  if (!existsSync(path.join(clientDirectory, 'index.html'))) {
    throw new Error('No existe client/dist. Ejecuta "npm run build" antes de iniciar en producción.');
  }
  app.use(express.static(clientDirectory, {
    index: false,
    maxAge: '1y',
    immutable: true,
    setHeaders(response, filePath) {
      if (path.basename(filePath) === 'index.html') response.setHeader('Cache-Control', 'no-cache');
    },
  }));
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(clientDirectory, 'index.html'));
  });
}

app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'El cuerpo JSON de la solicitud no es válido.' });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'El cuerpo de la solicitud es demasiado grande.' });
  }
  console.error(error);
  if (error.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ error: 'El usuario o el código del lote ya existe; revisa los datos e inténtalo nuevamente.' });
  }
  if (['ECONNREFUSED', 'ER_BAD_DB_ERROR', 'ER_ACCESS_DENIED_ERROR'].includes(error.code)) {
    return res.status(503).json({ error: 'La base de datos no está disponible. Revisa la configuración del servidor.' });
  }
  if (error.code === 'LOT_CODE_LOCK_TIMEOUT') {
    return res.status(503).json({ error: 'Hay muchos registros simultáneos. Inténtalo de nuevo.' });
  }
  return res.status(500).json({ error: 'Error interno del servidor.' });
});

export default app;
