import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { createPermissionUtils } from "@/utils/permissions.js";

function makeQueryable() {
  const query = vi.fn();
  const pool = { query } as unknown as Pool;
  return { query, permissions: createPermissionUtils(pool) };
}

describe("permission utilities", () => {
  it("returns false when the permission query has no row or is denied", async () => {
    const { query, permissions } = makeQueryable();
    query.mockResolvedValueOnce({ rows: [] });
    await expect(permissions.hasPermission("user-1", "docs:read")).resolves.toBe(
      false,
    );

    query.mockResolvedValueOnce({ rows: [{ can_perform: false }] });
    await expect(permissions.hasPermission("user-1", "docs:read")).resolves.toBe(
      false,
    );
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("uses a supplied transaction client instead of the pool", async () => {
    const { query, permissions } = makeQueryable();
    const clientQuery = vi.fn().mockResolvedValue({
      rows: [{ can_perform: true }],
    });
    const client = { query: clientQuery } as unknown as Parameters<
      typeof permissions.hasPermission
    >[2];

    await expect(
      permissions.hasPermission("user-1", "docs:read", client),
    ).resolves.toBe(true);
    expect(clientQuery).toHaveBeenCalledOnce();
    expect(query).not.toHaveBeenCalled();
  });

  it("returns effective permissions and user overrides in database order", async () => {
    const { query, permissions } = makeQueryable();
    query.mockResolvedValueOnce({
      rows: [{ code: "docs:read" }, { code: "docs:write" }],
    });
    await expect(
      permissions.getEffectivePermissions("user-1"),
    ).resolves.toEqual(["docs:read", "docs:write"]);

    const overrides = [
      { code: "docs:read", description: "Read docs", allowed: false },
      { code: "users:manage", description: null, allowed: true },
    ];
    query.mockResolvedValueOnce({ rows: overrides });
    await expect(permissions.getUserOverrides("user-1")).resolves.toEqual(
      overrides,
    );
  });

  it.each([
    ["grant", "grantUserPermission", true],
    ["deny", "denyUserPermission", false],
  ] as const)(
    "%ss a permission override after resolving its code",
    async (_label, method, allowed) => {
      const { query, permissions } = makeQueryable();
      query
        .mockResolvedValueOnce({ rows: [{ id: "permission-1" }] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [] });

      await expect(
        permissions[method]("user-1", "docs:write"),
      ).resolves.toEqual({
        userId: "user-1",
        permissionCode: "docs:write",
        allowed,
      });
      expect(query).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining("ON CONFLICT (user_id, permission_id)"),
        ["user-1", "permission-1", allowed],
      );
    },
  );

  it("fails clearly for unknown permission codes and reports override removal", async () => {
    const { query, permissions } = makeQueryable();
    query.mockResolvedValueOnce({ rows: [] });
    await expect(
      permissions.grantUserPermission("user-1", "unknown:permission"),
    ).rejects.toThrow('Unknown permission code: "unknown:permission"');

    query
      .mockResolvedValueOnce({ rows: [{ id: "permission-1" }] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });
    await expect(
      permissions.removeUserPermission("user-1", "docs:read"),
    ).resolves.toBe(false);

    query
      .mockResolvedValueOnce({ rows: [{ id: "permission-1" }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] });
    await expect(
      permissions.removeUserPermission("user-1", "docs:read"),
    ).resolves.toBe(true);
  });
});
