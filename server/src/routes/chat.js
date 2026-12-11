import { randomUUID } from 'node:crypto';
import multer from 'multer';
import path from 'node:path';
import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { chatUploadDirectory, ensureChatUploadDirectory, deleteChatFiles } from '../chatStorage.js';
import { pool } from '../database.js';
import { asyncRoute, isDatabaseId } from '../utils.js';

const router = Router();
const maxUploadSize = 12 * 1024 * 1024;
const allowedMediaTypes = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/heic',
  'image/heif',
  'audio/aac',
  'audio/3gpp',
  'audio/amr',
  'audio/flac',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'audio/x-m4a',
  'audio/x-wav',
]);
const messageQuery = `SELECT m.id,m.lote_id,m.usuario_id,m.texto,m.archivo_path,m.archivo_nombre,m.archivo_tipo,m.creado_en,m.edited_at,m.deleted_at,
    u.usuario AS username,l.codigo AS codigo_lote
  FROM chat_mensajes m
  JOIN usuarios u ON u.id=m.usuario_id
  JOIN lotes l ON l.id=m.lote_id`;

const upload = multer({
  storage: multer.diskStorage({
    destination(_req, _file, callback) {
      ensureChatUploadDirectory().then(
        () => callback(null, chatUploadDirectory),
        callback,
      );
    },
    filename(_req, _file, callback) {
      callback(null, randomUUID());
    },
  }),
  limits: { fileSize: maxUploadSize, files: 1 },
  fileFilter(_req, file, callback) {
    const rawMediaType = file.mimetype.split(';', 1)[0].trim().toLowerCase();
    const mediaType = ['image/jpg', 'image/pjpeg'].includes(rawMediaType)
      ? 'image/jpeg'
      : rawMediaType;
    if (!allowedMediaTypes.has(mediaType)) {
      const error = new Error('Adjunta una imagen JPEG, PNG, WebP o un archivo de audio compatible.');
      error.code = 'CHAT_MEDIA_TYPE';
      callback(error);
      return;
    }
    file.mimetype = mediaType;
    callback(null, true);
  },
});

function handleUpload(req, res, next) {
  upload.single('attachment')(req, res, error => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'El archivo no puede superar los 12 MB.' });
    }
    if (error.code === 'CHAT_MEDIA_TYPE' || error instanceof multer.MulterError) {
      return res.status(400).json({ error: error.message });
    }
    next(error);
  });
}

async function findAccessibleLot(lotId, user) {
  const [rows] = ['admin', 'gerente'].includes(user.role)
    ? await pool.execute('SELECT id,codigo FROM lotes WHERE id=?', [lotId])
    : await pool.execute(
      `SELECT l.id,l.codigo FROM lotes l
       WHERE l.id=? AND (
         l.encargado_id=? OR EXISTS (
           SELECT 1 FROM lote_trabajadores lt
           WHERE lt.lote_id=l.id AND lt.usuario_id=?
         )
       )`,
      [lotId, user.id, user.id],
    );
  return rows[0] || null;
}

function mapMessage(row) {
  return {
    id: Number(row.id),
    lotId: Number(row.lote_id),
    lotCode: row.codigo_lote,
    userId: Number(row.usuario_id),
    username: row.username,
    text: row.texto || '',
    fileName: row.archivo_nombre,
    mediaType: row.archivo_tipo,
    mediaUrl: row.archivo_path ? `/api/chat/messages/${row.id}/media` : null,
    createdAt: row.creado_en,
    editedAt: row.edited_at,
    deletedAt: row.deleted_at,
  };
}

async function findMessage(id) {
  const [rows] = await pool.execute(
    `${messageQuery} WHERE m.id=?`,
    [id],
  );
  return rows[0] || null;
}

async function markMessagesDeleted(rows) {
  let deletedCount = 0;
  for (const row of rows) {
    const [result] = await pool.execute(
      `UPDATE chat_mensajes SET texto=NULL,archivo_path=NULL,archivo_nombre=NULL,
       archivo_tipo=NULL,deleted_at=NOW() WHERE id=? AND deleted_at IS NULL`,
      [row.id],
    );
    if (!result.affectedRows) continue;
    deletedCount += Number(result.affectedRows);
    if (row.archivo_path) {
      try {
        await deleteChatFiles([row.archivo_path]);
      } catch (error) {
        console.error(`No se pudo eliminar el archivo del mensaje ${row.id}:`, error);
      }
    }
  }
  return deletedCount;
}

router.use(requireAuth);

