"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useRequireSession } from "@/lib/session";
import { AutomationForm } from "@/components/forms/automation-form";
import { Button } from "@/components/ui/button";
import { FeedbackState } from "@/components/ui/feedback-state";

export default function NewAutomationPage() {
  const session = useRequireSession();
  if (session.loading) return <section className="page-shell py-10" role="status">Loading workspace…</section>;
  if (session.error) return <section className="page-shell py-8">
    <FeedbackState title="Unable to open the builder" description={session.error} tone="destructive"
      action={<Button onClick={() => window.location.reload()}>Try again</Button>} />
  </section>;
  if (!session.user) return null;

  return (
    <section className="page-shell space-y-5 py-8">
      <Link href="/automations" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden="true" className="size-4" /> All automations
      </Link>
      <header className="panel border-t-2 border-t-primary p-5 sm:p-7">
        <h1 className="page-heading">Create automation</h1>
        <p className="mt-2 text-sm text-muted-foreground">Set a schedule, add a script, and save it for your first run.</p>
      </header>
      <AutomationForm key={session.user.id} mode="create" />
    </section>
  );
}
