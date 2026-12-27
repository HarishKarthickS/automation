"use client";

import { Suspense, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronLeft, ChevronRight, RefreshCw, Terminal } from "lucide-react";
import type { RunDTO } from "@automation/shared";
import { useRequireSession } from "@/lib/session";
import { useAutomation, useRun, useRuns } from "@/hooks/use-api";
import { runDuration, RunStatus, RunTable } from "@/components/runs/run-table";
import { Button } from "@/components/ui/button";
import { FeedbackState } from "@/components/ui/feedback-state";

const failureLabel: Record<NonNullable<RunDTO["failureCategory"]>, string> = {
  execution_failed: "The script exited with an error.",
  execution_timeout: "The script exceeded its execution timeout.",
  execution_killed: "The worker stopped this execution.",
  capacity_limit: "The worker reached an execution limit.",
  worker_lost: "The worker disconnected before it could report the result.",
  permission_revoked: "The schedule was paused or execution approval was removed.",
  internal_error: "The worker encountered an internal error."
};

function RunLogs({ run }: { run: RunDTO }) {
  const active = run.status === "queued" || run.status === "running";
  return <>
    <div className="flex flex-wrap items-center gap-2" role="status">
      <RunStatus value={run.status} />
      {active && <span className="text-xs text-muted-foreground">
        {run.status === "queued" ? "Waiting for the worker" : "Script is executing"}
      </span>}
    </div>
    <dl className="grid grid-cols-3 gap-3 border-y py-3 text-sm">
      <div><dt className="text-xs text-muted-foreground">Attempt</dt><dd>{run.attempt}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Duration</dt><dd>{runDuration(run.durationMs)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Exit code</dt><dd>{run.exitCode ?? "—"}</dd></div>
    </dl>
    {run.failureCategory && <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
      {failureLabel[run.failureCategory] ?? "The run ended with an execution error."} {run.failureRetriable && "Eligible for retry if attempts remain."}
    </p>}
    {run.output && <section aria-labelledby="run-output-heading" className="space-y-2">
      <h3 id="run-output-heading" className="text-sm font-medium">Output</h3>
      <pre tabIndex={0} aria-labelledby="run-output-heading" className="max-h-72 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">{run.output}</pre>
    </section>}
    {run.error && <section aria-labelledby="run-error-heading" className="space-y-2">
      <h3 id="run-error-heading" className="text-sm font-medium">Error</h3>
      <pre tabIndex={0} aria-labelledby="run-error-heading" className="max-h-72 overflow-auto rounded-md border border-destructive/25 bg-destructive/5 p-3 font-mono text-xs leading-relaxed">{run.error}</pre>
    </section>}
    {!run.output && !run.error && !active && <p className="text-sm text-muted-foreground">This run produced no logs.</p>}
    <p className="break-all font-mono text-xs text-muted-foreground">Run ID {run.id}</p>
  </>;
}

function HistoryWorkspace({ id }: { id: string }) {
  const router = useRouter();
  const selected = useSearchParams().get("run") ?? "";
  const [pages, setPages] = useState<(string | undefined)[]>([undefined]);
  const inspector = useRef<HTMLElement>(null);
  const automation = useAutomation(id);
  const history = useRuns(id, 20, pages.at(-1));
  const details = useRun(selected);
  const items = history.data?.items ?? [];
  const next = history.data?.nextCursor;
  const record = details.data?.run;
  const visibleRecord = record?.automationId === id ? record : undefined;

  function inspect(run: RunDTO) {
    router.replace("?run=" + encodeURIComponent(run.id), { scroll: false });
    inspector.current?.focus();
  }

  function refresh() {
    void history.refetch();
    if (selected) void details.refetch();
  }

  return (
    <section className="page-shell space-y-5 py-8">
      <Link href={"/automations/" + id} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden="true" className="size-4" /> {automation.data?.automation.name ?? "Back to automation"}
      </Link>
      <header className="panel flex flex-wrap items-start justify-between gap-4 border-t-2 border-t-primary p-5 sm:p-7">
        <div>
          <h1 className="page-heading">Run history</h1>
          <p className="mt-2 text-sm text-muted-foreground">Review attempts and inspect output in your local time.</p>
        </div>
        <Button variant="outline" onClick={refresh} disabled={history.isFetching || details.isFetching}>
          <RefreshCw aria-hidden="true" className="size-4" /> Refresh
        </Button>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="panel min-w-0" aria-labelledby="execution-heading">
          <h2 id="execution-heading" className="border-b px-4 py-4 text-lg font-medium sm:px-5">Execution timeline</h2>
          {history.isPending && <p className="p-5 text-sm text-muted-foreground" role="status">Loading runs…</p>}
          {history.error && <div className="space-y-3 p-5" role="alert">
            <p className="text-sm text-destructive">{history.error.message}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void history.refetch()}>Try again</Button>
              {pages.length > 1 && <Button variant="outline" size="sm" onClick={() => setPages([undefined])}>Restart history</Button>}
            </div>
          </div>}
          {!history.isPending && !history.error && items.length === 0 &&
            <p className="p-5 text-sm text-muted-foreground">No runs yet. Open the automation and choose Run now to test the saved script.</p>}
          {!!items.length && <RunTable runs={items} selectedId={selected} onViewLog={inspect} />}
          {(pages.length > 1 || next) && <nav aria-label="Run history pages" className="flex flex-wrap items-center justify-between gap-2 border-t p-3 sm:px-5">
            <Button variant="outline" size="sm" disabled={pages.length === 1}
              onClick={() => setPages((current) => current.slice(0, -1))}><ChevronLeft aria-hidden="true" className="size-4" /> Previous</Button>
            <span className="text-xs text-muted-foreground" aria-live="polite">Page {pages.length}</span>
            <Button variant="outline" size="sm" disabled={!next || !!history.error}
              onClick={() => { if (next) setPages((current) => [...current, next]); }}>Next <ChevronRight aria-hidden="true" className="size-4" /></Button>
          </nav>}
        </section>

        <aside ref={inspector} id="run-inspector" tabIndex={-1} aria-labelledby="run-inspector-heading"
          className="panel min-w-0 scroll-mt-24 space-y-4 p-4 sm:p-5 lg:sticky lg:top-24">
          <h2 id="run-inspector-heading" className="flex items-center gap-2 text-lg font-medium">
            <Terminal aria-hidden="true" className="size-5 text-primary" /> Run inspector
          </h2>
          {!selected && <p className="text-sm text-muted-foreground">Select a run to view its status and logs.</p>}
          {selected && details.isPending && <p className="text-sm text-muted-foreground" role="status">Loading run…</p>}
          {selected && details.error && <div className="space-y-2" role="alert">
            <p className="text-sm text-destructive">{details.error.message}</p>
            <Button variant="outline" size="sm" onClick={() => void details.refetch()}>Retry run details</Button>
          </div>}
          {record && !visibleRecord && <p className="text-sm text-destructive" role="alert">This run is outside this automation’s history.</p>}
          {visibleRecord && <RunLogs run={visibleRecord} />}
        </aside>
      </div>
    </section>
  );
}

function LoadingHistory() {
  return <section className="page-shell py-10" role="status">Loading run history…</section>;
}

export default function AutomationRunsPage() {
  const session = useRequireSession();
  const { id } = useParams<{ id: string }>();
  if (session.loading) return <LoadingHistory />;
  if (session.error) return <section className="page-shell py-8">
    <FeedbackState title="Unable to open run history" description={session.error} tone="destructive"
      action={<Button onClick={() => window.location.reload()}>Try again</Button>} />
  </section>;
  if (!session.user) return null;
  return <Suspense fallback={<LoadingHistory />}>
    <HistoryWorkspace key={session.user.id + ":" + id} id={id} />
  </Suspense>;
}
