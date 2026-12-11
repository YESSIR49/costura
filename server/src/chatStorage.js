import { mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
export const chatUploadDirectory = process.env.CHAT_UPLOAD_DIR
  ? path.resolve(process.env.CHAT_UPLOAD_DIR)
  : path.resolve(currentDirectory, '../uploads/chat');

export async function ensureChatUploadDirectory() {
  await mkdir(chatUploadDirectory, { recursive: true });
}

export async function deleteChatFiles(fileNames) {
  await Promise.all(fileNames.map(async fileName => {
    if (!/^[\da-f-]{36}$/i.test(fileName)) {
      throw new Error('Se encontró una ruta de archivo de chat no válida.');
    }
    try {
      await unlink(path.join(chatUploadDirectory, fileName));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }));
}
