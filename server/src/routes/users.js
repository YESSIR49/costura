import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { pool } from '../database.js';
import { asyncRoute, isDatabaseId } from '../utils.js';

const router = Router();
router.use(requireAuth);

router.get('/', requireRole('admin', 'gerente'), asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    "SELECT id, usuario AS username, rol AS role FROM usuarios WHERE rol IN ('trabajador','gerente') ORDER BY usuario",
  );
  res.json(rows.map(row => ({ ...row, id: Number(row.id) })));
}));

router.patch('/:id/role', requireRole('admin'), asyncRoute(async (req, res) => {
  const { role } = req.body || {};
  if (!isDatabaseId(req.params.id)) {
    return res.status(400).json({ error: 'El identificador del usuario no es válido.' });
  }
  if (!['trabajador', 'gerente'].includes(role)) {
    return res.status(400).json({ error: 'Solo se puede asignar el rol de trabajador o gerente.' });
  }

  const [result] = await pool.execute(
    "UPDATE usuarios SET rol=? WHERE id=? AND rol IN ('trabajador','gerente')",
    [role, req.params.id],
  );
  if (!result.affectedRows) {
    const [rows] = await pool.execute('SELECT rol FROM usuarios WHERE id=?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'No se encontró ese usuario.' });
    if (['trabajador', 'gerente'].includes(rows[0].rol)) {
      return res.json({ id: Number(req.params.id), role: rows[0].rol });
    }
    return res.status(409).json({ error: 'El rol de las cuentas administradoras solo se puede cambiar directamente en la base de datos.' });
  }

  res.json({ id: Number(req.params.id), role });
}));

router.delete('/:id', requireRole('admin'), asyncRoute(async (req, res) => {
  if (!isDatabaseId(req.params.id)) {
    return res.status(400).json({ error: 'El identificador del usuario no es válido.' });
  }

  const [result] = await pool.execute(
    "DELETE FROM usuarios WHERE id=? AND rol IN ('trabajador','gerente')",
    [req.params.id],
  );
  if (!result.affectedRows) {
    const [rows] = await pool.execute('SELECT rol FROM usuarios WHERE id=?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'No se encontró ese usuario.' });
    return res.status(409).json({ error: 'Las cuentas administradoras solo se pueden eliminar directamente en la base de datos.' });
  }
  res.json({ ok: true });
}));

export default router;
