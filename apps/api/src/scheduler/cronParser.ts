import { CronExpressionParser } from "cron-parser";

export function computeUpcomingRuns(cronExpr: string, timezone: string, count: number, fromDate = new Date()): Date[] {
  const interval = CronExpressionParser.parse(cronExpr, {
    currentDate: fromDate,
    tz: timezone
  });

  return Array.from({ length: count }, () => interval.next().toDate());
}

export function computeNextRun(cronExpr: string, timezone: string, fromDate = new Date()): Date {
  return computeUpcomingRuns(cronExpr, timezone, 1, fromDate)[0]!;
}

