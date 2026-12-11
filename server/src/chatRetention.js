import { deleteChatFiles } from './chatStorage.js';
import { pool } from './database.js';

const retentionBatchSize = 100;

export async function deleteExpiredChatMessages() {
  let deletedCount = 0;
  while (true) {
    const [rows] = await pool.execute(
      `SELECT id,archivo_path FROM chat_mensajes
       WHERE expires_at IS NOT NULL AND expires_at<=NOW()
       ORDER BY expires_at,id LIMIT ?`,
      [retentionBatchSize],
    );
    if (!rows.length) break;

    for (const row of rows) {
      if (row.archivo_path) {
        await deleteChatFiles([row.archivo_path]);
      }
      const [result] = await pool.execute(
        'DELETE FROM chat_mensajes WHERE id=? AND expires_at<=NOW()',
        [row.id],
      );
      deletedCount += Number(result.affectedRows);
    }
  }
  return deletedCount;
}

export function startChatRetention() {
  const timer = setInterval(() => {
    deleteExpiredChatMessages().catch(error => {
      console.error('No se pudo limpiar el historial antiguo del chat:', error);
    });
  }, 6 * 60 * 60 * 1000);
  timer.unref();
}
