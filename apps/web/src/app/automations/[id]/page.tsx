"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, CalendarClock, History, Play } from "lucide-react";
import { RUNTIME_LABELS, type AutomationDTO } from "@automation/shared";
import { AutomationForm } from "@/components/forms/automation-form";
import { SecretManager } from "@/components/forms/secret-manager";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FeedbackState } from "@/components/ui/feedback-state";
import {
  useAutomation, useDeleteAutomation, usePublishAutomation, useTriggerAutomation, useUnpublishAutomation
} from "@/hooks/use-api";
import { useRequireSession } from "@/lib/session";

function AutomationWorkspace({ automation }: { automation: AutomationDTO }) {
  const router = useRouter();
  const run = useTriggerAutomation();
  const remove = useDeleteAutomation();
  const publish = usePublishAutomation();
  const unpublish = useUnpublishAutomation();
  const [actionError, setActionError] = useState<string | null>(null);
  const actionInProgress = useRef(false);
  const runAttempt = useRef<string | undefined>(undefined);
  const busy = run.isPending || remove.isPending || publish.isPending || unpublish.isPending;
  const runsUrl = "/automations/" + automation.id + "/runs";

  async function act(action: "run" | "publish" | "delete") {
    if (actionInProgress.current) return;
    if (action === "delete" && !window.confirm("Delete this automation and its run history? This cannot be undone.")) return;
    if (action === "publish" && !automation.isTemplatePublished &&
        !window.confirm("Publish a copy of this automation’s saved source code and schedule to the public template library?")) return;
    actionInProgress.current = true;
    setActionError(null);
    try {
      if (action === "run") {
        runAttempt.current ??= crypto.randomUUID();
        const result = await run.mutateAsync({ id: automation.id, idempotencyKey: runAttempt.current });
        runAttempt.current = undefined;
        router.push(runsUrl + "?run=" + encodeURIComponent(result.runId));
      } else if (action === "delete") {
        await remove.mutateAsync(automation.id);
        router.replace("/dashboard");
      } else if (automation.isTemplatePublished) {
        await unpublish.mutateAsync(automation.id);
      } else {
        await publish.mutateAsync(automation.id);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Unable to complete the action. Try again.");
    } finally {
      actionInProgress.current = false;
    }
  }

  return (
    <section className="page-shell space-y-5 py-8">
      <Link href="/automations" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden="true" className="size-4" /> All automations
      </Link>
      <header className="panel border-t-2 border-t-primary p-5 sm:p-7">
        <div className="flex flex-col justify-between gap-5 md:flex-row md:items-start">
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap gap-2">
              <Badge variant={automation.enabled ? "success" : "secondary"}>
                {automation.enabled ? "Active schedule" : "Paused schedule"}
              </Badge>
              <Badge variant="outline">{RUNTIME_LABELS[automation.runtime]}</Badge>
              {automation.isTemplatePublished && <Badge variant="outline">Template published</Badge>}
            </div>
            <h1 className="page-heading break-words">{automation.name}</h1>
            {automation.description && <p className="break-words text-sm text-muted-foreground">{automation.description}</p>}
            {automation.enabled && <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <CalendarClock aria-hidden="true" className="size-4 shrink-0" />
              <span>Next scheduled run <time dateTime={automation.nextRunAt} className="font-medium text-foreground">
                {new Date(automation.nextRunAt).toLocaleString(undefined, {
                  timeZone: automation.timezone, dateStyle: "medium", timeStyle: "short"
                })}
              </time> <span className="text-xs">({automation.timezone})</span></span>
            </p>}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href={runsUrl}><History aria-hidden="true" className="size-4" /> Run history</Link>
            </Button>
            <Button onClick={() => void act("run")} disabled={busy} aria-label="Run now" title="Run the last saved version">
              <Play aria-hidden="true" className="size-4" /> {run.isPending ? "Queueing…" : "Run now"}
            </Button>
          </div>
        </div>
      </header>
      {actionError && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
        {actionError}
      </p>}

      <AutomationForm mode="edit" automation={automation} />
      <SecretManager automationId={automation.id} />
      <section className="panel flex flex-wrap items-center justify-between gap-4 p-5" aria-labelledby="automation-management">
        <div>
          <h2 id="automation-management" className="font-medium">Manage automation</h2>
          <p className="mt-1 text-sm text-muted-foreground">Publish your saved script as a public template or delete this automation.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void act("publish")} disabled={busy}>
            {automation.isTemplatePublished ? "Unpublish template" : "Publish template"}
          </Button>
          <Button variant="destructive" onClick={() => void act("delete")} disabled={busy}>Delete</Button>
        </div>
      </section>
    </section>
  );
}

export default function AutomationDetailsPage() {
  const session = useRequireSession();
  const { id } = useParams<{ id: string }>();
  const query = useAutomation(id);
  if (session.loading || (session.user && query.isPending)) {
    return <section className="page-shell py-10" role="status">Loading automation…</section>;
  }
  if (session.error || (session.user && !query.data)) {
    return <section className="page-shell py-8"><FeedbackState
      title="Unable to open automation"
      description={session.error ?? query.error?.message}
      tone="destructive"
      action={<div className="flex flex-wrap gap-2">
        <Button onClick={() => session.error ? window.location.reload() : void query.refetch()}>Try again</Button>
        <Button asChild variant="outline"><Link href="/automations">All automations</Link></Button>
      </div>}
    /></section>;
  }
  if (!session.user || !query.data) return null;
  return <AutomationWorkspace key={session.user.id + ":" + id} automation={query.data.automation} />;
}
