import { NO_HISTORY, type CustomerStats } from "@tr/shared";

/**
 * Rental history for the colour rules (section 4.4). There are no rentals before
 * Phase 4, so everyone is a new customer. Phase 4 fills this in from the rentals table.
 */
export async function customerStats(_shopId: number, ids: number[]): Promise<Map<number, CustomerStats>> {
  return new Map(ids.map((id) => [id, NO_HISTORY]));
}
