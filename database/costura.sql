-- Base de datos para el sistema Costura (MySQL 8 / MariaDB compatible)
-- Importar este archivo desde phpMyAdmin de WampServer.
CREATE DATABASE IF NOT EXISTS costura
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
USE costura;

CREATE TABLE IF NOT EXISTS usuarios (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  usuario VARCHAR(60) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  rol ENUM('admin','gerente','trabajador') NOT NULL DEFAULT 'trabajador',
  creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_usuarios_usuario (usuario)
) ENGINE=InnoDB;

ALTER TABLE usuarios MODIFY rol ENUM('admin','gerente','trabajador') NOT NULL DEFAULT 'trabajador';

CREATE TABLE IF NOT EXISTS sesiones (
  token_hash CHAR(64) NOT NULL,
  usuario_id BIGINT UNSIGNED NOT NULL,
  expira_en DATETIME NOT NULL,
  creada_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (token_hash),
  KEY idx_sesiones_expira (expira_en),
  CONSTRAINT fk_sesiones_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS lotes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  codigo VARCHAR(20) NOT NULL,
  modelo VARCHAR(120) NULL,
  cantidad INT UNSIGNED NULL,
  intermediario VARCHAR(120) NULL,
  encargado_id BIGINT UNSIGNED NULL,
  cantidad_terminada INT UNSIGNED NULL,
  fecha_ingreso DATE NOT NULL,
  estado ENUM('Pendiente','En proceso','Terminado','Entregado') NOT NULL DEFAULT 'Pendiente',
  creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lotes_codigo (codigo),
  KEY idx_lotes_estado (estado),
  KEY idx_lotes_fecha_ingreso (fecha_ingreso),
  KEY idx_lotes_encargado (encargado_id),
  CONSTRAINT fk_lotes_encargado FOREIGN KEY (encargado_id) REFERENCES usuarios(id)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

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
) ENGINE=InnoDB;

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
  KEY idx_chat_mensajes_expira (expires_at),
  KEY idx_chat_mensajes_deleted (deleted_at),
  CONSTRAINT fk_chat_lote FOREIGN KEY (lote_id) REFERENCES lotes(id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_chat_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB;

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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS alertas (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  titulo VARCHAR(140) NOT NULL,
  descripcion TEXT NULL,
  prioridad ENUM('Baja','Media','Alta') NOT NULL DEFAULT 'Alta',
  fecha_recordatorio DATE NULL,
  lote_id BIGINT UNSIGNED NULL,
  resuelta TINYINT(1) NOT NULL DEFAULT 0,
  creada_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_alertas_resuelta_fecha (resuelta, fecha_recordatorio),
  KEY idx_alertas_lote (lote_id),
  CONSTRAINT fk_alertas_lote FOREIGN KEY (lote_id) REFERENCES lotes(id)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS historial_lotes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  lote_id BIGINT UNSIGNED NULL,
  codigo_lote VARCHAR(20) NOT NULL,
  accion VARCHAR(80) NOT NULL,
  detalles VARCHAR(500) NOT NULL DEFAULT '',
  creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_historial_lote (lote_id),
  KEY idx_historial_fecha (creado_en),
  CONSTRAINT fk_historial_lote FOREIGN KEY (lote_id) REFERENCES lotes(id)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;
