import type { Role } from "@tr/shared";

export type Env = {
  DB: D1Database;
  PHOTOS: R2Bucket;
  /** Secret used to encrypt the owner's authenticator secret. Set with `wrangler secret put`. */
  TOTP_ENC_KEY: string;
};

export type Auth = {
  userId: number;
  role: Role;
  /** Taken only from the session, never from the request. */
  shopId: number | null;
  name: string;
  sessionId: number;
  viaCookie: boolean;
};

export type AppEnv = { Bindings: Env; Variables: { auth: Auth } };
