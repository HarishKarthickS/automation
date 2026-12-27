import { and, asc, desc, eq, gt, lt, or, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { automations, runs } from "../db/schema.js";
import { HttpError } from "../utils/errors.js";

export async function listRunsByAutomation(userId: string, automationId: string, limit: number, cursor?: string, includeLogs = true) {
  const [automation] = await db
    .select({ id: automations.id })
    .from(automations)
    .where(and(eq(automations.id, automationId), eq(automations.userId, userId)));

  if (!automation) {
    throw new HttpError(404, "Automation not found");
  }

  const filters = [eq(runs.automationId, automationId)];
  if (cursor) {
    const [cursorRow] = await db
      .select({ startedAt: runs.startedAt })
      .from(runs)
      .where(and(eq(runs.id, cursor), eq(runs.automationId, automationId)));
    if (!cursorRow) throw new HttpError(400, "Pagination cursor no longer exists; restart the list");
    filters.push(or(lt(runs.startedAt, cursorRow.startedAt), and(eq(runs.startedAt, cursorRow.startedAt), gt(runs.id, cursor)))!);
  }

  return db
    .select({
      id: runs.id,
      automationId: runs.automationId,
      status: runs.status,
      attempt: runs.attempt,
      startedAt: runs.startedAt,
      finishedAt: runs.finishedAt,
      durationMs: runs.durationMs,
      triggeredBy: runs.triggeredBy,
      failureCategory: runs.failureCategory,
      failureRetriable: runs.failureRetriable,
      exitCode: runs.exitCode,
      output: includeLogs ? runs.output : sql<string>`''`,
      error: includeLogs ? runs.error : sql<null>`null::text`
    })
    .from(runs)
    .where(and(...filters))
    .orderBy(desc(runs.startedAt), asc(runs.id))
    .limit(limit + 1);
}

export async function getRunById(userId: string, runId: string) {
  const [row] = await db
    .select({
      run: runs,
      automationUserId: automations.userId
    })
    .from(runs)
    .innerJoin(automations, eq(automations.id, runs.automationId))
    .where(eq(runs.id, runId));

  if (!row || row.automationUserId !== userId) {
    throw new HttpError(404, "Run not found");
  }

  return row.run;
}

export async function getReliabilitySummary(userId: string, windowHours: number = 24) {
  const rowsResult = await db.execute(sql`
      select
        count(*)::int as total_runs,
        count(*) filter (where r.status = 'succeeded')::int as succeeded_runs,
        count(*) filter (where r.status in ('failed', 'timed_out', 'killed'))::int as failed_runs,
        count(*) filter (
          where r.attempt > 1
            and r.status in ('failed', 'timed_out', 'killed')
            and coalesce(r.failure_retriable, false) = false
        )::int as exhausted_retries
      from runs r
      inner join automations a on a.id = r.automation_id
      where a.user_id = ${userId}
        and r.started_at >= now() - (${windowHours} * interval '1 hour')
    `);

  const row = (rowsResult as any).rows?.[0] as
    | {
        total_runs: number;
        succeeded_runs: number;
        failed_runs: number;
        exhausted_retries: number;
      }
    | undefined;

  const totalRuns = row?.total_runs ?? 0;
  const succeededRuns = row?.succeeded_runs ?? 0;
  const failedRuns = row?.failed_runs ?? 0;
  const exhaustedRetries = row?.exhausted_retries ?? 0;
  const successRate = totalRuns > 0 ? Math.round((succeededRuns / totalRuns) * 10000) / 100 : 100;

  return {
    windowHours,
    totalRuns,
    succeededRuns,
    failedRuns,
    exhaustedRetries,
    successRate
  };
}

