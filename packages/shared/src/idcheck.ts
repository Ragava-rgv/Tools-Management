// Verhoeff check digit (used by Aadhaar). Catches typing mistakes.
const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
] as const;
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
] as const;
const INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9] as const;

export function verhoeffValid(digits: string): boolean {
  let c = 0;
  [...digits].reverse().forEach((ch, i) => {
    c = D[c]![P[i % 8]![Number(ch)]!]!;
  });
  return c === 0;
}
/** Check digit to append to `digits`. Used by tests and sample data. */
export function verhoeffCheckDigit(digits: string): number {
  let c = 0;
  [...digits].reverse().forEach((ch, i) => {
    c = D[c]![P[(i + 1) % 8]![Number(ch)]!]!;
  });
  return INV[c]!;
}

export const ID_TYPES = ["Aadhaar", "Voter ID"] as const;
export type IdType = (typeof ID_TYPES)[number];

/** Aadhaar: digits only. Voter ID: upper case, no spaces. */
export function normalizeId(type: IdType, raw: string): string {
  return type === "Aadhaar" ? raw.replace(/\D/g, "") : raw.replace(/[\s-]/g, "").toUpperCase();
}
/** 12 digits, not starting with 0 or 1, valid check digit. */
export const isAadhaar = (s: string) => /^[2-9]\d{11}$/.test(s) && verhoeffValid(s);
/** 3 letters and 7 digits. */
export const isVoterId = (s: string) => /^[A-Z]{3}\d{7}$/.test(s);
export const isValidId = (type: IdType, normalized: string) => (type === "Aadhaar" ? isAadhaar(normalized) : isVoterId(normalized));
/** Lists, messages and logs show only the last 4 Aadhaar digits. */
export const maskId = (type: IdType, id: string) => (type === "Aadhaar" ? `XXXX XXXX ${id.slice(-4)}` : id);
