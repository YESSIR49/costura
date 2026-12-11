import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import {
  hashPassword,
  hashSessionToken,
  needsPasswordRehash,
  normalizeRole,
  verifyPassword,
} from './auth.js';

test('password hashes verify the original password without storing it', async () => {
  const password = 'una-clave-segura-para-pruebas';
  const passwordHash = await hashPassword(password);

  assert.notEqual(passwordHash, password);
  assert.equal(await verifyPassword(password, passwordHash), true);
  assert.equal(await verifyPassword('otra-clave', passwordHash), false);
});

test('session tokens are stored as one-way hashes', () => {
  const token = 'test-session-token';
  const hash = hashSessionToken(token);

  assert.notEqual(hash, token);
  assert.equal(hashSessionToken(token), hash);
  assert.equal(hash.length, 64);
});

test('malformed password hashes are rejected', async () => {
  assert.equal(await verifyPassword('password', 'not-a-hash'), false);
});

test('bcrypt passwords verify and are marked for migration to scrypt', async () => {
  const password = 'legacy-password-for-tests';
  const bcryptHash = await bcrypt.hash(password, 4);

  assert.equal(await verifyPassword(password, bcryptHash), true);
  assert.equal(await verifyPassword('wrong-password', bcryptHash), false);
  assert.equal(needsPasswordRehash(bcryptHash), true);
  assert.equal(needsPasswordRehash(await hashPassword(password)), false);
  assert.equal(await verifyPassword(password, 'plaintext-password'), false);
});

test('administrator role labels are normalized before authorization checks', () => {
  assert.equal(normalizeRole('admin'), 'admin');
  assert.equal(normalizeRole('Administrador'), 'admin');
  assert.equal(normalizeRole('ADMINISTRADOR'), 'admin');
  assert.equal(normalizeRole('trabajador'), 'trabajador');
  assert.equal(normalizeRole('Gerente'), 'gerente');
  assert.equal(normalizeRole('MANAGER'), 'gerente');
});
