import { describe, expect, it } from "vitest";
import { accessState, addDays, istDate, normalizeMobile } from "./index";

describe("istDate", () => {
  it("rolls to the next day after 18:30 UTC", () => {
    expect(istDate(new Date("2026-03-01T18:29:00Z"))).toBe("2026-03-01");
    expect(istDate(new Date("2026-03-01T18:30:00Z"))).toBe("2026-03-02");
  });
});

describe("addDays", () => {
  it("handles month ends and leap years", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });
});

describe("accessState", () => {
  const shop = { accessUntil: "2026-05-10", blockedAt: null };
  it("full, grace (5 days), then view only", () => {
    expect(accessState(shop, "2026-05-10")).toBe("full");
    expect(accessState(shop, "2026-05-11")).toBe("grace");
    expect(accessState(shop, "2026-05-15")).toBe("grace");
    expect(accessState(shop, "2026-05-16")).toBe("view_only");
  });
  it("blocked wins", () => {
    expect(accessState({ ...shop, blockedAt: "x" }, "2026-05-01")).toBe("blocked");
  });
});

describe("normalizeMobile", () => {
  it("accepts +91 and spaces", () => {
    expect(normalizeMobile("+91 98765 43210")).toBe("9876543210");
    expect(normalizeMobile("5876543210")).toBeNull();
    expect(normalizeMobile("98765")).toBeNull();
  });
});

import { addMonths, extendAccess, shopStatus } from "./index";

describe("addMonths", () => {
  it("clamps month ends", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-03-31", 1)).toBe("2026-04-30");
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
    expect(addMonths("2026-05-10", 12)).toBe("2027-05-10");
  });
});

describe("extendAccess", () => {
  it("counts from the later of today and the current end date", () => {
    expect(extendAccess("2026-06-20", "2026-06-01", 1)).toBe("2026-07-20"); // still running
    expect(extendAccess("2026-05-01", "2026-06-10", 1)).toBe("2026-07-10"); // already ended
    expect(extendAccess("2026-06-10", "2026-06-10", 1)).toBe("2026-07-10"); // ends today
  });
});

describe("shopStatus", () => {
  const base = { blockedAt: null, isTrial: false };
  it("labels follow the panel", () => {
    expect(shopStatus({ ...base, accessUntil: "2026-06-30" }, "2026-06-01")).toBe("active");
    expect(shopStatus({ ...base, accessUntil: "2026-06-08" }, "2026-06-01")).toBe("soon");
    expect(shopStatus({ ...base, accessUntil: "2026-06-30", isTrial: true }, "2026-06-01")).toBe("trial");
    expect(shopStatus({ ...base, accessUntil: "2026-05-30" }, "2026-06-01")).toBe("grace");
    expect(shopStatus({ ...base, accessUntil: "2026-05-30" }, "2026-06-04", 5)).toBe("grace");
    expect(shopStatus({ ...base, accessUntil: "2026-05-30" }, "2026-06-05", 5)).toBe("view");
    expect(shopStatus({ ...base, accessUntil: "2026-06-30", blockedAt: "x" }, "2026-06-01")).toBe("blocked");
  });
});

import { autoColour, customerColour, isAadhaar, isVoterId, maskId, NO_HISTORY, normalizeId, toolSchema, customerSchema, verhoeffCheckDigit } from "./index";

const aadhaar = (first11: string) => first11 + verhoeffCheckDigit(first11);

