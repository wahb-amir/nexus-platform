import type { Pool, PoolClient } from "pg";

export type DbQueryable = Pick<Pool, "query"> | Pick<PoolClient, "query">;

export interface UserPermissionOverride {
  code: string;
  description: string | null;
  allowed: boolean;
}

export interface UserPermissionChangeResult {
  userId: string;
  permissionCode: string;
  allowed: boolean;
}

export interface PermissionUtils {
  hasPermission(
    userId: string,
    permissionCode: string,
    client?: DbQueryable,
  ): Promise<boolean>;
  getEffectivePermissions(
    userId: string,
    client?: DbQueryable,
  ): Promise<string[]>;
  getUserOverrides(
    userId: string,
    client?: DbQueryable,
  ): Promise<UserPermissionOverride[]>;
  grantUserPermission(
    userId: string,
    permissionCode: string,
    client?: DbQueryable,
  ): Promise<UserPermissionChangeResult>;
  denyUserPermission(
    userId: string,
    permissionCode: string,
    client?: DbQueryable,
  ): Promise<UserPermissionChangeResult>;
  removeUserPermission(
    userId: string,
    permissionCode: string,
    client?: DbQueryable,
  ): Promise<boolean>;
}

/**
 * Permission utility functions keyed by human-readable `permissionCode`
 * (e.g. "posts:publish") rather than UUIDs.
 */
export function createPermissionUtils(pool: Pool): PermissionUtils {
  async function getPermissionId(
    code: string,
    db: DbQueryable = pool,
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `SELECT id FROM permissions WHERE code = $1`,
      [code],
    );
    if (rows.length === 0) {
      throw new Error(`Unknown permission code: "${code}"`);
    }
    return rows[0].id;
  }

  async function hasPermission(
    userId: string,
    permissionCode: string,
    db: DbQueryable = pool,
  ): Promise<boolean> {
    const { rows } = await db.query<{ can_perform: boolean }>(
      `
      SELECT COALESCE(
        (
          SELECT up.allowed
          FROM user_permissions up
          JOIN permissions p ON p.id = up.permission_id
          WHERE up.user_id = $1
            AND p.code = $2
        ),
        (
          SELECT EXISTS (
            SELECT 1
            FROM users u
            JOIN role_permissions rp ON rp.role = u.role
            JOIN permissions p ON p.id = rp.permission_id
            WHERE u.id = $1
              AND p.code = $2
          )
        ),
        FALSE
      ) AS can_perform
      `,
      [userId, permissionCode],
    );
    return Boolean(rows[0]?.can_perform);
  }

  async function getEffectivePermissions(
    userId: string,
    db: DbQueryable = pool,
  ): Promise<string[]> {
    const { rows } = await db.query<{ code: string }>(
      `
      WITH role_perms AS (
        SELECT p.code, TRUE AS allowed
        FROM users u
        JOIN role_permissions rp ON rp.role = u.role
        JOIN permissions p ON p.id = rp.permission_id
        WHERE u.id = $1
      ),
      user_overrides AS (
        SELECT p.code, up.allowed
        FROM user_permissions up
        JOIN permissions p ON p.id = up.permission_id
        WHERE up.user_id = $1
      ),
      combined AS (
        SELECT code, allowed FROM role_perms
        UNION ALL
        SELECT code, allowed FROM user_overrides
      )
      SELECT code
      FROM combined
      GROUP BY code
      HAVING BOOL_AND(allowed)
      ORDER BY code
      `,
      [userId],
    );
    return rows.map((r) => r.code);
  }

  async function getUserOverrides(
    userId: string,
    db: DbQueryable = pool,
  ): Promise<UserPermissionOverride[]> {
    const { rows } = await db.query<UserPermissionOverride>(
      `
      SELECT p.code, p.description, up.allowed
      FROM user_permissions up
      JOIN permissions p ON p.id = up.permission_id
      WHERE up.user_id = $1
      ORDER BY p.code
      `,
      [userId],
    );
    return rows;
  }

  async function setUserPermissionOverride(
    userId: string,
    permissionCode: string,
    allowed: boolean,
    db: DbQueryable = pool,
  ): Promise<UserPermissionChangeResult> {
    const permissionId = await getPermissionId(permissionCode, db);
    await db.query(
      `
      INSERT INTO user_permissions (user_id, permission_id, allowed)
      VALUES ($1, $2, $3)
      ON CONFLICT (user_id, permission_id)
      DO UPDATE SET allowed = EXCLUDED.allowed
      `,
      [userId, permissionId, allowed],
    );
    return { userId, permissionCode, allowed };
  }

  async function grantUserPermission(
    userId: string,
    permissionCode: string,
    db: DbQueryable = pool,
  ): Promise<UserPermissionChangeResult> {
    return setUserPermissionOverride(userId, permissionCode, true, db);
  }

  async function denyUserPermission(
    userId: string,
    permissionCode: string,
    db: DbQueryable = pool,
  ): Promise<UserPermissionChangeResult> {
    return setUserPermissionOverride(userId, permissionCode, false, db);
  }

  async function removeUserPermission(
    userId: string,
    permissionCode: string,
    db: DbQueryable = pool,
  ): Promise<boolean> {
    const permissionId = await getPermissionId(permissionCode, db);
    const { rowCount } = await db.query(
      `
      DELETE FROM user_permissions
      WHERE user_id = $1 AND permission_id = $2
      `,
      [userId, permissionId],
    );
    return (rowCount ?? 0) > 0;
  }

  return {
    hasPermission,
    getEffectivePermissions,
    getUserOverrides,
    grantUserPermission,
    denyUserPermission,
    removeUserPermission,
  };
}
