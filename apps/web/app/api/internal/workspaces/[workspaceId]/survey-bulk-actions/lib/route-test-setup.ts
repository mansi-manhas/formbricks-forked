import { vi } from "vitest";
import type * as BulkActionService from "@/modules/survey/bulk-actions/lib/service";

/** What every route test of bulk survey actions mocks: the caller, the workspace, the service and the queue. */
const mocks = vi.hoisted(() => ({
  assertCan: vi.fn(),
  can: vi.fn(),
  getSession: vi.fn(),
  resolveWorkspace: vi.fn(),
  applyRateLimit: vi.fn(),
  queueingConfig: vi.fn(),
  createBulkAction: vi.fn(),
  dispatchBulkAction: vi.fn(),
  dismissBulkAction: vi.fn(),
  failBulkAction: vi.fn(),
  getBulkAction: vi.fn(),
  getBulkExport: vi.fn(),
  listBulkActions: vi.fn(),
  markBulkActionSeen: vi.fn(),
  queueAuditEvent: vi.fn(),
  isStorageConfigured: true,
}));

vi.mock("@/lib/authorization", () => ({ assertCan: mocks.assertCan, can: mocks.can }));
vi.mock("@/app/api/v3/lib/workspace-context", () => ({ resolveV3WorkspaceContext: mocks.resolveWorkspace }));
vi.mock("@/modules/auth/lib/session", () => ({ getSession: mocks.getSession }));
vi.mock("@/app/api/v1/auth", () => ({ authenticateRequest: vi.fn() }));
vi.mock("@/modules/core/rate-limit/helpers", () => ({ applyRateLimit: mocks.applyRateLimit }));
vi.mock("@/modules/ee/audit-logs/lib/handler", () => ({ queueAuditEvent: mocks.queueAuditEvent }));
vi.mock("@/lib/constants", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/constants")>()),
  get IS_STORAGE_CONFIGURED() {
    return mocks.isStorageConfigured;
  },
}));
vi.mock("@/lib/jobs/config", () => ({ getJobsQueueingConfig: mocks.queueingConfig }));
vi.mock("@/lib/upgrade/compatibility", () => ({ isNewReleaseWorkEnabled: () => Promise.resolve(true) }));
vi.mock("@/lib/survey/visibility/actor-context", () => ({
  resolveSurveyActorContext: () =>
    Promise.resolve({ enforced: true, kind: "user", isOrganizationAdmin: true, userId: USER_ID }),
}));
vi.mock("@/modules/survey/bulk-actions/lib/item-runners", () => ({
  BULK_ACTION_ITEM_RUNNERS: { pause: vi.fn(), delete: vi.fn(), export: vi.fn() },
}));
vi.mock("@/modules/survey/bulk-actions/lib/fail-bulk-action", () => ({
  failBulkAction: mocks.failBulkAction,
}));
vi.mock(
  "@/modules/survey/bulk-actions/lib/service",
  () =>
    ({
      createBulkAction: mocks.createBulkAction,
      dispatchBulkAction: mocks.dispatchBulkAction,
      dismissBulkAction: mocks.dismissBulkAction,
      getBulkAction: mocks.getBulkAction,
      getBulkExport: mocks.getBulkExport,
      listBulkActions: mocks.listBulkActions,
      markBulkActionSeen: mocks.markBulkActionSeen,
    }) satisfies Partial<typeof BulkActionService>
);

export { mocks };

export const WORKSPACE_ID = "clws111111111111111111111";
export const USER_ID = "cluser1111111111111111111";
export const BULK_ACTION_ID = "clbulk1111111111111111111";
export const scope = { workspaceId: WORKSPACE_ID, requestedById: USER_ID };

export const resetRouteMocks = () => {
  vi.clearAllMocks();
  mocks.isStorageConfigured = true;
  mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });
  mocks.resolveWorkspace.mockResolvedValue({ workspaceId: WORKSPACE_ID, organizationId: "clorg" });
  mocks.assertCan.mockResolvedValue(undefined);
  mocks.can.mockResolvedValue(true);
  mocks.applyRateLimit.mockResolvedValue(undefined);
  mocks.queueingConfig.mockReturnValue({ enabled: true });
  mocks.createBulkAction.mockResolvedValue({
    id: BULK_ACTION_ID,
    workspaceId: WORKSPACE_ID,
    dispatchCount: 0,
  });
  mocks.dispatchBulkAction.mockResolvedValue(undefined);
  mocks.getBulkAction.mockResolvedValue({ id: BULK_ACTION_ID, status: "queued" });
  mocks.listBulkActions.mockResolvedValue([{ id: BULK_ACTION_ID }]);
  mocks.markBulkActionSeen.mockResolvedValue("ok");
  mocks.dismissBulkAction.mockResolvedValue("ok");
};