router.get('/', asyncRoute(async (req, res) => {
  const lotId = req.query.lotId;
  let query = messageQuery;
  let parameters = [];
  if (lotId !== undefined && lotId !== '') {
    if (!isDatabaseId(lotId)) return res.status(400).json({ error: 'Identificador de lote no válido.' });
    const lot = await findAccessibleLot(lotId, req.user);
    if (!lot) return res.status(404).json({ error: 'Lote no encontrado.' });
    query += ' WHERE m.lote_id=?';
    parameters = [lotId];
  } else if (!['admin', 'gerente'].includes(req.user.role)) {
    query += ` WHERE l.encargado_id=? OR EXISTS (
      SELECT 1 FROM lote_trabajadores lt
      WHERE lt.lote_id=l.id AND lt.usuario_id=?
    )`;
    parameters = [req.user.id, req.user.id];
  }
  const [rows] = await pool.execute(`${query} ORDER BY m.id DESC LIMIT 300`, parameters);
  const unreadMessageIds = rows
    .filter(row => Number(row.usuario_id) !== req.user.id)
    .map(row => Number(row.id));
  if (unreadMessageIds.length) {
    const values = unreadMessageIds.map(() => '(?,?)').join(',');
    const readParameters = unreadMessageIds.flatMap(messageId => [messageId, req.user.id]);
    await pool.execute(
      `INSERT IGNORE INTO chat_lecturas(mensaje_id,usuario_id) VALUES ${values}`,
      readParameters,
    );
  }
  res.json(rows.reverse().map(mapMessage));
}));

router.get('/unread', asyncRoute(async (req, res) => {
  const [rows] = ['admin', 'gerente'].includes(req.user.role)
    ? await pool.execute(
      `SELECT m.lote_id,l.codigo AS codigo_lote,COUNT(*) AS unread_count
       FROM chat_mensajes m JOIN lotes l ON l.id=m.lote_id
       LEFT JOIN chat_lecturas cl ON cl.mensaje_id=m.id AND cl.usuario_id=?
       WHERE m.usuario_id<>? AND m.deleted_at IS NULL AND cl.mensaje_id IS NULL
       GROUP BY m.lote_id,l.codigo`,
      [req.user.id, req.user.id],
    )
    : await pool.execute(
      `SELECT m.lote_id,l.codigo AS codigo_lote,COUNT(*) AS unread_count
       FROM chat_mensajes m JOIN lotes l ON l.id=m.lote_id
       LEFT JOIN chat_lecturas cl ON cl.mensaje_id=m.id AND cl.usuario_id=?
       WHERE m.usuario_id<>? AND m.deleted_at IS NULL AND cl.mensaje_id IS NULL AND (
         l.encargado_id=? OR EXISTS (
           SELECT 1 FROM lote_trabajadores lt
           WHERE lt.lote_id=l.id AND lt.usuario_id=?
         )
       )
       GROUP BY m.lote_id,l.codigo`,
      [req.user.id, req.user.id, req.user.id, req.user.id],
    );
  const lots = rows.map(row => ({
    lotId: Number(row.lote_id),
    lotCode: row.codigo_lote,
    count: Number(row.unread_count),
  }));
  res.json({ total: lots.reduce((sum, lot) => sum + lot.count, 0), lots });
}));

