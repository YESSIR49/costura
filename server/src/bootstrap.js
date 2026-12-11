import { hashPassword } from './auth.js';
import { pool } from './database.js';

function requiredCredential(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Configura ${name} para crear las cuentas iniciales.`);
  return value;
}

export async function ensureInitialAccounts() {
  const connection = await pool.getConnection();
  let lockAcquired = false;
  let transactionStarted = false;
  try {
    const [lockResult] = await connection.query('SELECT GET_LOCK(?, 10) AS acquired', ['costura_initial_users']);
    lockAcquired = lockResult[0]?.acquired === 1;
    if (!lockAcquired) throw new Error('No se pudo reservar la inicialización de cuentas.');
    const [existing] = await connection.query('SELECT COUNT(*) AS total FROM usuarios');
    if (Number(existing[0].total) > 0) return;

    const adminUsername = requiredCredential('INITIAL_ADMIN_USERNAME');
    const adminPassword = requiredCredential('INITIAL_ADMIN_PASSWORD');
    const workerUsername = requiredCredential('INITIAL_WORKER_USERNAME');
    const workerPassword = requiredCredential('INITIAL_WORKER_PASSWORD');
    if (adminPassword.length < 12 || workerPassword.length < 12) {
      throw new Error('Las contraseñas iniciales deben tener al menos 12 caracteres.');
    }
    if (adminPassword.length > 128 || workerPassword.length > 128) {
      throw new Error('Las contraseñas iniciales no pueden superar 128 caracteres.');
    }
    if (adminUsername.toLowerCase() === workerUsername.toLowerCase()) {
      throw new Error('Las cuentas iniciales deben tener nombres de usuario diferentes.');
    }
    if (!/^[\p{L}\p{N}_.-]+$/u.test(adminUsername) || !/^[\p{L}\p{N}_.-]+$/u.test(workerUsername)) {
      throw new Error('Los usuarios iniciales solo pueden contener letras, números, punto, guion y guion bajo.');
    }

    await connection.beginTransaction();
    transactionStarted = true;
    await connection.execute(
      'INSERT INTO usuarios(usuario,password_hash,rol) VALUES(?,?,?), (?,?,?)',
      [
        adminUsername, await hashPassword(adminPassword), 'admin',
        workerUsername, await hashPassword(workerPassword), 'trabajador',
      ],
    );
    await connection.commit();
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    throw error;
  } finally {
    try {
      if (lockAcquired) await connection.query('SELECT RELEASE_LOCK(?)', ['costura_initial_users']);
    } finally {
      connection.release();
    }
  }
}
