// Photos, made lighter in the page before they are sent. Drawn again, they also lose where they were taken (EXIF).
import { LIMITS } from '../../shared/task.ts';
import { tx } from './lang.ts';

/** From the finest to the lightest: the longest side, and the JPEG quality. */
const TRIES = [
  [1600, 0.8],
  [1280, 0.7],
  [1024, 0.6],
] as const;
/** The size a photo is made to fit, when it can. */
const TARGET = 400_000;
export async function shrink(file: Blob): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error(tx('photo.unreadable'));
  });
  const c = document.createElement('canvas');
  let best: Blob | null = null;
  for (const [side, quality] of TRIES) {
    const scale = Math.min(1, side / Math.max(img.width, img.height));
    c.width = Math.max(1, Math.round(img.width * scale));
    c.height = Math.max(1, Math.round(img.height * scale));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', quality));
    if (b && (!best || b.size < best.size)) best = b;
    if (best && best.size <= TARGET) break;
  }
  img.close();
  if (!best || best.size > LIMITS.photoBytes) throw new Error(tx('photo.tooBig'));
  return best;
}
