// Rakazo e64d73292179c16b29e4282b4ce6255e6e05d8be, Apache-2.0.
// Original files and modifications: third_party/Rakazo/ORGANIZATION-SOURCES.json.
import { z } from 'zod';
export const OrganizationRoleSchema = z.enum(['owner', 'admin', 'member']);
export type OrganizationRole = z.infer<typeof OrganizationRoleSchema>;
export const ORGANIZATION_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_PENDING_INVITATIONS = 50;
export function isOwnerRole(role: string): boolean {
  return role.split(',').map(value => value.trim()).includes('owner');
}
export function organizationRole(role: string): OrganizationRole {
  if (isOwnerRole(role)) return 'owner';
  return role.split(',').some(value => value.trim() === 'admin') ? 'admin' : 'member';
}

// Suparagent f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc permission_service.py, Apache-2.0.
// The existing business store supplies the lookup; no SQLAlchemy/session runtime is copied.
export type PermissionDecision = 'allow' | 'deny' | 'ask';
export function checkPermission(query: (connector: string | null, tool: string | null) => PermissionDecision | undefined,
  connector: string | null, tool: string | null): PermissionDecision {
  if (connector !== null && tool !== null) {
    const decision = query(connector, tool);
    if (decision !== undefined) return decision;
  }
  if (connector !== null) {
    const decision = query(connector, null);
    if (decision !== undefined) return decision;
  }
  return query(null, null) ?? 'ask';
}
