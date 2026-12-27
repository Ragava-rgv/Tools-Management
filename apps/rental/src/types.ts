export type UnitState = "available" | "held" | "on_rent" | "repair" | "lost";
export type Unit = { id: number; code: string; state: UnitState; purchasePricePaise?: number | null };
export type Tool = {
  id: number; name: string; brand: string | null; category: string; description: string | null; art: string;
  ratePaise: number; usualDepositPaise: number; lowStock: number; hasPhoto: boolean; lowStockNow: boolean;
  counts: Record<UnitState | "total", number>; units: Unit[];
  /** Only sent to the shop admin. */
  repairCostPaise?: number;
};
export type Colour = "green" | "yellow" | "red";
export type CustomerRow = {
  id: number; name: string; mobile: string; idType: string; idMasked: string; hasFront: boolean; hasBack: boolean;
  colour: Colour; colourLabel: string; colourWhy: string;
};
export type CustomerFull = CustomerRow & {
  altMobile: string | null; address: string; workSite: string | null; referencePerson: string | null; note: string | null;
  colourAuto: Colour; overridden: boolean; createdAt: string;
};
export const STATE_LABEL: Record<UnitState, string> = { available: "Available", held: "Held", on_rent: "On rent", repair: "In repair", lost: "Lost" };
