import { describe, expect, it } from "vitest";
import { balances, canDispute, computeFee, isReleaseDue, isReminderDue, nextProtectedStatus, postings, quote, split, validateAmount, type Posting } from "@/server/domain/protected";

const toEntries = (ps: Posting[]) => ps.flatMap((p) => [{ account: p.debit, amount: p.amount }, { account: p.credit, amount: -p.amount }]);

describe("fee and amounts", () => {
  it("3% on top, rounded up to 5 FCFA, at least 100", () => {
    expect(computeFee(100_000, 3)).toBe(3_000);
    expect(computeFee(75_500, 3)).toBe(2_265);
    expect(computeFee(75_510, 3)).toBe(2_270); // 2 265.3 → 2 270
    expect(computeFee(2_000, 3)).toBe(100);
    expect(quote(150_000, 3)).toEqual({ rentAmount: 150_000, feeAmount: 4_500, totalAmount: 154_500 });
  });

  it("checks the limits", () => {
    expect(validateAmount(9_999, 10_000, 1_000_000)).toBe("too_small");
    expect(validateAmount(1_000_001, 10_000, 1_000_000)).toBe("too_large");
    expect(validateAmount(12.5, 10_000, 1_000_000)).toBe("invalid");
    expect(validateAmount(50_000, 10_000, 1_000_000)).toBe("ok");
  });
});

describe("status changes", () => {
  it("normal life: paid → held → move-in → settling → settled", () => {
    expect(nextProtectedStatus("pending_payment", "paid", "system")).toEqual({ ok: true, status: "held" });
    expect(nextProtectedStatus("held", "confirm_move_in", "tenant")).toEqual({ ok: true, status: "settling" });
    expect(nextProtectedStatus("settling", "payouts_done", "system")).toEqual({ ok: true, status: "settled" });
  });

  it("only the tenant confirms or disputes; the landlord can't release their own money", () => {
    expect(nextProtectedStatus("held", "confirm_move_in", "landlord")).toMatchObject({ ok: false, reason: "forbidden" });
    expect(nextProtectedStatus("held", "admin_release", "landlord")).toMatchObject({ ok: false, reason: "forbidden" });
    expect(nextProtectedStatus("held", "dispute", "landlord")).toMatchObject({ ok: false, reason: "forbidden" });
  });

  it("a disputed payment can only be decided by an admin; partial is for disputes only", () => {
    expect(nextProtectedStatus("disputed", "confirm_move_in", "tenant")).toMatchObject({ ok: false });
    expect(nextProtectedStatus("disputed", "auto_release", "system")).toMatchObject({ ok: false });
    expect(nextProtectedStatus("disputed", "admin_partial", "admin")).toEqual({ ok: true, status: "settling" });
    expect(nextProtectedStatus("held", "admin_partial", "admin")).toMatchObject({ ok: false });
  });

  it("finished payments can't move again", () => {
    for (const a of ["confirm_move_in", "dispute", "auto_release", "admin_release", "admin_refund"] as const) {
      expect(nextProtectedStatus("settled", a, "admin").ok || nextProtectedStatus("settled", a, "tenant").ok || nextProtectedStatus("settled", a, "system").ok).toBe(false);
    }
  });
});

describe("timing", () => {
  const due = new Date("2026-12-10T12:00:00Z");
  it("dispute only before the automatic release; release at the due time", () => {
    expect(canDispute("held", due, new Date("2026-12-10T11:59:00Z"))).toBe(true);
    expect(canDispute("held", due, due)).toBe(false);
    expect(isReleaseDue("held", due, due)).toBe(true);
    expect(isReleaseDue("disputed", due, due)).toBe(false);
  });
  it("reminder one day before, once", () => {
    expect(isReminderDue("held", due, null, new Date("2026-12-09T11:00:00Z"))).toBe(false);
    expect(isReminderDue("held", due, null, new Date("2026-12-09T12:00:00Z"))).toBe(true);
    expect(isReminderDue("held", due, new Date(), new Date("2026-12-09T13:00:00Z"))).toBe(false);
  });
});

describe("who gets what, and the ledger always balances", () => {
  const p = { rentAmount: 100_000, feeAmount: 3_000 };

  it("splits", () => {
    expect(split(p, "released")).toEqual({ toLandlord: 100_000, toTenant: 0, fee: 3_000 });
    expect(split(p, "refunded")).toEqual({ toLandlord: 0, toTenant: 103_000, fee: 0 });
    expect(split(p, "partial", 40_000)).toEqual({ toLandlord: 60_000, toTenant: 40_000, fee: 3_000 });
    expect(() => split(p, "partial", 100_000)).toThrow();
    expect(() => split(p, "partial", 0)).toThrow();
  });

  for (const [name, s] of [
    ["released", split(p, "released")],
    ["refunded", split(p, "refunded")],
    ["partial", split(p, "partial", 40_000)],
  ] as const) {
    it(`${name}: every account ends at zero except Cite237's fee (and the cash that left)`, () => {
      const all = [
        ...postings.held(103_000),
        ...postings.settle(s),
        ...(s.toLandlord ? postings.paidOut("release", s.toLandlord) : []),
        ...(s.toTenant ? postings.paidOut("refund", s.toTenant) : []),
      ];
      const entries = toEntries(all);
      expect(entries.reduce((a, e) => a + e.amount, 0)).toBe(0); // double entry
      const b = balances(entries);
      expect(b.escrow_held).toBe(0);
      expect(b.landlord_payable).toBe(0);
      expect(b.tenant_refunds).toBe(0);
      expect(0 - b.platform_revenue + 0).toBe(s.fee);
      expect(b.provider_clearing).toBe(s.fee); // what stays in our Notch Pay balance = our fee
    });
  }
});
