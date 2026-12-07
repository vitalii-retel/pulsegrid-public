import { z } from "zod";
import { DeviceStatusSchema, WorkspaceRoleSchema } from "./domain.js";
import type { WorkspaceRole } from "./domain.js";

export const DEVICE_API_KEY_PREFIX = "pg_dev_" as const;

export const WORKSPACE_ROLE_RANK: Record<WorkspaceRole, number> = {
  VIEWER: 1,
  OPERATOR: 2,
  OWNER: 3,
};

export function hasMinimumWorkspaceRole(
  actual: WorkspaceRole,
  required: WorkspaceRole,
): boolean {
  return WORKSPACE_ROLE_RANK[actual] >= WORKSPACE_ROLE_RANK[required];
}

export const AuditChannelSchema = z.enum(["web", "mcp", "device", "system"]);
export type AuditChannel = z.infer<typeof AuditChannelSchema>;

export const AlertOperatorSchema = z.enum(["GT", "GTE", "LT", "LTE"]);
export type AlertOperator = z.infer<typeof AlertOperatorSchema>;

const NormalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email address")
  .max(254);

export const RegisterSchema = z.object({
  email: NormalizedEmailSchema,
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(80, "Name must be at most 80 characters"),
  workspaceName: z
    .string()
    .trim()
    .min(1, "Workspace name cannot be empty")
    .max(80, "Workspace name must be at most 80 characters")
    .optional(),
});
export type RegisterInput = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
  email: NormalizedEmailSchema,
  password: z.string().min(1, "Password is required").max(128),
});
export type LoginInput = z.infer<typeof LoginSchema>;

export const AuthUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1),
  isDemo: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const WorkspaceSummarySchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  isDemo: z.boolean(),
  role: WorkspaceRoleSchema,
  createdAt: z.iso.datetime(),
});
export type WorkspaceSummary = z.infer<typeof WorkspaceSummarySchema>;

export const AuthSessionResponseSchema = z.object({
  user: AuthUserSchema,
  workspaces: z.array(WorkspaceSummarySchema),
  activeWorkspaceId: z.string().nullable(),
});
export type AuthSessionResponse = z.infer<typeof AuthSessionResponseSchema>;

export const AuthProvidersResponseSchema = z.object({
  google: z.boolean(),
});
export type AuthProvidersResponse = z.infer<typeof AuthProvidersResponseSchema>;

export const CreateWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Workspace name is required")
    .max(80, "Workspace name must be at most 80 characters"),
});
export type CreateWorkspaceInput = z.infer<typeof CreateWorkspaceSchema>;

export const UpdateWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Workspace name is required")
    .max(80, "Workspace name must be at most 80 characters"),
});
export type UpdateWorkspaceInput = z.infer<typeof UpdateWorkspaceSchema>;

export const WorkspaceMemberSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  userId: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1),
  role: WorkspaceRoleSchema,
  createdAt: z.iso.datetime(),
});
export type WorkspaceMember = z.infer<typeof WorkspaceMemberSchema>;

export const AddWorkspaceMemberSchema = z.object({
  email: NormalizedEmailSchema,
  role: WorkspaceRoleSchema,
});
export type AddWorkspaceMemberInput = z.infer<typeof AddWorkspaceMemberSchema>;

export const UpdateWorkspaceMemberRoleSchema = z.object({
  role: WorkspaceRoleSchema,
});
export type UpdateWorkspaceMemberRoleInput = z.infer<
  typeof UpdateWorkspaceMemberRoleSchema
>;

export const WorkspaceOverviewSchema = z.object({
  workspace: WorkspaceSummarySchema,
  counts: z.object({
    devices: z.number().int().nonnegative(),
    onlineDevices: z.number().int().nonnegative(),
    alertRules: z.number().int().nonnegative(),
    openIncidents: z.number().int().nonnegative(),
    telemetryPoints: z.number().int().nonnegative(),
  }),
});
export type WorkspaceOverview = z.infer<typeof WorkspaceOverviewSchema>;

export const CreateDeviceSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9][a-z0-9-_]{1,63}$/,
      "Slug must be 2–64 lowercase letters, numbers, hyphens, or underscores",
    ),
  name: z.string().trim().min(1).max(80),
  kind: z.string().trim().min(1).max(40),
  location: z.string().trim().max(80).optional(),
  status: DeviceStatusSchema.optional(),
});
export type CreateDeviceInput = z.infer<typeof CreateDeviceSchema>;

export const UpdateDeviceSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    kind: z.string().trim().min(1).max(40).optional(),
    location: z.string().trim().max(80).nullable().optional(),
    status: DeviceStatusSchema.optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.kind !== undefined ||
      data.location !== undefined ||
      data.status !== undefined,
    { message: "At least one field must be provided" },
  );
export type UpdateDeviceInput = z.infer<typeof UpdateDeviceSchema>;

export const DeviceDetailSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  kind: z.string().min(1),
  location: z.string().nullable(),
  status: DeviceStatusSchema,
  lastSeenAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type DeviceDetail = z.infer<typeof DeviceDetailSchema>;

export const CreateDeviceApiKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Key name is required")
    .max(80, "Key name must be at most 80 characters"),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});
export type CreateDeviceApiKeyInput = z.infer<typeof CreateDeviceApiKeySchema>;

export const DeviceApiKeyMetadataSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  deviceId: z.string().min(1),
  name: z.string().min(1),
  keyPrefix: z.string().startsWith(DEVICE_API_KEY_PREFIX),
  lastUsedAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type DeviceApiKeyMetadata = z.infer<typeof DeviceApiKeyMetadataSchema>;

export const DeviceApiKeyCreatedSchema = z.object({
  key: DeviceApiKeyMetadataSchema,
  plaintextKey: z.string().startsWith(DEVICE_API_KEY_PREFIX),
});
export type DeviceApiKeyCreated = z.infer<typeof DeviceApiKeyCreatedSchema>;

export const DevicePrincipalResponseSchema = z.object({
  deviceId: z.string().min(1),
  workspaceId: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  keyId: z.string().min(1),
  keyPrefix: z.string().startsWith(DEVICE_API_KEY_PREFIX),
});
export type DevicePrincipalResponse = z.infer<
  typeof DevicePrincipalResponseSchema
>;
