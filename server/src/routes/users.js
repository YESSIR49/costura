import { Router } from 'express';
import { hashPassword, requireAuth, requireRole } from '../auth.js';
import { pool } from '../database.js';
import { asyncRoute, isDatabaseId, isText } from '../utils.js';

const router = Router();
router.use(requireAuth);

router.get('/', asyncRoute(async (req, res) => {
  const [rows] = req.user.role === 'trabajador'
    ? await pool.execute(
      "SELECT id, usuario AS username, rol AS role FROM usuarios WHERE rol='trabajador' AND id<>? ORDER BY usuario",
      [req.user.id],
    )
    : await pool.execute(
      "SELECT id, usuario AS username, rol AS role FROM usuarios WHERE rol IN ('trabajador','gerente') AND id<>? ORDER BY usuario",
      [req.user.id],
    );
  res.json(rows.map(row => ({ ...row, id: Number(row.id) })));
}));

router.post('/', requireRole('admin', 'gerente'), asyncRoute(async (req, res) => {
  const { username, password, confirmPassword } = req.body || {};
  if (!isText(username, 60) || !/^[\p{L}\p{N}_.-]+$/u.test(username.trim())) {
    return res.status(400).json({ error: 'El usuario solo puede contener letras, números, punto, guion y guion bajo.' });
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    return res.status(400).json({ error: 'La contraseña debe tener entre 12 y 128 caracteres.' });
  }
  if (typeof confirmPassword !== 'string' || password !== confirmPassword) {
    return res.status(400).json({ error: 'La contraseña y su confirmación no coinciden.' });
  }

  const [result] = await pool.execute(
    'INSERT INTO usuarios(usuario,password_hash,rol) VALUES(?,?,?)',
    [username.trim(), await hashPassword(password), 'trabajador'],
  );
  res.status(201).json({
    id: Number(result.insertId),
    username: username.trim(),
    role: 'trabajador',
  });
}));

router.patch('/:id/role', requireRole('admin', 'gerente'), asyncRoute(async (req, res) => {
  const { role } = req.body || {};
  if (!isDatabaseId(req.params.id)) {
    return res.status(400).json({ error: 'El identificador del usuario no es válido.' });
  }
  if (!['trabajador', 'gerente'].includes(role)) {
    return res.status(400).json({ error: 'Solo se puede asignar el rol de trabajador o gerente.' });
  }

  const [targetRows] = await pool.execute(
    'SELECT rol FROM usuarios WHERE id=?',
    [req.params.id],
  );
  if (!targetRows.length) return res.status(404).json({ error: 'No se encontró ese usuario.' });
  if (!['trabajador', 'gerente'].includes(targetRows[0].rol)) {
    return res.status(409).json({ error: 'Las cuentas administradoras no se pueden modificar.' });
  }
  if (req.user.role === 'gerente' && role === 'gerente' && targetRows[0].rol === 'gerente') {
    return res.status(409).json({ error: 'Un gerente no puede modificar el rol de otro gerente.' });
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

router.delete('/:id', requireRole('admin', 'gerente'), asyncRoute(async (req, res) => {
  if (!isDatabaseId(req.params.id)) {
    return res.status(400).json({ error: 'El identificador del usuario no es válido.' });
  }

  const [targetRows] = await pool.execute(
    'SELECT rol FROM usuarios WHERE id=?',
    [req.params.id],
  );
  if (!targetRows.length) return res.status(404).json({ error: 'No se encontró ese usuario.' });
  if (!['trabajador', 'gerente'].includes(targetRows[0].rol)) {
    return res.status(409).json({ error: 'Las cuentas administradoras no se pueden eliminar.' });
  }
  if (req.user.role === 'gerente' && targetRows[0].rol !== 'trabajador') {
    return res.status(403).json({ error: 'Un gerente solo puede eliminar trabajadores.' });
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
