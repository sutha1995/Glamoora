import * as SecureStore from 'expo-secure-store';

/**
 * Encrypted native session storage for Supabase Auth.
 *
 * SecureStore values are limited to ~2048 bytes, while a Supabase session JWT
 * can exceed that, so values are split into UTF-8-safe chunks (~1920 bytes max
 * each) and reassembled on read.
 */
const CHUNK_CODE_POINTS = 480;
const countKey = (key: string) => `${key}.n`;
const chunkKey = (key: string, index: number) => `${key}.c${index}`;

async function readCount(key: string): Promise<number> {
  const raw = await SecureStore.getItemAsync(countKey(key));
  const n = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const count = await readCount(key);
    if (count === 0) return SecureStore.getItemAsync(key);
    const parts: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const part = await SecureStore.getItemAsync(chunkKey(key, i));
      if (part == null) return null;
      parts.push(part);
    }
    return parts.join('');
  },

  async setItem(key: string, value: string): Promise<void> {
    const previous = await readCount(key);
    const codePoints = Array.from(value);
    const chunks: string[] = [];
    for (let i = 0; i < codePoints.length; i += CHUNK_CODE_POINTS) {
      chunks.push(codePoints.slice(i, i + CHUNK_CODE_POINTS).join(''));
    }
    if (!chunks.length) chunks.push('');

    for (let i = 0; i < chunks.length; i += 1) {
      await SecureStore.setItemAsync(chunkKey(key, i), chunks[i]);
    }
    await SecureStore.setItemAsync(countKey(key), String(chunks.length));

    for (let i = chunks.length; i < previous; i += 1) {
      await SecureStore.deleteItemAsync(chunkKey(key, i));
    }
  },

  async removeItem(key: string): Promise<void> {
    const previous = await readCount(key);
    for (let i = 0; i < previous; i += 1) {
      await SecureStore.deleteItemAsync(chunkKey(key, i));
    }
    await SecureStore.deleteItemAsync(countKey(key));
    await SecureStore.deleteItemAsync(key);
  },
};
