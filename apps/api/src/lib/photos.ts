import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../types";

/** The app shrinks photos to about 100 KB. The server accepts a little more, and only real JPEG files. */
export const MAX_PHOTO_BYTES = 250 * 1024;

export async function readJpeg(c: Context<AppEnv>): Promise<ArrayBuffer> {
  const declared = Number(c.req.header("content-length") ?? 0);
  if (declared > MAX_PHOTO_BYTES) throw new HTTPException(413, { message: "photo_too_large" });
  const buf = await c.req.arrayBuffer();
  if (buf.byteLength > MAX_PHOTO_BYTES) throw new HTTPException(413, { message: "photo_too_large" });
  const b = new Uint8Array(buf);
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) throw new HTTPException(415, { message: "photo_not_jpeg" });
  return buf;
}

export const photoResponse = (obj: R2ObjectBody) =>
  new Response(obj.body, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "private, no-store",
      "content-disposition": "inline",
      "x-content-type-options": "nosniff",
    },
  });
