import { Router } from 'express';
import { config } from '../config.js';
import {
  clearSessionCookie,
  createSession,
  hashSessionToken,
  hashPassword,
  needsPasswordRehash,
  normalizeRole,
  readSessionToken,
  requireAuth,
  setSessionCookie,
  verifyPassword,
} from '../auth.js';
import { pool } from '../database.js';
import { asyncRoute, isText } from '../utils.js';

const router = Router();
const failedLogins = new Map();
const registrationAttempts = new Map();
const maximumLoginFailures = 8;
const loginWindowMs = 15 * 60 * 1000;
const maximumRegistrationAttempts = 5;
const dummyPasswordHash = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

function loginAttemptState(ip) {
  const now = Date.now();
  if (failedLogins.size > 1000) {
    for (const [address, attempt] of failedLogins) {
      if (now - attempt.startedAt >= loginWindowMs) failedLogins.delete(address);
    }
  }
  let state = failedLogins.get(ip);
  if (!state || now - state.startedAt >= loginWindowMs) {
    state = { failures: 0, startedAt: now };
    failedLogins.set(ip, state);
  }
  return state;
}

function allowRegistration(ip) {
  const now = Date.now();
  if (registrationAttempts.size > 1000) {
    for (const [address, attempt] of registrationAttempts) {
      if (now - attempt.startedAt >= loginWindowMs) registrationAttempts.delete(address);
    }
  }
  let state = registrationAttempts.get(ip);
  if (!state || now - state.startedAt >= loginWindowMs) {
    state = { attempts: 0, startedAt: now };
    registrationAttempts.set(ip, state);
  }
  if (state.attempts >= maximumRegistrationAttempts) return false;
  state.attempts += 1;
  return true;
}

router.post('/register', asyncRoute(async (req, res) => {
  if (!allowRegistration(req.ip)) {
    return res.status(429).json({ error: 'Demasiados intentos de registro. Espera 15 minutos e inténtalo nuevamente.' });
  }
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

router.post('/login', asyncRoute(async (req, res) => {
  const { username, password } = req.body || {};
  if (!isText(username, 60) || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Ingresa el usuario y la contraseña.' });
  }
  if (password.length > 128) return res.status(400).json({ error: 'La contraseña no puede superar 128 caracteres.' });
  const state = loginAttemptState(req.ip);
  if (state.failures >= maximumLoginFailures) {
    return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos e inténtalo nuevamente.' });
  }
  const [rows] = await pool.execute(
    'SELECT id, usuario, rol, password_hash FROM usuarios WHERE usuario=?',
    [username.trim()],
  );
  const storedHash = rows[0]?.password_hash || dummyPasswordHash;
  const valid = await verifyPassword(password, storedHash);
  if (!rows.length || !valid) {
    state.failures += 1;
    res.setHeader('Cache-Control', 'no-store');
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
  }

  if (needsPasswordRehash(storedHash)) {
    await pool.execute(
      'UPDATE usuarios SET password_hash=? WHERE id=? AND password_hash=?',
      [await hashPassword(password), rows[0].id, storedHash],
    );
  }

  failedLogins.delete(req.ip);
  const token = await createSession(rows[0].id);
  setSessionCookie(res, token, config.isProduction);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    id: Number(rows[0].id),
    username: rows[0].usuario,
    role: normalizeRole(rows[0].rol),
  });
}));

router.post('/password', requireAuth, asyncRoute(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 128) {
    return res.status(400).json({ error: 'Ingresa tu contraseña actual.' });
  }
  if (typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 128) {
    return res.status(400).json({ error: 'La nueva contraseña debe tener entre 12 y 128 caracteres.' });
  }
  if (currentPassword === newPassword) {
    return res.status(400).json({ error: 'La nueva contraseña debe ser diferente a la actual.' });
  }

  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [rows] = await connection.execute(
      'SELECT password_hash FROM usuarios WHERE id=? FOR UPDATE',
      [req.user.id],
    );
    if (!rows.length || !await verifyPassword(currentPassword, rows[0].password_hash)) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(400).json({ error: 'La contraseña actual es incorrecta.' });
    }

    await connection.execute(
      'UPDATE usuarios SET password_hash=? WHERE id=?',
      [await hashPassword(newPassword), req.user.id],
    );
    await connection.execute(
      'DELETE FROM sesiones WHERE usuario_id=? AND token_hash<>?',
      [req.user.id, hashSessionToken(readSessionToken(req))],
    );
    await connection.commit();
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  res.json({ ok: true });
}));

router.post('/logout', requireAuth, asyncRoute(async (req, res) => {
  const token = readSessionToken(req);
  if (token) {
    await pool.execute('DELETE FROM sesiones WHERE token_hash=?', [hashSessionToken(token)]);
  }
  clearSessionCookie(res, config.isProduction);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true });
}));

router.get('/me', requireAuth, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(req.user);
});

export default router;
