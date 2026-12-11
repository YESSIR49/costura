import mysql from 'mysql2/promise';
import { config } from './config.js';

export const pool = mysql.createPool({
  host: config.database.host,
  port: config.database.port,
  user: config.database.user,
  password: config.database.password,
  database: config.database.name,
  ssl: config.database.sslCa
    ? { ca: config.database.sslCa, rejectUnauthorized: true }
    : undefined,
  connectionLimit: config.database.connectionLimit,
  waitForConnections: true,
  dateStrings: true,
  enableKeepAlive: true,
});

export async function verifyDatabase() {
  const [rows] = await pool.query('SELECT DATABASE() AS db');
  if (rows[0]?.db !== config.database.name) {
    throw new Error(`La conexión apunta a ${rows[0]?.db || 'ninguna base'} en vez de ${config.database.name}.`);
  }
}

async function hasColumn(table, column) {
  const [rows] = await pool.execute(
    `SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME=?`,
    [config.database.name, table, column],
  );
  return rows.length > 0;
}

async function hasIndex(table, index) {
  const [rows] = await pool.execute(
    `SELECT 1 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND INDEX_NAME=?`,
    [config.database.name, table, index],
  );
  return rows.length > 0;
}

export async function ensureWorkflowSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      usuario VARCHAR(60) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      rol ENUM('admin','gerente','trabajador') NOT NULL DEFAULT 'trabajador',
      creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_usuarios_usuario (usuario)
    ) ENGINE=InnoDB
  `);
  await pool.query(
    "ALTER TABLE usuarios MODIFY rol ENUM('admin','gerente','trabajador') NOT NULL DEFAULT 'trabajador'",
  );
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sesiones (
      token_hash CHAR(64) NOT NULL,
      usuario_id BIGINT UNSIGNED NOT NULL,
      expira_en DATETIME NOT NULL,
      creada_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (token_hash),
      KEY idx_sesiones_expira (expira_en),
      CONSTRAINT fk_sesiones_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
        ON UPDATE CASCADE ON DELETE CASCADE
    ) ENGINE=InnoDB
  `);
  if (!await hasColumn('lotes', 'encargado_id')) {
    await pool.query('ALTER TABLE lotes ADD COLUMN encargado_id BIGINT UNSIGNED NULL AFTER intermediario');
  }
  if (!await hasColumn('lotes', 'cantidad_terminada')) {
    await pool.query('ALTER TABLE lotes ADD COLUMN cantidad_terminada INT UNSIGNED NULL AFTER encargado_id');
  }
  await pool.query('ALTER TABLE lotes MODIFY modelo VARCHAR(120) NULL');
  await pool.query('ALTER TABLE lotes MODIFY cantidad INT UNSIGNED NULL');
  await pool.query('ALTER TABLE lotes MODIFY intermediario VARCHAR(120) NULL');
  const [constraints] = await pool.execute(
    `SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA=? AND TABLE_NAME='lotes' AND CONSTRAINT_NAME='fk_lotes_encargado'`,
    [config.database.name],
  );
  if (!constraints.length) {
    await pool.query(`
      ALTER TABLE lotes ADD CONSTRAINT fk_lotes_encargado FOREIGN KEY (encargado_id)
      REFERENCES usuarios(id) ON UPDATE CASCADE ON DELETE SET NULL
    `);
  }
  await pool.query(`
    CREATE TABLE IF NOT EXISTS lote_trabajadores (
      lote_id BIGINT UNSIGNED NOT NULL,
      usuario_id BIGINT UNSIGNED NOT NULL,
      asignado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (lote_id, usuario_id),
      KEY idx_lote_trabajadores_usuario (usuario_id),
      CONSTRAINT fk_lote_trabajadores_lote FOREIGN KEY (lote_id) REFERENCES lotes(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
      CONSTRAINT fk_lote_trabajadores_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
        ON UPDATE CASCADE ON DELETE CASCADE
    ) ENGINE=InnoDB
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_mensajes (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      lote_id BIGINT UNSIGNED NOT NULL,
      usuario_id BIGINT UNSIGNED NOT NULL,
      texto VARCHAR(2000) NULL,
      archivo_path CHAR(36) NULL,
      archivo_nombre VARCHAR(255) NULL,
      archivo_tipo VARCHAR(100) NULL,
      creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NULL,
      edited_at DATETIME NULL,
      deleted_at DATETIME NULL,
      PRIMARY KEY (id),
      KEY idx_chat_lote_id (lote_id, id),
      KEY idx_chat_mensajes_deleted (deleted_at),
      CONSTRAINT fk_chat_lote FOREIGN KEY (lote_id) REFERENCES lotes(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
      CONSTRAINT fk_chat_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
        ON UPDATE CASCADE ON DELETE CASCADE
    ) ENGINE=InnoDB
  `);
  if (!await hasColumn('chat_mensajes', 'expires_at')) {
    await pool.query('ALTER TABLE chat_mensajes ADD COLUMN expires_at DATETIME NULL AFTER creado_en');
  }
  if (!await hasIndex('chat_mensajes', 'idx_chat_mensajes_expira')) {
    await pool.query('ALTER TABLE chat_mensajes ADD INDEX idx_chat_mensajes_expira (expires_at)');
  }
  if (!await hasColumn('chat_mensajes', 'edited_at')) {
    await pool.query('ALTER TABLE chat_mensajes ADD COLUMN edited_at DATETIME NULL AFTER expires_at');
  }
  if (!await hasColumn('chat_mensajes', 'deleted_at')) {
    await pool.query('ALTER TABLE chat_mensajes ADD COLUMN deleted_at DATETIME NULL AFTER edited_at');
  }
  if (!await hasIndex('chat_mensajes', 'idx_chat_mensajes_deleted')) {
    await pool.query('ALTER TABLE chat_mensajes ADD INDEX idx_chat_mensajes_deleted (deleted_at)');
  }
  await pool.query(
    'UPDATE chat_mensajes SET expires_at=DATE_ADD(creado_en, INTERVAL 30 DAY) WHERE expires_at IS NULL',
  );
  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_lecturas (
      mensaje_id BIGINT UNSIGNED NOT NULL,
      usuario_id BIGINT UNSIGNED NOT NULL,
      leido_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (mensaje_id, usuario_id),
      KEY idx_chat_lecturas_usuario (usuario_id),
      CONSTRAINT fk_chat_lecturas_mensaje FOREIGN KEY (mensaje_id) REFERENCES chat_mensajes(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
      CONSTRAINT fk_chat_lecturas_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
        ON UPDATE CASCADE ON DELETE CASCADE
    ) ENGINE=InnoDB
  `);
  await pool.query(`
    INSERT IGNORE INTO lote_trabajadores(lote_id,usuario_id)
    SELECT id,encargado_id FROM lotes WHERE encargado_id IS NOT NULL
  `);
  await pool.query(
    "UPDATE lotes SET cantidad_terminada=cantidad WHERE estado IN ('Terminado','Entregado') AND cantidad_terminada IS NULL",
  );
  await pool.query("UPDATE alertas SET prioridad='Alta' WHERE prioridad <> 'Alta'");
  await pool.query(
    "ALTER TABLE alertas MODIFY prioridad ENUM('Baja','Media','Alta') NOT NULL DEFAULT 'Alta'",
  );
}
