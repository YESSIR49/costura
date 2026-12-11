import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import bcrypt from 'bcryptjs';
import { pool } from './database.js';
import { asyncRoute } from './utils.js';

const scrypt = promisify(scryptCallback);
const sessionLifetimeHours = 8;
const bcryptHashPattern = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
export const sessionCookieName = 'costura_session';

export function hashSessionToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function normalizeRole(role) {
  const normalized = String(role || '').trim().toLocaleLowerCase('es');
  if (['admin', 'administrador', 'administrator'].includes(normalized)) return 'admin';
  if (['gerente', 'manager'].includes(normalized)) return 'gerente';
  if (['trabajador', 'worker'].includes(normalized)) return 'trabajador';
  return normalized;
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derivedKey = await scrypt(password, salt, 64);
  return `${salt}:${derivedKey.toString('hex')}`;
}

export function needsPasswordRehash(storedHash) {
  return bcryptHashPattern.test(String(storedHash));
}

export async function verifyPassword(password, storedHash) {
  const encodedHash = String(storedHash);
  if (needsPasswordRehash(encodedHash)) return bcrypt.compare(password, encodedHash);

  const [salt, expectedHex] = encodedHash.split(':');
  if (!salt || !/^[\da-f]{128}$/i.test(expectedHex || '')) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = await scrypt(password, salt, expected.length);
  return timingSafeEqual(expected, actual);
}

function cookieOptions(secure) {
  return {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/',
    maxAge: sessionLifetimeHours * 60 * 60 * 1000,
  };
}

export function readSessionToken(req) {
  const cookieHeader = req.headers.cookie || '';
  const entry = cookieHeader.split(';').map(value => value.trim())
    .find(value => value.startsWith(`${sessionCookieName}=`));
  return entry ? entry.slice(sessionCookieName.length + 1) : '';
}

export const requireAuth = asyncRoute(async (req, res, next) => {
  const token = readSessionToken(req);
  if (!token) return res.status(401).json({ error: 'Inicia sesión para continuar.' });
  const [rows] = await pool.execute(
    `SELECT u.id, u.usuario, u.rol
     FROM sesiones s JOIN usuarios u ON u.id=s.usuario_id
     WHERE s.token_hash=? AND s.expira_en > CURRENT_TIMESTAMP`,
    [hashSessionToken(token)],
  );
  if (!rows.length) return res.status(401).json({ error: 'La sesión venció. Inicia sesión nuevamente.' });
  req.user = {
    id: Number(rows[0].id),
    username: rows[0].usuario,
    role: normalizeRole(rows[0].rol),
  };
  next();
});

export function requireRole(...roles) {
  const allowedRoles = roles.map(normalizeRole);
  return (req, res, next) => {
    if (!allowedRoles.includes(normalizeRole(req.user?.role))) {
      return res.status(403).json({
        error: `La cuenta tiene rol "${req.user?.role || 'desconocido'}"; se requiere uno de estos roles: ${allowedRoles.join(', ')}.`,
      });
    }
    next();
  };
}

export function setSessionCookie(res, token, secure) {
  res.cookie(sessionCookieName, token, cookieOptions(secure));
}

export function clearSessionCookie(res, secure) {
  res.clearCookie(sessionCookieName, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/',
  });
}

export async function createSession(userId) {
  const token = randomBytes(32).toString('base64url');
  await pool.query('DELETE FROM sesiones WHERE expira_en <= CURRENT_TIMESTAMP');
  await pool.execute(
    `INSERT INTO sesiones(token_hash, usuario_id, expira_en)
     VALUES(?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? HOUR))`,
    [hashSessionToken(token), userId, sessionLifetimeHours],
  );
  return token;
}
