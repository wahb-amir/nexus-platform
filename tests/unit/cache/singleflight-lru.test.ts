import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadFormVersionMock } = vi.hoisted(() => ({
  loadFormVersionMock: vi.fn(),
}));

vi.mock("@/module/contact/contact.repository.js", () => ({
  loadFormVersion: loadFormVersionMock,
}));

import {
  getValidator,
  invalidateValidatorCache,
} from "@/lib/cache/singleflight-lru.js";

const enabledVersion = {
  enabled: true as const,
  formId: "form-1",
  productId: "product-1",
  formVersionId: "version-1",
  isActive: true,
  definition: {
    fields: [
      { name: "name", type: "string" as const, required: true, minLength: 2 },
    ],
  },
};

describe("singleflight LRU validator cache", () => {
  beforeEach(() => {
    loadFormVersionMock.mockReset();
    invalidateValidatorCache("version-1");
  });

  it("loads and compiles a version once for concurrent cold requests", async () => {
    let resolveLoad!: (value: typeof enabledVersion) => void;
    loadFormVersionMock.mockReturnValue(
      new Promise((resolve) => {
        resolveLoad = resolve;
      }),
    );

    const first = getValidator("version-1");
    const second = getValidator("version-1");

    resolveLoad(enabledVersion);

    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult).toBe(secondResult);
    expect(loadFormVersionMock).toHaveBeenCalledTimes(1);
  });

  it("returns the cached entry after an initial load", async () => {
    loadFormVersionMock.mockResolvedValue(enabledVersion);

    const first = await getValidator("version-1");
    const second = await getValidator("version-1");

    expect(second).toBe(first);
    expect(loadFormVersionMock).toHaveBeenCalledTimes(1);
  });

  it("reloads the version after cache invalidation", async () => {
    loadFormVersionMock.mockResolvedValue(enabledVersion);

    await getValidator("version-1");
    invalidateValidatorCache("version-1");
    await getValidator("version-1");

    expect(loadFormVersionMock).toHaveBeenCalledTimes(2);
  });

  it("throws for a missing form version", async () => {
    loadFormVersionMock.mockResolvedValue(null);

    await expect(getValidator("missing-version")).rejects.toThrow(
      "Form version missing-version not found",
    );
  });

  it("throws for a disabled form version", async () => {
    loadFormVersionMock.mockResolvedValue({
      enabled: false,
      formId: "form-1",
      productId: "product-1",
    });

    await expect(getValidator("disabled-version")).rejects.toThrow(
      "Form version disabled-version is disabled",
    );
  });

  it("shares the same rejection between concurrent cold requests", async () => {
    const deferred = vi.fn();
    let rejectLoad!: (reason: Error) => void;
    loadFormVersionMock.mockReturnValue(
      new Promise((_, reject) => {
        rejectLoad = reject;
      }),
    );

    const first = getValidator("rejection-version");
    const second = getValidator("rejection-version");
    rejectLoad(new Error("database unavailable"));

    const results = await Promise.allSettled([first, second]);
    expect(results).toEqual([
      {
        status: "rejected",
        reason: expect.objectContaining({ message: "database unavailable" }),
      },
      {
        status: "rejected",
        reason: expect.objectContaining({ message: "database unavailable" }),
      },
    ]);
    expect(results[0]).toEqual(results[1]);
    expect(loadFormVersionMock).toHaveBeenCalledTimes(1);
  });

  it("allows a retry after the inflight rejection is cleaned up", async () => {
    loadFormVersionMock
      .mockRejectedValueOnce(new Error("temporary database failure"))
      .mockResolvedValueOnce(enabledVersion);

    await expect(getValidator("retry-version")).rejects.toThrow(
      "temporary database failure",
    );
    const retry = await getValidator("retry-version");

    expect(retry.formVersionId).toBe("version-1");
    expect(loadFormVersionMock).toHaveBeenCalledTimes(2);
  });

  it("handles synchronous loader throws as shared rejections", async () => {
    loadFormVersionMock.mockImplementation(() => {
      throw new Error("synchronous loader failure");
    });

    const first = getValidator("sync-failure-version");
    const second = getValidator("sync-failure-version");

    await expect(first).rejects.toThrow("synchronous loader failure");
    await expect(second).rejects.toThrow("synchronous loader failure");
    expect(loadFormVersionMock).toHaveBeenCalledTimes(1);
  });

  it("shares one load across a large concurrent burst", async () => {
    let resolveLoad!: (value: typeof enabledVersion) => void;
    loadFormVersionMock.mockReturnValue(
      new Promise((resolve) => {
        resolveLoad = resolve;
      }),
    );

    const requests = Array.from({ length: 100 }, () =>
      getValidator("burst-version"),
    );
    resolveLoad(enabledVersion);

    const results = await Promise.all(requests);
    expect(new Set(results).size).toBe(1);
    expect(loadFormVersionMock).toHaveBeenCalledTimes(1);
  });

  it("isolates cache entries and inflight requests by form version", async () => {
    loadFormVersionMock.mockImplementation(async (formVersionId: string) => ({
      ...enabledVersion,
      formVersionId,
      formId: `form-${formVersionId}`,
    }));

    const [first, second, firstAgain] = await Promise.all([
      getValidator("key-a"),
      getValidator("key-b"),
      getValidator("key-a"),
    ]);

    expect(first).toBe(firstAgain);
    expect(first.formId).toBe("form-key-a");
    expect(second.formId).toBe("form-key-b");
    expect(loadFormVersionMock).toHaveBeenCalledTimes(2);
  });

  it("does not cache a result that resolves after invalidation", async () => {
    let resolveLoad!: (value: typeof enabledVersion) => void;
    loadFormVersionMock
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
      )
      .mockResolvedValueOnce({
        ...enabledVersion,
        isActive: false,
      });

    const staleRequest = getValidator("invalidate-race-version");
    invalidateValidatorCache("invalidate-race-version");
    resolveLoad(enabledVersion);
    await staleRequest;

    const refreshed = await getValidator("invalidate-race-version");

    expect(refreshed.isActive).toBe(false);
    expect(loadFormVersionMock).toHaveBeenCalledTimes(2);
  });

  it("starts a fresh inflight load after invalidation", async () => {
    let resolveOld!: (value: typeof enabledVersion) => void;
    let resolveFresh!: (value: typeof enabledVersion) => void;
    loadFormVersionMock
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFresh = resolve;
        }),
      );

    const oldRequest = getValidator("invalidate-flight-version");
    invalidateValidatorCache("invalidate-flight-version");
    const freshRequest = getValidator("invalidate-flight-version");

    resolveFresh({
      ...enabledVersion,
      isActive: false,
    });
    const fresh = await freshRequest;
    resolveOld(enabledVersion);
    await oldRequest;

    expect(fresh.isActive).toBe(false);
    expect(loadFormVersionMock).toHaveBeenCalledTimes(2);
  });

  it("evicts the least-recently-used entry at cache capacity", async () => {
    loadFormVersionMock.mockImplementation(async (formVersionId: string) => ({
      ...enabledVersion,
      formVersionId,
    }));

    await getValidator("eviction-first");
    await getValidator("eviction-first");
    for (let index = 0; index < 1000; index++) {
      await getValidator(`eviction-${index}`);
    }

    await getValidator("eviction-first");

    expect(loadFormVersionMock).toHaveBeenCalledTimes(1002);
  });

  it("does not reuse a cached entry after explicit invalidation", async () => {
    loadFormVersionMock
      .mockResolvedValueOnce(enabledVersion)
      .mockResolvedValueOnce({
        ...enabledVersion,
        isActive: false,
      });

    await getValidator("explicit-invalidation");
    invalidateValidatorCache("explicit-invalidation");
    const refreshed = await getValidator("explicit-invalidation");

    expect(refreshed.isActive).toBe(false);
    expect(loadFormVersionMock).toHaveBeenCalledTimes(2);
  });
});
