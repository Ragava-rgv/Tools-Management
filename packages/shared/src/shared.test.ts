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
