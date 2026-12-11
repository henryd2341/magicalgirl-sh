import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { offlinePreparation, registerPwa } from "@/app/pwaRuntime";

describe("PWA registration", () => {
  let worker = Object.assign(new EventTarget(), { state: "installing" });
  let registration = Object.assign(new EventTarget(), {
    active: null as object | null,
    waiting: null as object | null,
    installing: worker as typeof worker | null,
  });
  const register = vi.fn();

  beforeEach(() => {
    offlinePreparation.value = "idle";
    worker = Object.assign(new EventTarget(), { state: "installing" });
    registration = Object.assign(new EventTarget(), {
      active: null,
      waiting: null,
      installing: worker,
    });
    register.mockReset().mockResolvedValue(registration);
    vi.stubEnv("PROD", true);
    vi.stubGlobal("navigator", { serviceWorker: { register } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("does not register in development", async () => {
    vi.stubEnv("PROD", false);
    await registerPwa();
    expect(register).not.toHaveBeenCalled();
    expect(offlinePreparation.value).toBe("idle");
  });

  it("reports unavailable service workers without registering", async () => {
    vi.stubGlobal("navigator", {});
    await registerPwa();
    expect(register).not.toHaveBeenCalled();
    expect(offlinePreparation.value).toBe("unsupported");
  });

  it("waits for successful install instead of treating registration as ready", async () => {
    await registerPwa();
    expect(register).toHaveBeenCalledWith("/sw.js");
    expect(offlinePreparation.value).toBe("preparing");
    worker.state = "installed";
    worker.dispatchEvent(new Event("statechange"));
    expect(offlinePreparation.value).toBe("ready");
  });

  it("reports failed precaching without claiming offline readiness", async () => {
    await registerPwa();
    worker.state = "redundant";
    worker.dispatchEvent(new Event("statechange"));
    expect(offlinePreparation.value).toBe("failed");
  });

  it("handles an install completed before register resolves", async () => {
    worker.state = "activated";
    await registerPwa();
    expect(offlinePreparation.value).toBe("ready");
  });

  it("retains existing offline readiness if an update fails", async () => {
    registration.active = {};
    await registerPwa();
    worker.state = "redundant";
    worker.dispatchEvent(new Event("statechange"));
    expect(offlinePreparation.value).toBe("ready");
  });

  it("observes an installation discovered after registration", async () => {
    registration.installing = null;
    await registerPwa();
    registration.installing = worker;
    registration.dispatchEvent(new Event("updatefound"));
    worker.state = "installed";
    worker.dispatchEvent(new Event("statechange"));
    expect(offlinePreparation.value).toBe("ready");
  });

  it("contains registration rejection without blocking app startup", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    register.mockRejectedValue(new Error("permission denied"));
    await expect(registerPwa()).resolves.toBeUndefined();
    expect(offlinePreparation.value).toBe("failed");
  });
});
