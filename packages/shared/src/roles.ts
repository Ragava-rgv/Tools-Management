export const ROLES = ["owner", "admin", "user"] as const;
export type Role = (typeof ROLES)[number];

/** Default plan limits (section 3). */
export const DEFAULT_USER_LIMIT = 3; // 1 admin + 2 shop users
export const DEFAULT_DEVICE_LIMIT = 2;
export const TRIAL_DAYS = 14;
export const GRACE_DAYS = 5;