router.post('/:lotId/messages', asyncRoute(async (req, res, next) => {
  const { lotId } = req.params;
  if (!isDatabaseId(lotId)) return res.status(400).json({ error: 'Identificador de lote no válido.' });
  const lot = await findAccessibleLot(lotId, req.user);
  if (!lot) return res.status(404).json({ error: 'Lote no encontrado.' });
  next();
}), handleUpload, asyncRoute(async (req, res) => {
  const { lotId } = req.params;
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (text.length > 2000) {
    if (req.file) await deleteChatFiles([req.file.filename]);
    return res.status(400).json({ error: 'El mensaje no puede superar los 2000 caracteres.' });
  }
  if (!text && !req.file) {
    return res.status(400).json({ error: 'Escribe un mensaje o adjunta una foto o audio.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      `INSERT INTO chat_mensajes(lote_id,usuario_id,texto,archivo_path,archivo_nombre,archivo_tipo,expires_at)
       VALUES(?,?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 30 DAY))`,
      [
        lotId,
        req.user.id,
        text || null,
        req.file?.filename || null,
        req.file ? path.basename(req.file.originalname).slice(0, 255) : null,
        req.file?.mimetype || null,
      ],
    );
    const [rows] = await connection.execute(`${messageQuery} WHERE m.id=?`, [result.insertId]);
    const row = rows[0];
    await connection.commit();
    res.status(201).json(mapMessage({ ...row, archivo_path: req.file?.filename }));
  } catch (error) {
    await connection.rollback();
    if (req.file) {
      try {
        await deleteChatFiles([req.file.filename]);
      } catch (cleanupError) {
        console.error('No se pudo limpiar un archivo de chat tras un error de guardado:', cleanupError);
      }
    }
    throw error;
  } finally {
    connection.release();
  }
}));

router.get('/messages/:id/media', asyncRoute(async (req, res, next) => {
  const { id } = req.params;
  if (!isDatabaseId(id)) return res.status(400).json({ error: 'Identificador de mensaje no válido.' });
  const [rows] = await pool.execute(
    `SELECT m.archivo_path,m.archivo_tipo,l.id AS lote_id
     FROM chat_mensajes m JOIN lotes l ON l.id=m.lote_id WHERE m.id=?`,
    [id],
  );
  const message = rows[0];
  if (!message?.archivo_path) return res.status(404).json({ error: 'Archivo no encontrado.' });
  if (!/^[\da-f-]{36}$/i.test(message.archivo_path)) {
    return res.status(404).json({ error: 'Archivo no encontrado.' });
  }
  if (!await findAccessibleLot(message.lote_id, req.user)) {
    return res.status(404).json({ error: 'Archivo no encontrado.' });
  }
  res.sendFile(
    path.join(chatUploadDirectory, message.archivo_path),
    {
      headers: {
        'Content-Type': message.archivo_tipo,
        'X-Content-Type-Options': 'nosniff',
      },
    },
    error => {
      if (error) next(error);
    },
  );
}));

router.patch('/messages/:id', asyncRoute(async (req, res) => {
  const { id } = req.params;
  if (!isDatabaseId(id)) return res.status(400).json({ error: 'Identificador de mensaje no válido.' });
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) return res.status(400).json({ error: 'El mensaje editado no puede estar vacío.' });
  if (text.length > 2000) return res.status(400).json({ error: 'El mensaje no puede superar los 2000 caracteres.' });

  const message = await findMessage(id);
  if (!message) return res.status(404).json({ error: 'Mensaje no encontrado.' });
  if (message.deleted_at) return res.status(409).json({ error: 'No puedes editar un mensaje eliminado.' });
  if (req.user.role !== 'trabajador') {
    return res.status(403).json({ error: 'Solo los trabajadores pueden editar sus mensajes.' });
  }
  if (Number(message.usuario_id) !== req.user.id) {
    return res.status(403).json({ error: 'Solo puedes editar tus propios mensajes.' });
  }
  if (!await findAccessibleLot(message.lote_id, req.user)) {
    return res.status(404).json({ error: 'Mensaje no encontrado.' });
  }

  await pool.execute(
    'UPDATE chat_mensajes SET texto=?,edited_at=NOW() WHERE id=? AND deleted_at IS NULL',
    [text, id],
  );
  const updated = await findMessage(id);
  res.json(mapMessage(updated));
}));

router.delete('/messages', asyncRoute(async (req, res) => {
  if (!['admin', 'gerente'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Solo un administrador o gerente puede vaciar el chat.' });
  }
  const [rows] = await pool.execute(
    'SELECT id,archivo_path FROM chat_mensajes WHERE deleted_at IS NULL',
  );
  const deletedCount = await markMessagesDeleted(rows);
  res.json({ deletedCount });
}));

router.delete('/:lotId/messages', asyncRoute(async (req, res) => {
  if (!['admin', 'gerente'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Solo un administrador o gerente puede vaciar el chat.' });
  }
  const { lotId } = req.params;
  if (!isDatabaseId(lotId)) return res.status(400).json({ error: 'Identificador de lote no válido.' });
  if (!await findAccessibleLot(lotId, req.user)) return res.status(404).json({ error: 'Lote no encontrado.' });
  const [rows] = await pool.execute(
    'SELECT id,archivo_path FROM chat_mensajes WHERE lote_id=? AND deleted_at IS NULL',
    [lotId],
  );
  const deletedCount = await markMessagesDeleted(rows);
  res.json({ deletedCount });
}));

router.delete('/messages/:id', asyncRoute(async (req, res) => {
  const { id } = req.params;
  if (!isDatabaseId(id)) return res.status(400).json({ error: 'Identificador de mensaje no válido.' });
  const message = await findMessage(id);
  if (!message) return res.status(404).json({ error: 'Mensaje no encontrado.' });
  if (message.deleted_at) return res.status(409).json({ error: 'El mensaje ya fue eliminado.' });
  const canDelete = ['admin', 'gerente'].includes(req.user.role)
    || Number(message.usuario_id) === req.user.id;
  if (!canDelete) return res.status(403).json({ error: 'No puedes eliminar este mensaje.' });
  if (!await findAccessibleLot(message.lote_id, req.user)) {
    return res.status(404).json({ error: 'Mensaje no encontrado.' });
  }

  const deletedCount = await markMessagesDeleted([message]);
  res.json({ deletedCount });
}));

export default router;
