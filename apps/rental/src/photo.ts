/** Shrinks a photo on the device before upload: longest side 1200 px, 100 KB or less while text stays readable. */
export const MAX_SIDE = 1200;
export const TARGET_BYTES = 100 * 1024;

const toBlob = (c: HTMLCanvasElement, q: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("no blob"))), "image/jpeg", q));

export async function shrinkPhoto(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  let scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  let best: Blob | null = null;
  for (let round = 0; round < 6; round++) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    const x = c.getContext("2d")!;
    x.fillStyle = "#fff";
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [0.82, 0.72, 0.62, 0.52, 0.42]) {
      best = await toBlob(c, q);
      if (best.size <= TARGET_BYTES) return best;
    }
    scale *= 0.85; // still too big: make it a little smaller and try again
  }
  bmp.close();
  return best!;
}
export const kb = (b: Blob) => `${Math.max(1, Math.round(b.size / 1024))} KB`;
