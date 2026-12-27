import { GRACE_DAYS } from "./roles";
import { addDays } from "./dates";

export type AccessState = "full" | "grace" | "view_only" | "blocked";

/**
 * Shop access (section 6): full until access_until, then `graceDays` of full
 * access, then view only. A blocked shop has no access at all.
 */
export function accessState(
  shop: { accessUntil: string; blockedAt: string | null },
  today: string,
  graceDays: number = GRACE_DAYS,
): AccessState {
  if (shop.blockedAt) return "blocked";
  if (today <= shop.accessUntil) return "full";
  if (today <= addDays(shop.accessUntil, graceDays)) return "grace";
  return "view_only";
}

export type ShopStatus = "trial" | "active" | "soon" | "grace" | "view" | "blocked";

/** The status label used in the owner panel. "soon" means 7 days or less are left. */
export function shopStatus(
  shop: { accessUntil: string; blockedAt: string | null; isTrial: boolean },
  today: string,
  graceDays: number = GRACE_DAYS,
): ShopStatus {
  const a = accessState(shop, today, graceDays);
  if (a === "blocked") return "blocked";
  if (a === "view_only") return "view";
  if (a === "grace") return "grace";
  if (shop.isTrial) return "trial";
  return shop.accessUntil <= addDays(today, 7) ? "soon" : "active";
}
