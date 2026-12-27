import { useQuery, useMutation, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import type {
  AdminOverviewDTO,
  AutomationDTO,
  CreateAutomationInput,
  DashboardOverviewDTO,
  KpiSummaryDTO,
  OnboardingStatusDTO,
  ReliabilitySummaryDTO,
  RunDTO,
  TemplateDTO,
  UpdateAutomationInput
} from "@automation/shared";
import { useSessionState } from "@/lib/session";
import { apiFetch } from "@/lib/api";

function usePrivateQuery<T>(options: UseQueryOptions<T> & { enabled?: boolean }) {
  const session = useSessionState();
  return useQuery({ ...options, queryKey: [...options.queryKey, { userId: session.user?.id ?? null }], enabled: !session.loading && !!session.user && options.enabled !== false });
}
function invalidateWorkspace(client: ReturnType<typeof useQueryClient>) {
  for (const key of ["dashboard", "reliability", "metrics", "onboarding"]) void client.invalidateQueries({ queryKey: [key] });
}

const automationsKeys = {
  all: ["automations"] as const,
  lists: () => [...automationsKeys.all, "list"] as const,
  list: (limit: number, cursor?: string) => [...automationsKeys.lists(), { limit, cursor }] as const,
  details: () => [...automationsKeys.all, "detail"] as const,
  detail: (id: string) => [...automationsKeys.details(), id] as const
};

export function useAutomations(limit: number = 25, cursor?: string) {
  return usePrivateQuery({
    queryKey: automationsKeys.list(limit, cursor),
    queryFn: () => apiFetch<{ items: AutomationDTO[]; nextCursor: string | null }>(`/automations?limit=${limit}${cursor ? `&cursor=${cursor}` : ""}`, { skipCsrf: true })
  });
}

export function useAutomation(id: string) {
  return usePrivateQuery({
    queryKey: automationsKeys.detail(id),
    queryFn: () => apiFetch<{ automation: AutomationDTO }>(`/automations/${id}`, { skipCsrf: true }),
    enabled: !!id
  });
}

export function useCreateAutomation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: CreateAutomationInput; idempotencyKey?: string }) =>
      apiFetch<{ automation: AutomationDTO }>("/automations", { method: "POST", body: input, idempotencyKey }),
    onSuccess: () => {
      invalidateWorkspace(queryClient);
      queryClient.invalidateQueries({ queryKey: automationsKeys.lists() });
    }
  });
}

export function useUpdateAutomation(id: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateAutomationInput) => apiFetch<{ automation: AutomationDTO }>(`/automations/${id}`, { method: "PUT", body: input }),
    onSuccess: () => {
      invalidateWorkspace(queryClient);
      queryClient.invalidateQueries({ queryKey: automationsKeys.detail(id) });
      queryClient.invalidateQueries({ queryKey: automationsKeys.lists() });
    }
  });
}

