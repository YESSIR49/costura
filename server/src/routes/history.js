import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { pool } from '../database.js';
import { asyncRoute, mapHistory } from '../utils.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'gerente'));

router.get('/', asyncRoute(async (_req, res) => {
  const [rows] = await pool.query('SELECT * FROM historial_lotes ORDER BY creado_en DESC LIMIT 100');
  res.json(rows.map(mapHistory));
}));

export default router;