describe("Aadhaar and voter ID", () => {
  it("accepts a valid check digit and rejects typing mistakes", () => {
    const good = aadhaar("23456789012");
    expect(isAadhaar(good)).toBe(true);
    const bad = good.slice(0, 11) + ((Number(good[11]) + 1) % 10);
    expect(isAadhaar(bad)).toBe(false);
    const swapped = good.slice(0, 3) + good[4] + good[3] + good.slice(5);
    expect(isAadhaar(swapped)).toBe(good === swapped);
  });
  it("rejects numbers starting 0 or 1 and wrong lengths", () => {
    expect(isAadhaar(aadhaar("03456789012"))).toBe(false);
    expect(isAadhaar(aadhaar("13456789012"))).toBe(false);
    expect(isAadhaar("2345678901")).toBe(false);
  });
  it("voter ID is 3 letters and 7 digits", () => {
    expect(isVoterId("ABC1234567")).toBe(true);
    expect(isVoterId("AB12345678")).toBe(false);
    expect(normalizeId("Voter ID", " abc 123-4567 ")).toBe("ABC1234567");
    expect(normalizeId("Aadhaar", "2345 6789 0123")).toBe("234567890123");
  });
  it("masks Aadhaar to the last 4 digits", () => {
    expect(maskId("Aadhaar", "234567890123")).toBe("XXXX XXXX 0123");
    expect(maskId("Voter ID", "ABC1234567")).toBe("ABC1234567");
  });
});

describe("customer colour (section 4.4)", () => {
  const s = (o: Partial<typeof NO_HISTORY>) => ({ ...NO_HISTORY, completedRentals: 1, ...o });
  it("follows the rules in order", () => {
    expect(autoColour(s({}))).toBe("green");
    expect(autoColour(NO_HISTORY)).toBe("yellow"); // no completed rental yet
    expect(autoColour(s({ lateReturns: 1 }))).toBe("yellow");
    expect(autoColour(s({ lateReturns: 2 }))).toBe("yellow");
    expect(autoColour(s({ damagedTools: 1 }))).toBe("yellow");
    expect(autoColour(s({ lateReturns: 3 }))).toBe("red");
    expect(autoColour(s({ lostTools: 1 }))).toBe("red");
    expect(autoColour(s({ moneyDuePaise: 100 }))).toBe("red");
    expect(autoColour({ ...NO_HISTORY, lostTools: 1 })).toBe("red"); // red beats yellow
  });
  it("an admin override wins, with a reason shown", () => {
    const r = customerColour(s({ lostTools: 1 }), { colour: "green", reason: "paid in full" });
    expect(r.colour).toBe("green");
    expect(r.auto).toBe("red");
    expect(r.why).toContain("paid in full");
    expect(customerColour(NO_HISTORY).why).toBe("New customer");
  });
});

describe("input checks", () => {
  const unit = { code: "drill-01", purchasePricePaise: null };
  it("tool: upper-cases codes, price may be missing, needs a unit and a rate", () => {
    const ok = toolSchema.parse({ name: "Hammer drill", ratePaise: 25000, units: [unit] });
    expect(ok.units[0]!.code).toBe("DRILL-01");
    expect(ok.units[0]!.purchasePricePaise).toBeNull();
    expect(toolSchema.safeParse({ name: "Hammer drill", ratePaise: 0, units: [unit] }).success).toBe(false);
    expect(toolSchema.safeParse({ name: "Hammer drill", ratePaise: 100, units: [] }).success).toBe(false);
    expect(toolSchema.safeParse({ name: "Hammer drill", ratePaise: 100, units: [{ code: "bad code!" }] }).success).toBe(false);
  });
  const cust = { name: "Ravi Kumar", mobile: "98765 43210", idType: "Aadhaar", idNumber: aadhaar("23456789012"), address: "12 Market Road", agreed: true };
  it("customer: checks ID, mobile and agreement", () => {
    expect(customerSchema.safeParse(cust).success).toBe(true);
    expect(customerSchema.safeParse({ ...cust, idNumber: "234567890129" }).success).toBe(false);
    expect(customerSchema.safeParse({ ...cust, mobile: "12345" }).success).toBe(false);
    expect(customerSchema.safeParse({ ...cust, agreed: false }).success).toBe(false);
    expect(customerSchema.safeParse({ ...cust, altMobile: "" }).success).toBe(true);
    const { idNumber: _omit, ...keep } = cust;
    expect(customerSchema.safeParse(keep).success).toBe(true); // edit without changing the ID
  });
});
