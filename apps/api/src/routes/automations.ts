import { idempotent } from "../utils/idempotency.js";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { automationCreateSchema, automationUpdateSchema, paginationSchema } from "@automation/shared";
import { requireAuth } from "../middleware/requireAuth.js";
import {
  createAutomation,
  deleteAutomation,
  getAutomationById,
  listAutomations,
  publishAutomationTemplate,
  unpublishAutomationTemplate,
  updateAutomation
} from "../services/automations.service.js";
import { limits } from "../security/limits.js";
import { toAutomationDTO } from "../utils/serializers.js";
import { triggerManualRun } from "../scheduler/runDueAutomations.js";
import { invalidateByPrefix } from "../utils/memoryCache.js";
import { setOnboardingStepCompleted } from "../services/onboarding.service.js";
import { trackProductEvent } from "../services/product-events.service.js";
import { assertRuntimeEnabled } from "../security/runtimePolicy.js";
import { computeUpcomingRuns } from "../scheduler/cronParser.js";
import { HttpError } from "../utils/errors.js";

const idParamSchema = z.object({ id: z.string().uuid() });
const scheduleQuery = automationCreateSchema.pick({ cronExpr: true, timezone: true });

export const automationRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireAuth);

  app.get("/automations/schedule-preview", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const { cronExpr, timezone } = scheduleQuery.parse(request.query);
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
    } catch {
      throw new HttpError(400, "Choose a valid IANA timezone, such as America/New_York or UTC.");
    }
    try {
      return { occurrences: computeUpcomingRuns(cronExpr, timezone, 3).map((date) => date.toISOString()) };
    } catch {
      throw new HttpError(400, "This cron expression has no upcoming occurrences. Check its fields or choose a schedule preset.");
    }
  });

  app.post("/automations", async (request, reply) => {
    const input = automationCreateSchema.parse(request.body);
    assertRuntimeEnabled(input.runtime);
    if (Buffer.byteLength(input.code, "utf8") > limits.maxCodeSizeBytes) {
      reply.code(400).send({ message: "Code size exceeds maximum allowed bytes" });
      return;
    }

    const created = await idempotent(request.authUser!.id, "automation:create", request.headers["idempotency-key"], input, async () => toAutomationDTO(await createAutomation(request.authUser!.id, input)));
    await setOnboardingStepCompleted(request.authUser!.id, "create_automation");
    await setOnboardingStepCompleted(request.authUser!.id, "configure_schedule");
    await trackProductEvent(request.authUser!.id, "automation_created", { automationId: created.id });
    reply.code(201).send({ automation: created });
  });

  app.get("/automations", async (request) => {
    const query = paginationSchema.parse(request.query);
    const rows = await listAutomations(request.authUser!.id, query.limit, query.cursor);
    const hasMore = rows.length > query.limit;
    const items = rows.slice(0, query.limit).map(toAutomationDTO);

    return {
      items,
      nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null
    };
  });

  app.get("/automations/:id", async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const automation = await getAutomationById(request.authUser!.id, id);
    return { automation: toAutomationDTO(automation) };
  });

  app.put("/automations/:id", async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const input = automationUpdateSchema.parse(request.body);
    if (input.runtime) {
      assertRuntimeEnabled(input.runtime);
    }
    if (typeof input.code === "string" && Buffer.byteLength(input.code, "utf8") > limits.maxCodeSizeBytes) {
      reply.code(400).send({ message: "Code size exceeds maximum allowed bytes" });
      return;
    }

    const updated = await updateAutomation(request.authUser!.id, id, input);
    return { automation: toAutomationDTO(updated) };
  });

  app.delete("/automations/:id", async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    await deleteAutomation(request.authUser!.id, id);
    reply.code(204).send();
  });

  app.post("/automations/:id/publish", async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const published = await publishAutomationTemplate(request.authUser!.id, id);
    await invalidateByPrefix("templates:");
    return { automation: toAutomationDTO(published) };
  });

  app.post("/automations/:id/unpublish", async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const unpublished = await unpublishAutomationTemplate(request.authUser!.id, id);
    await invalidateByPrefix("templates:");
    return { automation: toAutomationDTO(unpublished) };
  });

  app.post("/automations/:id/trigger", async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const run = await idempotent(request.authUser!.id, `automation:trigger:${id}`, request.headers["idempotency-key"], {}, () => triggerManualRun(id, request.authUser!.id));
    await setOnboardingStepCompleted(request.authUser!.id, "trigger_manual_run");
    await trackProductEvent(request.authUser!.id, "manual_run_triggered", { automationId: id, runId: run.id });
    reply.code(202).send({ runId: run.id });
  });
};

