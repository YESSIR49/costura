import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { pool } from '../database.js';
import { asyncRoute, isDatabaseId, isText, mapAlert } from '../utils.js';

const router = Router();
router.use(requireAuth);
const alertQuery = `SELECT a.*, l.codigo AS codigo_lote, l.modelo AS modelo_lote
  FROM alertas a LEFT JOIN lotes l ON l.id=a.lote_id`;

router.get('/', asyncRoute(async (req, res) => {
  const [rows] = ['admin', 'gerente'].includes(req.user.role)
    ? await pool.query(
      `${alertQuery} ORDER BY a.creada_en DESC`,
    )
    : await pool.execute(
      `${alertQuery}
       WHERE a.lote_id IS NULL OR (
         l.id IS NOT NULL AND (l.encargado_id=? OR EXISTS (
           SELECT 1 FROM lote_trabajadores lt
           WHERE lt.lote_id=l.id AND lt.usuario_id=?
         ))
       )
       ORDER BY a.creada_en DESC`,
      [req.user.id, req.user.id],
    );
  res.json(rows.map(mapAlert));
}));

router.post('/', requireRole('admin', 'gerente'), asyncRoute(async (req, res) => {
  const { title, description = '', lotId = null } = req.body || {};
  if (!isText(title, 140)) {
    return res.status(400).json({ error: 'El título es obligatorio (máximo 140 caracteres).' });
  }
  if (typeof description !== 'string' || description.length > 1000) {
    return res.status(400).json({ error: 'La descripción no puede superar los 1000 caracteres.' });
  }
  if (lotId !== null && (!Number.isSafeInteger(lotId) || lotId < 1)) {
    return res.status(400).json({ error: 'Identificador de lote no válido.' });
  }
  if (lotId !== null) {
    const [lot] = await pool.execute('SELECT id FROM lotes WHERE id=?', [lotId]);
    if (!lot.length) return res.status(400).json({ error: 'El lote asociado no existe.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      'INSERT INTO alertas(titulo,descripcion,prioridad,fecha_recordatorio,lote_id,resuelta) VALUES(?,?,?,NULL,?,0)',
      [title.trim(), description, 'Alta', lotId],
    );
    const [rows] = await connection.execute(`${alertQuery} WHERE a.id=?`, [result.insertId]);
    await connection.execute(
      "INSERT INTO historial_lotes(lote_id,codigo_lote,accion,detalles) VALUES(NULL,'—','Alerta creada',?)",
      [`Creada por ${req.user.username}: ${title.trim()}`],
    );
    await connection.commit();
    res.status(201).json(mapAlert(rows[0]));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

router.delete('/:id', requireRole('admin', 'gerente'), asyncRoute(async (req, res) => {
  const { id } = req.params;
  if (!isDatabaseId(id)) return res.status(400).json({ error: 'Identificador de alerta no válido.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [alerts] = await connection.execute('SELECT titulo FROM alertas WHERE id=? FOR UPDATE', [id]);
    if (!alerts.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'Alerta no encontrada.' });
    }
    await connection.execute('DELETE FROM alertas WHERE id=?', [id]);
    await connection.execute(
      "INSERT INTO historial_lotes(lote_id,codigo_lote,accion,detalles) VALUES(NULL,'—','Alerta eliminada',?)",
      [`Eliminada por ${req.user.username}: ${alerts[0].titulo}`],
    );
    await connection.commit();
    res.json({ deleted: true });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

export default router;