export function useDeleteAutomation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => apiFetch(`/automations/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      invalidateWorkspace(queryClient);
      queryClient.invalidateQueries({ queryKey: automationsKeys.lists() });
    }
  });
}

export function useTriggerAutomation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, idempotencyKey }: { id: string; idempotencyKey?: string }) =>
      apiFetch<{ runId: string }>(`/automations/${id}/trigger`, { method: "POST", idempotencyKey }),
    onSuccess: () => {
      invalidateWorkspace(queryClient);
      queryClient.invalidateQueries({ queryKey: runsKeys.lists() });
    }
  });
}

const runsKeys = {
  all: ["runs"] as const,
  lists: () => [...runsKeys.all, "list"] as const,
  list: (automationId: string, limit: number, cursor?: string) => [...runsKeys.lists(), { automationId, limit, cursor }] as const,
  details: () => [...runsKeys.all, "detail"] as const,
  detail: (id: string) => [...runsKeys.details(), id] as const
};

export function useRuns(automationId: string, limit: number = 20, cursor?: string) {
  return usePrivateQuery({
    queryKey: runsKeys.list(automationId, limit, cursor),
    queryFn: () => apiFetch<{ items: RunDTO[]; nextCursor: string | null }>(`/automations/${automationId}/runs?limit=${limit}&includeLogs=false${cursor ? `&cursor=${cursor}` : ""}`, { skipCsrf: true }),
    enabled: !!automationId,
    retry: false,
    refetchInterval: (query) => query.state.data?.items.some(isInProgress) ? 4_000 : false
  });
}

function isInProgress(run: RunDTO) {
  return run.status === "queued" || run.status === "running";
}

export function useRun(runId: string) {
  return usePrivateQuery({
    queryKey: runsKeys.detail(runId),
    queryFn: () => apiFetch<{ run: RunDTO }>(`/runs/${runId}`, { skipCsrf: true }),
    enabled: !!runId,
    retry: false,
    refetchInterval: (query) => query.state.data && isInProgress(query.state.data.run) ? 4_000 : false
  });
}

export function useReliabilitySummary() {
  return usePrivateQuery({
    queryKey: ["reliability", "summary"] as const,
    queryFn: () => apiFetch<{ summary: ReliabilitySummaryDTO }>("/reliability/summary", { skipCsrf: true }),
    staleTime: 30_000
  });
}

export function useOnboardingStatus() {
  return usePrivateQuery({
    queryKey: ["onboarding", "status"] as const,
    queryFn: () => apiFetch<{ status: OnboardingStatusDTO }>("/onboarding/status", { skipCsrf: true })
  });
}

export function useCompleteOnboardingStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (step: OnboardingStatusDTO["steps"][number]["id"]) =>
      apiFetch<{ status: OnboardingStatusDTO }>("/onboarding/step", {
        method: "POST",
        body: { step, completed: true }
      }),
    onSuccess: () => {
      invalidateWorkspace(queryClient);
      queryClient.invalidateQueries({ queryKey: ["onboarding", "status"] });
    }
  });
}

export function useKpiSummary() {
  return usePrivateQuery({
    queryKey: ["metrics", "summary"] as const,
    queryFn: () =>
      apiFetch<{ kpi: KpiSummaryDTO; onboarding: OnboardingStatusDTO }>("/metrics/summary", {
        skipCsrf: true
      }),
    staleTime: 30_000,
    refetchOnWindowFocus: false
  });
}

export function useDashboardOverview() {
  return usePrivateQuery({
    queryKey: ["dashboard", "overview"] as const,
    queryFn: () => apiFetch<{ overview: DashboardOverviewDTO }>("/dashboard/overview", { skipCsrf: true }),
    staleTime: 30_000,
    refetchOnWindowFocus: false
  });
}

export function useAdminOverview() {
  return usePrivateQuery({
    queryKey: ["admin", "overview"] as const,
    queryFn: () => apiFetch<AdminOverviewDTO>("/admin/overview", { skipCsrf: true })
  });
}

export function useAdminUsers() {
  return usePrivateQuery({
    queryKey: ["admin", "users"] as const,
    queryFn: () => apiFetch<{ items: Array<{ id: string; email: string; name: string; role: string; suspended: boolean; executionApproved: boolean }> }>("/admin/users", { skipCsrf: true })
  });
}

export function useAdminAutomations() {
  return usePrivateQuery({
    queryKey: ["admin", "automations"] as const,
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; name: string; userId: string; enabled: boolean; updatedAt: string }> }>(
        "/admin/automations",
        { skipCsrf: true }
      )
  });
}

export function useAdminRuns() {
  return usePrivateQuery({
    queryKey: ["admin", "runs"] as const,
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; automationId: string; status: string; startedAt: string; attempt: number }> }>(
        "/admin/runs",
        { skipCsrf: true }
      )
  });
}

export function useAdminTemplates() {
  return usePrivateQuery({
    queryKey: ["admin", "templates"] as const,
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; name: string; ownerUserId: string; isPublished: boolean; updatedAt: string }> }>(
        "/admin/templates",
        { skipCsrf: true }
      )
  });
}

export function useAdminAuditLogs() {
  return usePrivateQuery({
    queryKey: ["admin", "audit"] as const,
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; action: string; resourceType: string; resourceId: string; reason: string; createdAt: string }> }>(
        "/admin/audit-logs",
        { skipCsrf: true }
      )
  });
}

export function useAdminPreflight() {
  return useMutation({
    mutationFn: (input: { action: string; resourceType: string; resourceId: string; reason: string }) =>
      apiFetch<{ token: string; expiresInSeconds: number }>("/admin/actions/preflight", {
        method: "POST",
        body: input
      })
  });
}

const templatesKeys = {
  all: ["templates"] as const,
  lists: () => [...templatesKeys.all, "list"] as const,
  list: (limit: number, cursor?: string, query?: string, sort?: string, tag?: string) => [...templatesKeys.lists(), { limit, cursor, query, sort, tag }] as const,
  details: () => [...templatesKeys.all, "detail"] as const,
  detail: (id: string) => [...templatesKeys.details(), id] as const
};

export function useTemplates(limit: number = 20, cursor?: string, query?: string, sort: "recent" | "popular" = "recent", tag?: string) {
  return useQuery({
    queryKey: templatesKeys.list(limit, cursor, query, sort, tag),
    queryFn: () => {
      const params = new URLSearchParams({ limit: String(limit), sort });
      if (cursor) params.set("cursor", cursor);
      if (query) params.set("query", query);
      if (tag) params.set("tag", tag);
      return apiFetch<{ items: TemplateDTO[]; nextCursor: string | null }>(`/templates?${params}`, { skipCsrf: true });
    }
  });
}

export function useTemplate(id: string) {
  return useQuery({
    queryKey: templatesKeys.detail(id),
    queryFn: () => apiFetch<{ template: TemplateDTO }>(`/templates/${id}`, { skipCsrf: true }),
    enabled: !!id
  });
}

export function useCloneTemplate() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      templateId,
      nameOverride,
      timezoneOverride
    }: {
      templateId: string;
      nameOverride?: string;
      timezoneOverride?: string;
    }) =>
      apiFetch<{ automationId: string }>(`/templates/${templateId}/clone`, {
        method: "POST",
        body: { nameOverride, timezoneOverride }
      }),
    onSuccess: () => {
      invalidateWorkspace(queryClient);
      queryClient.invalidateQueries({ queryKey: automationsKeys.lists() });
    }
  });
}

export function usePublishAutomation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => apiFetch<{ automation: AutomationDTO }>(`/automations/${id}/publish`, { method: "POST" }),
    onSuccess: (_, id) => {
      invalidateWorkspace(queryClient);
      queryClient.invalidateQueries({ queryKey: automationsKeys.lists() });
      queryClient.invalidateQueries({ queryKey: automationsKeys.detail(id) });
      queryClient.invalidateQueries({ queryKey: templatesKeys.lists() });
    }
  });
}

export function useUnpublishAutomation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ automation: AutomationDTO }>(`/automations/${id}/unpublish`, {
        method: "POST"
      }),
    onSuccess: (_, id) => {
      invalidateWorkspace(queryClient);
      queryClient.invalidateQueries({ queryKey: automationsKeys.lists() });
      queryClient.invalidateQueries({ queryKey: automationsKeys.detail(id) });
      queryClient.invalidateQueries({ queryKey: templatesKeys.lists() });
    }
  });
}

export function useRuntimeCapabilities() {
  return usePrivateQuery({
    queryKey: ["runtimes"],
    queryFn: () => apiFetch<{
      items: Array<{ id: import("@automation/shared").RuntimeId; label: string; version: string }>;
      configured?: import("@automation/shared").RuntimeId[];
      message: string | null;
    }>("/runtimes", { skipCsrf: true }),
    staleTime: 30_000
  });
}

export function useSchedulePreview(cronExpr: string, timezone: string) {
  const params = new URLSearchParams({ cronExpr, timezone });
  return usePrivateQuery({
    queryKey: ["schedule-preview", cronExpr, timezone],
    queryFn: ({ signal }) => apiFetch<{ occurrences: string[] }>(`/automations/schedule-preview?${params}`, { skipCsrf: true, signal }),
    enabled: cronExpr.length >= 5 && cronExpr.length <= 120 && timezone.length > 0 && timezone.length <= 100,
    staleTime: 15_000,
    retry: false
  });
}
