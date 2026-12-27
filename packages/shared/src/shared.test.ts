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
