import { GRACE_DAYS } from "./roles";
import { addDays } from "./dates";

export type AccessState = "full" | "grace" | "view_only" | "blocked";

/**
 * Shop access (section 6): full until access_until, then GRACE_DAYS of full
 * access, then view only. A blocked shop has no access at all.
 */
export function accessState(
  shop: { accessUntil: string; blockedAt: string | null },
  today: string,
): AccessState {
  if (shop.blockedAt) return "blocked";
  if (today <= shop.accessUntil) return "full";
  if (today <= addDays(shop.accessUntil, GRACE_DAYS)) return "grace";
  return "view_only";
}
