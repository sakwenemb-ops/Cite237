import { afterEach, describe, expect, it, vi } from "vitest";
import { redact, reportError } from "@/server/observability";

afterEach(() => {
  delete process.env.ERROR_ALERT_WEBHOOK_URL;
  vi.restoreAllMocks();
});

describe("error reporting", () => {
  it("masks phone numbers in any common format", () => {
    expect(redact("user +237677123456 failed")).toBe("user 6•••••••• failed");
    expect(redact("call 6 77 12 34 56 or 237 699.88.77.66")).toBe("call 6•••••••• or 6••••••••");
    expect(redact("listing 1234 rent 80000")).toBe("listing 1234 rent 80000");
  });

  it("logs one JSON line without the query string; sends an alert only when configured, once per 10 minutes", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const f = vi.fn(async () => new Response("ok"));
    await reportError(new Error("boom for +237677123456"), { where: "test", path: "/paiement?phone=677123456", method: "POST" }, f as unknown as typeof fetch, 1_000);
    const line = JSON.parse(String(log.mock.calls[0][0]));
    expect(line).toMatchObject({ level: "error", where: "test", path: "/paiement", message: "boom for 6••••••••" });
    expect(f).not.toHaveBeenCalled();

    process.env.ERROR_ALERT_WEBHOOK_URL = "https://hooks.example/abc";
    await reportError(new Error("db down"), { where: "cron" }, f as unknown as typeof fetch, 1_000);
    await reportError(new Error("db down"), { where: "cron" }, f as unknown as typeof fetch, 1_000 + 60_000);
    expect(f).toHaveBeenCalledTimes(1);
    await reportError(new Error("db down"), { where: "cron" }, f as unknown as typeof fetch, 1_000 + 11 * 60_000);
    expect(f).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)).text).toContain("cron");
  });

  it("a failing alert channel never throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.ERROR_ALERT_WEBHOOK_URL = "https://hooks.example/abc";
    await expect(reportError(new Error("x unique"), { where: "t" }, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).resolves.toBeUndefined();
  });
});
