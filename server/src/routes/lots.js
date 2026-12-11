import { Router } from 'express';
import { deleteChatFiles } from '../chatStorage.js';
import { requireAuth, requireRole } from '../auth.js';
import { pool } from '../database.js';
import { asyncRoute, isDatabaseId, isDate, isText, mapLot } from '../utils.js';

const router = Router();
const lotQuery = `SELECT l.*, u.usuario AS encargado_username
  FROM lotes l LEFT JOIN usuarios u ON u.id=l.encargado_id`;

async function withWorkers(rows, executor = pool) {
  if (!rows.length) return [];
  const ids = rows.map(row => Number(row.id));
  const placeholders = ids.map(() => '?').join(',');
  const [assignments] = await executor.execute(
    `SELECT lt.lote_id, u.id, u.usuario AS username
     FROM lote_trabajadores lt JOIN usuarios u ON u.id=lt.usuario_id
     WHERE lt.lote_id IN (${placeholders}) ORDER BY u.usuario`,
    ids,
  );
  const workersByLot = new Map(ids.map(id => [id, []]));
  for (const worker of assignments) {
    workersByLot.get(Number(worker.lote_id)).push({
      id: Number(worker.id),
      username: worker.username,
    });
  }
  return rows.map(row => ({
    ...mapLot(row),
    assignedWorkers: workersByLot.get(Number(row.id)),
    assignedWorkerIds: workersByLot.get(Number(row.id)).map(worker => worker.id),
  }));
}

async function validWorkerIds(assignedUserId, assignedWorkerIds) {
  if (!Number.isSafeInteger(assignedUserId) || assignedUserId < 1) return null;
  if (!Array.isArray(assignedWorkerIds)
    || assignedWorkerIds.some(id => !Number.isSafeInteger(id) || id < 1)
    || new Set(assignedWorkerIds).size !== assignedWorkerIds.length) return null;
  const ids = [...new Set([assignedUserId, ...assignedWorkerIds])];
  const placeholders = ids.map(() => '?').join(',');
  const [workers] = await pool.execute(
    `SELECT id, usuario FROM usuarios WHERE rol='trabajador' AND id IN (${placeholders})`,
    ids,
  );
  return workers.length === ids.length ? { ids, workers } : null;
}

router.get('/', requireAuth, asyncRoute(async (req, res) => {
  const [rows] = ['admin', 'gerente'].includes(req.user.role)
    ? await pool.query(`${lotQuery} ORDER BY l.id DESC`)
    : await pool.execute(
      `${lotQuery}
       WHERE l.encargado_id=? OR EXISTS (
         SELECT 1 FROM lote_trabajadores lt
         WHERE lt.lote_id=l.id AND lt.usuario_id=?
       ) ORDER BY l.id DESC`,
      [req.user.id, req.user.id],
    );
  res.json(await withWorkers(rows));
}));

router.post('/', requireAuth, requireRole('admin', 'gerente'), asyncRoute(async (req, res) => {
  const {
    receivedDate,
    quantity = null,
    model = '',
    assignedUserId,
    assignedWorkerIds = [],
  } = req.body || {};
  const normalizedModel = typeof model === 'string' && model.trim() ? model.trim() : null;
  const normalizedQuantity = quantity === '' || quantity === null ? null : quantity;
  if (!isDate(receivedDate)) return res.status(400).json({ error: 'Fecha de ingreso no válida.' });
  if (normalizedModel !== null && !isText(normalizedModel, 120)) {
    return res.status(400).json({ error: 'El modelo no puede superar 120 caracteres.' });
  }
  if (normalizedQuantity !== null
    && (!Number.isInteger(normalizedQuantity) || normalizedQuantity < 1 || normalizedQuantity > 1000000)) {
    return res.status(400).json({ error: 'Cantidad no válida.' });
  }
  const assignment = await validWorkerIds(assignedUserId, assignedWorkerIds);
  if (!assignment) return res.status(400).json({ error: 'Selecciona un encargado y trabajadores válidos.' });
  const lead = assignment.workers.find(worker => Number(worker.id) === assignedUserId);

  const connection = await pool.getConnection();
  let lockAcquired = false;
  try {
    const [lockResult] = await connection.query('SELECT GET_LOCK(?, 10) AS acquired', ['costura_lot_code']);
    lockAcquired = lockResult[0]?.acquired === 1;
    if (!lockAcquired) {
      const error = new Error('No se pudo reservar un código de lote.');
      error.code = 'LOT_CODE_LOCK_TIMEOUT';
      throw error;
    }
    await connection.beginTransaction();
    const [latest] = await connection.query(
      "SELECT codigo FROM lotes WHERE codigo REGEXP '^[0-9]+$' ORDER BY CAST(codigo AS UNSIGNED) DESC LIMIT 1",
    );
    const code = String(Math.max(18, Number(latest[0]?.codigo || 18)) + 1).padStart(3, '0');
    const status = normalizedModel && normalizedQuantity !== null ? 'En proceso' : 'Pendiente';
    const [result] = await connection.execute(
      `INSERT INTO lotes(codigo,modelo,cantidad,intermediario,encargado_id,cantidad_terminada,fecha_ingreso,estado)
       VALUES(?,?,?,NULL,?,0,?,?)`,
      [code, normalizedModel, normalizedQuantity, assignedUserId, receivedDate, status],
    );
    for (const userId of assignment.ids) {
      await connection.execute(
        'INSERT INTO lote_trabajadores(lote_id,usuario_id) VALUES(?,?)',
        [result.insertId, userId],
      );
    }
    await connection.execute(
      'INSERT INTO historial_lotes(lote_id,codigo_lote,accion,detalles) VALUES(?,?,?,?)',
      [
        result.insertId,
        code,
        'Lote creado',
        `Creado por ${req.user.username}. Estado inicial: ${status}; encargado: ${lead.usuario}; trabajadores asignados: ${assignment.workers.map(worker => worker.usuario).join(', ')}`,
      ],
    );
    const [created] = await connection.execute(`${lotQuery} WHERE l.id=?`, [result.insertId]);
    const createdLots = await withWorkers(created, connection);
    await connection.commit();
    res.status(201).json(createdLots[0]);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    try {
      if (lockAcquired) await connection.query('SELECT RELEASE_LOCK(?)', ['costura_lot_code']);
    } finally {
      connection.release();
    }
  }
}));

