import type { RunDTO } from "@automation/shared";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const status: Record<RunDTO["status"], { label: string; variant: "success" | "warning" | "destructive" }> = {
  queued: { label: "Queued", variant: "warning" },
  running: { label: "Running", variant: "warning" },
  succeeded: { label: "Succeeded", variant: "success" },
  failed: { label: "Failed", variant: "destructive" },
  timed_out: { label: "Timed out", variant: "destructive" },
  killed: { label: "Stopped", variant: "destructive" }
};
const triggers: Record<RunDTO["triggeredBy"], string> = { manual: "Manual", schedule: "Schedule", retry: "Retry" };

export function RunStatus({ value }: { value: RunDTO["status"] }) {
  return <Badge variant={status[value].variant}>{status[value].label}</Badge>;
}

export function runDuration(durationMs: number | null) {
  if (durationMs === null) return "—";
  return durationMs < 1_000
    ? durationMs.toLocaleString() + " ms"
    : (durationMs / 1_000).toLocaleString(undefined, { maximumFractionDigits: 2 }) + " s";
}

export function RunTable({ runs, selectedId, onViewLog }: {
  runs: RunDTO[];
  selectedId: string;
  onViewLog: (run: RunDTO) => void;
}) {
  return (
    <ul className="divide-y" aria-label="Execution timeline">
      {runs.map((run) => {
        const selected = run.id === selectedId;
        const started = new Date(run.startedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
        return (
          <li key={run.id} className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-3 sm:gap-4 sm:px-5", selected && "bg-primary/5")}>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <RunStatus value={run.status} />
                <time dateTime={run.startedAt} className="text-sm font-medium tabular-nums">{started}</time>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {triggers[run.triggeredBy]} · Attempt {run.attempt}
                {run.durationMs !== null && " · " + runDuration(run.durationMs)}
              </p>
            </div>
            <Button type="button" variant={selected ? "outline" : "ghost"} size="sm" aria-current={selected || undefined}
              aria-controls="run-inspector" aria-label={"Inspect " + status[run.status].label.toLowerCase() + " run at " + started}
              onClick={() => onViewLog(run)}>
              Inspect <ChevronRight aria-hidden="true" className="size-4" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
