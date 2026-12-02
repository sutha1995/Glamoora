/**
 * Shared image-upload helper.
 *
 * Phone photos are 3–12 MP; JPEG compression alone cannot bring a data URI
 * under the app's 600k-char per-image cap, so every upload is resized to a
 * capped dimension and recompressed before it reaches the store.
 */
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

export type PickResult =
  | { ok: true; uri: string }
  | { ok: false; reason: 'denied' | 'cancelled' | 'error' };

export async function pickCompressedImage(opts?: {
  /** Square crop sheet (profile photo). */
  square?: boolean;
  /** Cap on the longest edge in px (default 1024). */
  maxDim?: number;
}): Promise<PickResult> {
  try {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return { ok: false, reason: 'denied' };
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: !!opts?.square,
      ...(opts?.square ? { aspect: [1, 1] as [number, number] } : {}),
      exif: false,
    });
    if (res.canceled || !res.assets.length) return { ok: false, reason: 'cancelled' };
    const asset = res.assets[0];
    const maxDim = opts?.maxDim ?? 1024;
    const w = asset.width || 0;
    const h = asset.height || 0;
    const actions: ImageManipulator.Action[] = [];
    if (w && h && Math.max(w, h) > maxDim) {
      actions.push(w >= h ? { resize: { width: maxDim } } : { resize: { height: maxDim } });
    }
    const out = await ImageManipulator.manipulateAsync(asset.uri, actions, {
      compress: 0.7,
      format: ImageManipulator.SaveFormat.JPEG,
      base64: true,
    });
    if (!out.base64) return { ok: false, reason: 'error' };
    return { ok: true, uri: `data:image/jpeg;base64,${out.base64}` };
  } catch {
    return { ok: false, reason: 'error' };
  }
}
