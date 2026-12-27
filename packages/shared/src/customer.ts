export type Colour = "green" | "yellow" | "red";
export const COLOUR_LABEL: Record<Colour, string> = { green: "Good", yellow: "OK", red: "Not good" };

export type CustomerStats = {
  /** Returns that were late, including rentals that are overdue now. Waiting or rejected requests do not count. */
  lateReturns: number;
  lostTools: number;
  damagedTools: number;
  /** Paise still owed. */
  moneyDuePaise: number;
  completedRentals: number;
};
export const NO_HISTORY: CustomerStats = { lateReturns: 0, lostTools: 0, damagedTools: 0, moneyDuePaise: 0, completedRentals: 0 };

/** Section 4.4, checked in this order. */
export function autoColour(s: CustomerStats): Colour {
  if (s.lateReturns >= 3 || s.lostTools > 0 || s.moneyDuePaise > 0) return "red";
  if (s.lateReturns >= 1 || s.damagedTools > 0 || s.completedRentals === 0) return "yellow";
  return "green";
}

export function customerColour(s: CustomerStats, override?: { colour: Colour | null; reason: string | null }) {
  const auto = autoColour(s);
  if (override?.colour) return { colour: override.colour, auto, why: `Set by admin: ${override.reason ?? ""}`.trim() };
  const parts = [
    s.lateReturns && `${s.lateReturns} late return${s.lateReturns === 1 ? "" : "s"}`,
    s.lostTools && `${s.lostTools} lost tool${s.lostTools === 1 ? "" : "s"}`,
    s.damagedTools && `${s.damagedTools} damaged tool${s.damagedTools === 1 ? "" : "s"}`,
    s.moneyDuePaise && "money due",
  ].filter(Boolean);
  return { colour: auto, auto, why: parts.join(", ") || (s.completedRentals ? "Returns on time" : "New customer") };
}
