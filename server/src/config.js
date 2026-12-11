import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';

// Load the project-root file regardless of which npm workspace starts the server.
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(projectRoot, '.env') });

const isProduction = process.env.NODE_ENV === 'production';
const databaseHost = isProduction ? required('DB_HOST') : process.env.DB_HOST || '127.0.0.1';

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Falta la variable de entorno obligatoria ${name}.`);
  }
  return value;
}

function positiveInteger(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} debe ser un entero positivo.`);
  }
  return value;
}

const databaseUser = isProduction ? required('DB_USER') : process.env.DB_USER || 'root';
if (isProduction && databaseUser.toLowerCase() === 'root') {
  throw new Error('No se permite DB_USER=root en producción. Configura un usuario MySQL dedicado.');
}

function databaseSslCa() {
  const value = process.env.DB_SSL_CA?.trim();
  if (!value) {
    if (isProduction && !databaseHost.endsWith('.railway.internal')) {
      throw new Error('Configura DB_SSL_CA con el certificado CA de MySQL para producción.');
    }
    return null;
  }
  if (value.includes('-----BEGIN CERTIFICATE-----')) return value;

  const certificatePath = path.isAbsolute(value) ? value : path.resolve(projectRoot, value);
  try {
    return readFileSync(certificatePath, 'utf8');
  } catch (error) {
    throw new Error(`No se pudo leer el certificado indicado en DB_SSL_CA: ${error.message}`);
  }
}

export const config = Object.freeze({
  host: process.env.HOST || (isProduction ? '0.0.0.0' : '127.0.0.1'),
  port: positiveInteger('PORT', 3001),
  isProduction,
  database: Object.freeze({
    host: databaseHost,
    port: positiveInteger('DB_PORT', 3306),
    user: databaseUser,
    password: isProduction ? required('DB_PASSWORD') : process.env.DB_PASSWORD || '',
    name: isProduction ? required('DB_NAME') : process.env.DB_NAME || 'costura',
    sslCa: databaseSslCa(),
    connectionLimit: positiveInteger('DB_CONNECTION_LIMIT', 10),
  }),
});