router.patch('/:id/assignee', requireAuth, requireRole('admin'), asyncRoute(async (req, res) => {
  const { id } = req.params;
  const { assignedUserId, assignedWorkerIds = [] } = req.body || {};
  if (!isDatabaseId(id)) return res.status(400).json({ error: 'Identificador de lote no válido.' });
  const assignment = await validWorkerIds(assignedUserId, assignedWorkerIds);
  if (!assignment) return res.status(400).json({ error: 'Selecciona un encargado y trabajadores válidos.' });
  const lead = assignment.workers.find(worker => Number(worker.id) === assignedUserId);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute('SELECT * FROM lotes WHERE id=? FOR UPDATE', [id]);
    const lot = rows[0];
    if (!lot) {
      await connection.rollback();
      return res.status(404).json({ error: 'Lote no encontrado.' });
    }
    if (lot.estado === 'Terminado' || lot.estado === 'Entregado') {
      await connection.rollback();
      return res.status(409).json({ error: 'Un lote terminado no se puede modificar.' });
    }
    await connection.execute(
      `UPDATE lotes SET encargado_id=?,
       estado=IF(estado='Pendiente' AND modelo IS NOT NULL AND cantidad IS NOT NULL,'En proceso',estado)
       WHERE id=?`,
      [assignedUserId, id],
    );
    const [currentAssignments] = await connection.execute(
      'SELECT usuario_id FROM lote_trabajadores WHERE lote_id=?',
      [id],
    );
    const currentIds = currentAssignments.map(row => Number(row.usuario_id)).sort((a, b) => a - b);
    const nextIds = [...assignment.ids].sort((a, b) => a - b);
    if (JSON.stringify(currentIds) !== JSON.stringify(nextIds)) {
      await connection.execute('DELETE FROM lote_trabajadores WHERE lote_id=?', [id]);
      for (const userId of nextIds) {
        await connection.execute(
          'INSERT INTO lote_trabajadores(lote_id,usuario_id) VALUES(?,?)',
          [id, userId],
        );
      }
      await connection.execute(
        'INSERT INTO historial_lotes(lote_id,codigo_lote,accion,detalles) VALUES(?,?,?,?)',
        [
          lot.id,
          lot.codigo,
          'Equipo asignado',
          `Encargado: ${lead.usuario}; trabajadores: ${assignment.workers.map(worker => worker.usuario).join(', ')}`,
        ],
      );
    }
    const [updated] = await connection.execute(`${lotQuery} WHERE l.id=?`, [id]);
    const updatedLots = await withWorkers(updated, connection);
    await connection.commit();
    res.json(updatedLots[0]);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

router.delete('/:id', requireAuth, requireRole('admin', 'gerente'), asyncRoute(async (req, res) => {
  const { id } = req.params;
  if (!isDatabaseId(id)) return res.status(400).json({ error: 'Identificador de lote no válido.' });
  const connection = await pool.getConnection();
  let chatFiles = [];
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute('SELECT codigo FROM lotes WHERE id=? FOR UPDATE', [id]);
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'El lote ya no existe.' });
    }
    const code = rows[0].codigo;
    const [chatRows] = await connection.execute(
      'SELECT archivo_path FROM chat_mensajes WHERE lote_id=? AND archivo_path IS NOT NULL',
      [id],
    );
    chatFiles = chatRows.map(row => row.archivo_path);
    await connection.execute('DELETE FROM alertas WHERE lote_id=?', [id]);
    await connection.execute(
      'INSERT INTO historial_lotes(lote_id,codigo_lote,accion,detalles) VALUES(NULL,?,?,?)',
      [code, 'Lote eliminado', `Eliminado por ${req.user.username}`],
    );
    await connection.execute('DELETE FROM lotes WHERE id=?', [id]);
    await connection.commit();
    try {
      await deleteChatFiles(chatFiles);
    } catch (error) {
      console.error(`No se pudieron limpiar todos los archivos del chat del lote #${code}:`, error);
    }
    res.json({ id: Number(id), code, deleted: true });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

router.patch('/:id/details', requireAuth, asyncRoute(async (req, res) => {
  const { id } = req.params;
  const { model, quantity } = req.body || {};
  if (!isDatabaseId(id)) return res.status(400).json({ error: 'Identificador de lote no válido.' });
  if (model !== undefined && !isText(model, 120)) {
    return res.status(400).json({ error: 'Ingresa un modelo de hasta 120 caracteres.' });
  }
  if (quantity !== undefined && (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000000)) {
    return res.status(400).json({ error: 'Ingresa una cantidad válida.' });
  }
  if (model === undefined && quantity === undefined) {
    return res.status(400).json({ error: 'Completa al menos un dato pendiente.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      'SELECT * FROM lotes WHERE id=? FOR UPDATE',
      [id],
    );
    const lot = rows[0];
    const [assigned] = lot && req.user.role === 'trabajador'
      ? await connection.execute(
        'SELECT 1 FROM lote_trabajadores WHERE lote_id=? AND usuario_id=?',
        [id, req.user.id],
      )
      : [[{ allowed: req.user.role === 'admin' || req.user.role === 'gerente' }]];
    if (!lot || !assigned.length || assigned[0].allowed === false) {
      await connection.rollback();
      return res.status(404).json({ error: 'Lote no encontrado.' });
    }
    if (lot.estado !== 'Pendiente') {
      await connection.rollback();
      return res.status(409).json({ error: 'Solo se pueden completar los datos de un lote pendiente.' });
    }
    if ((model !== undefined && lot.modelo !== null && model.trim() !== lot.modelo)
      || (quantity !== undefined && lot.cantidad !== null && quantity !== Number(lot.cantidad))) {
      await connection.rollback();
      return res.status(409).json({ error: 'Los datos ya registrados no se pueden modificar.' });
    }

    const nextModel = lot.modelo ?? (model === undefined ? null : model.trim());
    const nextQuantity = lot.cantidad === null ? (quantity ?? null) : Number(lot.cantidad);
    const nextStatus = nextModel && nextQuantity !== null ? 'En proceso' : 'Pendiente';
    await connection.execute(
      'UPDATE lotes SET modelo=?,cantidad=?,estado=? WHERE id=?',
      [nextModel, nextQuantity, nextStatus, id],
    );
    if (nextModel !== lot.modelo || nextQuantity !== (lot.cantidad === null ? null : Number(lot.cantidad))) {
      await connection.execute(
        'INSERT INTO historial_lotes(lote_id,codigo_lote,accion,detalles) VALUES(?,?,?,?)',
        [lot.id, lot.codigo, 'Datos pendientes completados', `Estado: ${nextStatus}`],
      );
    }
    const [updated] = await connection.execute(`${lotQuery} WHERE l.id=?`, [id]);
    const updatedLots = await withWorkers(updated, connection);
    await connection.commit();
    res.json(updatedLots[0]);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

router.post('/:id/complete', requireAuth, requireRole('trabajador', 'gerente'), asyncRoute(async (req, res) => {
  const { id } = req.params;
  const completedQuantity = req.body?.completedQuantity;
  if (!isDatabaseId(id)) return res.status(400).json({ error: 'Identificador de lote no válido.' });
  if (!Number.isSafeInteger(completedQuantity) || completedQuantity < 0 || completedQuantity > 4294967295) {
    return res.status(400).json({ error: 'Ingresa el número de prendas terminadas.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute('SELECT * FROM lotes WHERE id=? FOR UPDATE', [id]);
    const lot = rows[0];
    const [assigned] = lot && req.user.role === 'gerente'
      ? [[{ allowed: true }]]
      : lot
      ? await connection.execute(
        'SELECT 1 FROM lote_trabajadores WHERE lote_id=? AND usuario_id=?',
        [id, req.user.id],
      )
      : [[]];
    if (!lot || !assigned.length || assigned[0].allowed === false) {
      await connection.rollback();
      return res.status(404).json({ error: 'Lote no encontrado.' });
    }
    if (lot.estado !== 'En proceso') {
      await connection.rollback();
      return res.status(409).json({ error: 'El lote no está listo para confirmarse como terminado.' });
    }
    await connection.execute(
      "UPDATE lotes SET cantidad_terminada=?,estado='Terminado' WHERE id=?",
      [completedQuantity, id],
    );
    await connection.execute(
      'INSERT INTO historial_lotes(lote_id,codigo_lote,accion,detalles) VALUES(?,?,?,?)',
      [lot.id, lot.codigo, 'Lote terminado', `${completedQuantity} prendas registradas como terminadas`],
    );
    const [updated] = await connection.execute(`${lotQuery} WHERE l.id=?`, [id]);
    const updatedLots = await withWorkers(updated, connection);
    await connection.commit();
    res.json(updatedLots[0]);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

export default router;
