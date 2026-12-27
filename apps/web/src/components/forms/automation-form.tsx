"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, Code2, Settings2 } from "lucide-react";
import { toast } from "sonner";
import {
  automationCreateSchema, automationUpdateSchema, LIMITS, RUNTIMES, RUNTIME_LABELS,
  type AutomationDTO, type CreateAutomationInput, type RuntimeId, type UpdateAutomationInput
} from "@automation/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCreateAutomation, useRuntimeCapabilities, useSchedulePreview, useUpdateAutomation } from "@/hooks/use-api";
import { ApiError } from "@/lib/api";



const SCHEDULE_OPTIONS = [
  { value: "every_5_minutes", label: "Every 5 minutes", cron: "*/5 * * * *" },
  { value: "every_15_minutes", label: "Every 15 minutes", cron: "*/15 * * * *" },
  { value: "every_30_minutes", label: "Every 30 minutes", cron: "*/30 * * * *" },
  { value: "every_2_hours", label: "Every 2 hours", cron: "0 */2 * * *" },
  { value: "hourly", label: "Every hour", cron: "0 * * * *" },
  { value: "daily", label: "Every day (midnight)", cron: "0 0 * * *" },
  { value: "weekdays_morning", label: "Weekdays (9:00 AM)", cron: "0 9 * * 1-5" },
  { value: "weekly", label: "Every week (Sunday)", cron: "0 0 * * 0" },
  { value: "monthly", label: "Every month (1st day)", cron: "0 0 1 * *" }
] as const;

const FALLBACK_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Australia/Sydney"
];

const CODE_SNIPPETS: Record<RuntimeId, string> = {
  cpp23: [
    "#include <iostream>",
    "",
    "int main() {",
    "  std::cout << \"hello from C++ automation\" << std::endl;",
    "  return 0;",
    "}"
  ].join("\n"),
  java21: [
    "public class Main {",
    "  public static void main(String[] args) {",
    "    System.out.println(\"hello from Java automation\");",
    "  }",
    "}"
  ].join("\n"),
  python312: "print('hello from Python automation')",
  go122: [
    "package main",
    "",
    "import \"fmt\"",
    "",
    "func main() {",
    "  fmt.Println(\"hello from Go automation\")",
    "}"
  ].join("\n"),
  rust183: [
    "fn main() {",
    "    println!(\"hello from Rust automation\");",
    "}"
  ].join("\n"),
  nodejs20: "console.log(`hello from automation at ${new Date().toISOString()}`);"
};

type Fields = Partial<Record<keyof CreateAutomationInput, string>>;

function parseTags(input: string) {
  return input.split(",").map((tag) => tag.trim()).filter(Boolean);
}

function scheduleFor(cron: string) {
  const preset = SCHEDULE_OPTIONS.find((option) => option.cron === cron);
  const daily = cron.match(/^(\d{1,2}) (\d{1,2}) \* \* \*$/);
  return {
    kind: preset?.value ?? (daily ? "daily_at_time" : "custom"),
    time: daily ? daily[2]!.padStart(2, "0") + ":" + daily[1]!.padStart(2, "0") : "09:00",
    custom: cron
  };
}

function getTimezones(current: string) {
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return [...new Set(["UTC", current, ...FALLBACK_TIMEZONES, ...zones])]
    .sort((a, b) => a === "UTC" ? -1 : b === "UTC" ? 1 : a.localeCompare(b));
}

function FieldError({ name, errors }: { name: keyof CreateAutomationInput; errors: Fields }) {
  return errors[name] ? <p id={name + "-error"} className="text-sm text-destructive">{errors[name]}</p> : null;
}

interface AutomationFormProps {
  mode: "create" | "edit";
  automation?: AutomationDTO;
}

export function AutomationForm({ mode, automation }: AutomationFormProps) {
  const router = useRouter();
  const initialCron = automation?.cronExpr ?? "*/5 * * * *";
  const initialSchedule = scheduleFor(initialCron);
  const [localZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const [timezone, setTimezone] = useState(automation?.timezone ?? localZone);
  const timezoneOptions = useMemo(() => getTimezones(automation?.timezone ?? localZone), [automation?.timezone, localZone]);

  const [name, setName] = useState(automation?.name ?? "");
  const [description, setDescription] = useState(automation?.description ?? "");
  const [schedule, setSchedule] = useState(initialSchedule.kind);
  const [customCron, setCustomCron] = useState(initialSchedule.custom);
  const [dailyTime, setDailyTime] = useState(initialSchedule.time);
  const [timeout, setTimeout] = useState(String(automation?.timeoutSeconds ?? LIMITS.DEFAULT_TIMEOUT_SECONDS));
  const [enabled, setEnabled] = useState(automation?.enabled ?? false);
  const [tags, setTags] = useState((automation?.tags ?? []).join(", "));
  const [pickedRuntime, setPickedRuntime] = useState<RuntimeId | null>(automation?.runtime ?? null);
  const [source, setSource] = useState<string | null>(automation?.code ?? null);
  const [errors, setErrors] = useState<Fields>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const mutationRef = useRef(false);
  const createAttempt = useRef<{ input: string; key: string } | null>(null);
  const allowUnload = useRef(false);

  const create = useCreateAutomation();
  const update = useUpdateAutomation(automation?.id ?? "");
  const capabilities = useRuntimeCapabilities();
  const runnable = capabilities.data?.items.map(({ id }) => id) ?? [];
  const configured = capabilities.data?.configured ?? runnable;
  const defaultRuntime = runnable.includes("python312") ? "python312" : runnable[0] ?? configured[0] ?? "python312";
  const runtime = pickedRuntime ?? defaultRuntime;
  const code = source ?? CODE_SNIPPETS[runtime];
  const runtimeOptions = RUNTIMES.filter((id) => id === runtime || configured.includes(id));
  const selectedUnavailable = capabilities.data && !runnable.includes(runtime);
  const pending = create.isPending || update.isPending;

  const preset = SCHEDULE_OPTIONS.find((option) => option.value === schedule);
  const [hours, minutes] = dailyTime.split(":");
  const cronExpr = schedule === "daily_at_time"
    ? hours && minutes ? Number(minutes) + " " + Number(hours) + " * * *" : ""
    : preset?.cron ?? customCron.trim().replace(/\s+/g, " ");

  const payload: CreateAutomationInput = {
    name: name.trim(),
    description: description.trim(),
    cronExpr,
    timezone,
    timeoutSeconds: Number(timeout),
    enabled,
    code,
    runtime,
    tags: parseTags(tags)
  };
  const [lastSaved, setLastSaved] = useState<CreateAutomationInput | null>(
    automation ? { ...automation, description: automation.description ?? "" } : null
  );
  const baseline: CreateAutomationInput = lastSaved ?? {
    name: "", description: "", cronExpr: initialCron, timezone: localZone,
    timeoutSeconds: LIMITS.DEFAULT_TIMEOUT_SECONDS, enabled: false, code: CODE_SNIPPETS[defaultRuntime],
    runtime: defaultRuntime, tags: []
  };
  const updates: UpdateAutomationInput = {};
  if (payload.name !== baseline.name) updates.name = payload.name;
  if (payload.description !== baseline.description) updates.description = payload.description;
  if (cronExpr !== baseline.cronExpr) updates.cronExpr = cronExpr;
  if (timezone !== baseline.timezone) updates.timezone = timezone;
  if (payload.timeoutSeconds !== baseline.timeoutSeconds) updates.timeoutSeconds = payload.timeoutSeconds;
  if (enabled !== baseline.enabled) updates.enabled = enabled;
  if (runtime !== baseline.runtime) updates.runtime = runtime;
  if (code !== baseline.code) updates.code = code;
  if (JSON.stringify(payload.tags) !== JSON.stringify(baseline.tags)) updates.tags = payload.tags;
  const dirty = Object.keys(updates).length > 0;

  useEffect(() => {
    if (!dirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (allowUnload.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const warnBeforeLink = (event: MouseEvent) => {
      if (allowUnload.current || event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
          !(event.target instanceof Element)) return;
      const link = event.target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute("download")) return;
      const next = new URL(link.href);
      if (next.origin !== window.location.origin || next.pathname === window.location.pathname) return;
      if (!window.confirm("Leave with unsaved changes?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    document.addEventListener("click", warnBeforeLink, true);
    return () => {
      window.removeEventListener("beforeunload", warnBeforeUnload);
      document.removeEventListener("click", warnBeforeLink, true);
    };
  }, [dirty]);

  const [previewInput, setPreviewInput] = useState({ cronExpr, timezone });
  useEffect(() => {
    const timer = window.setTimeout(() => setPreviewInput({ cronExpr, timezone }), 350);
    return () => window.clearTimeout(timer);
  }, [cronExpr, timezone]);
  const preview = useSchedulePreview(previewInput.cronExpr, previewInput.timezone);
  const previewMatches = previewInput.cronExpr === cronExpr && previewInput.timezone === timezone;
  const scheduleError = previewMatches && preview.error instanceof ApiError && preview.error.statusCode === 400
    ? preview.error.message : null;
  const canPreview = cronExpr.length >= 5 && cronExpr.length <= 120;
  const scheduleFieldId = schedule === "daily_at_time" ? "daily-time" : schedule === "custom" ? "cronExpr" : "schedule";

  function clearError(field: keyof CreateAutomationInput) {
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function fieldProps(field: keyof CreateAutomationInput) {
    return {
      id: field,
      "aria-invalid": !!errors[field],
      "aria-describedby": errors[field] ? field + "-error" : undefined
    };
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutationRef.current || (mode === "edit" && !dirty)) return;
    setSaveError(null);

    const creation = mode === "create" ? automationCreateSchema.safeParse(payload) : null;
    const edit = mode === "edit" ? automationUpdateSchema.safeParse(updates) : null;
    const validated = creation ?? edit;
    const nextErrors: Fields = {};
    if (validated && !validated.success) {
      for (const issue of validated.error.issues) {
        const field = issue.path[0] as keyof CreateAutomationInput;
        nextErrors[field] ??= issue.message;
      }
    }
    if (!payload.name && (creation || updates.name !== undefined)) nextErrors.name = "Enter an automation name.";
    if (!code.trim() && (creation || updates.code !== undefined)) nextErrors.code = "Enter a script to run.";
    if (creation || updates.cronExpr !== undefined || updates.timezone !== undefined || updates.enabled !== undefined) {
      if (!cronExpr) nextErrors.cronExpr = "Enter a time or cron expression.";
      if (scheduleError) nextErrors.cronExpr = scheduleError;
    }
    if (enabled && selectedUnavailable && (mode === "create" || updates.runtime || updates.enabled)) {
      nextErrors.runtime = "Choose a runtime available on the worker, or save this schedule paused.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const field = Object.keys(nextErrors)[0];
      if (field) formRef.current?.querySelector<HTMLElement>("#" + (field === "cronExpr" ? scheduleFieldId : field))?.focus();
      return;
    }

    mutationRef.current = true;
    try {
      if (creation?.success) {
        const input = JSON.stringify(creation.data);
        if (createAttempt.current?.input !== input) createAttempt.current = { input, key: crypto.randomUUID() };
        const data = await create.mutateAsync({ input: creation.data, idempotencyKey: createAttempt.current.key });
        allowUnload.current = true;
        toast.success(enabled ? "Automation scheduled" : "Paused automation created");
        router.replace("/automations/" + data.automation.id);
      } else if (edit?.success) {
        const data = await update.mutateAsync(edit.data);
        setLastSaved({ ...data.automation, description: data.automation.description ?? "" });
        toast.success("Changes saved");
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to save the automation. Try again.");
    } finally {
      mutationRef.current = false;
    }
  }

  return (
    <form ref={formRef} onSubmit={save} noValidate className="space-y-5">
      <fieldset disabled={pending} className="min-w-0 grid gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(19rem,1fr)] lg:items-start">
        <section className="panel min-w-0 space-y-5 p-5 sm:p-6" aria-labelledby="automation-basics">
          <h2 id="automation-basics" className="flex items-center gap-2 text-xl font-medium tracking-tight">
            <Settings2 aria-hidden="true" className="size-5 text-primary" /> Automation details
          </h2>
          <div className="space-y-2">
            <Label htmlFor="name">Name</Label>
            <Input {...fieldProps("name")} value={name} maxLength={120} required placeholder="Weekly report"
              onChange={(event) => { setName(event.target.value); clearError("name"); }} />
            <FieldError name="name" errors={errors} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="description">Description <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input {...fieldProps("description")} value={description} maxLength={500} placeholder="Summarize what this script does"
              onChange={(event) => setDescription(event.target.value)} />
            <FieldError name="description" errors={errors} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tags">Tags <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input {...fieldProps("tags")} value={tags} placeholder="reports, weekly" aria-describedby={errors.tags ? "tags-error" : "tags-hint"}
              onChange={(event) => { setTags(event.target.value); clearError("tags"); }} />
            <p id="tags-hint" className="text-xs text-muted-foreground">Separate up to eight tags with commas.</p>
            <FieldError name="tags" errors={errors} />
          </div>
        </section>

        <section className="panel min-w-0 space-y-5 p-5 sm:p-6 lg:row-span-2" aria-labelledby="automation-schedule">
          <h2 id="automation-schedule" className="flex items-center gap-2 text-xl font-medium tracking-tight">
            <CalendarClock aria-hidden="true" className="size-5 text-primary" /> Schedule
          </h2>
          <div className="space-y-2">
            <Label htmlFor="schedule">Frequency</Label>
            <Select value={schedule} onValueChange={(value) => { setSchedule(value); clearError("cronExpr"); }} disabled={pending}>
              <SelectTrigger id="schedule" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {SCHEDULE_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                <SelectItem value="daily_at_time">Daily at a specific time</SelectItem>
                <SelectItem value="custom">Custom cron expression</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {schedule === "daily_at_time" && <div className="space-y-2">
            <Label htmlFor="daily-time">Local time</Label>
            <Input id="daily-time" type="time" value={dailyTime} required aria-invalid={!!errors.cronExpr}
              aria-describedby={errors.cronExpr ? "cronExpr-error" : undefined}
              onChange={(event) => { setDailyTime(event.target.value); clearError("cronExpr"); }} />
          </div>}
          {schedule === "custom" && <div className="space-y-2">
            <Label htmlFor="cronExpr">Cron expression</Label>
            <Input {...fieldProps("cronExpr")} value={customCron} className="font-mono" maxLength={120} spellCheck={false}
              aria-describedby={errors.cronExpr ? "cronExpr-error cron-hint" : "cron-hint"}
              onChange={(event) => { setCustomCron(event.target.value); clearError("cronExpr"); }} />
            <p id="cron-hint" className="text-xs text-muted-foreground">Minute, hour, day of month, month, day of week.</p>
          </div>}
          <FieldError name="cronExpr" errors={errors} />
          <div className="space-y-2">
            <Label htmlFor="timezone">Timezone</Label>
            <Select value={timezone} onValueChange={(value) => { setTimezone(value); clearError("cronExpr"); }} disabled={pending}>
              <SelectTrigger id="timezone" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-72">
                {timezoneOptions.map((zone) => <SelectItem key={zone} value={zone}>{zone}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="rounded-md border bg-muted/35 p-4" aria-live="polite">
            <h3 className="text-sm font-semibold">Upcoming occurrences</h3>
            {cronExpr && <code className="mt-1 block break-all text-xs text-muted-foreground">{cronExpr}</code>}
            {!canPreview ? <p className="mt-3 text-sm text-muted-foreground">Enter a complete schedule to preview its times.</p>
              : !previewMatches || preview.isPending ? <p className="mt-3 text-sm text-muted-foreground">Checking schedule…</p>
              : preview.error ? <div className="mt-3 space-y-2">
                <p className={scheduleError ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
                  {scheduleError ?? "The schedule preview is temporarily unavailable."}
                </p>
                {!scheduleError && <Button type="button" size="sm" variant="outline" onClick={() => void preview.refetch()}>Retry preview</Button>}
              </div>
              : <ol className="mt-2 divide-y text-sm">
                {preview.data?.occurrences?.map((date) => <li key={date} className="py-2">
                  <time dateTime={date} className="tabular-nums">
                    {new Date(date).toLocaleString(undefined, {
                      timeZone: timezone, weekday: "short", month: "short", day: "numeric",
                      hour: "numeric", minute: "2-digit", timeZoneName: "short"
                    })}
                  </time>
                </li>)}
              </ol>}
          </div>
          <div className="flex items-start justify-between gap-4 border-t pt-4">
            <div>
              <Label htmlFor="enabled">{enabled ? "Schedule active" : "Schedule paused"}</Label>
              <p id="schedule-state" className="mt-1 text-xs leading-5 text-muted-foreground">
                {enabled ? "Runs automatically after you save." : "You can run this automation manually after saving."}
              </p>
            </div>
            <Switch id="enabled" aria-describedby="schedule-state" checked={enabled} disabled={pending}
              onCheckedChange={(value) => { setEnabled(value); clearError("runtime"); }} />
          </div>
        </section>

        <section className="panel min-w-0 space-y-5 p-5 sm:p-6" aria-labelledby="automation-script">
          <h2 id="automation-script" className="flex items-center gap-2 text-xl font-medium tracking-tight">
            <Code2 aria-hidden="true" className="size-5 text-primary" /> Script
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="runtime">Runtime</Label>
              <Select value={runtime} onValueChange={(value: RuntimeId) => {
                if (!code.trim() || code === CODE_SNIPPETS[runtime]) setSource(null);
                setPickedRuntime(value);
                clearError("runtime");
              }} disabled={pending || capabilities.isPending}>
                <SelectTrigger {...fieldProps("runtime")} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {runtimeOptions.map((id) => <SelectItem key={id} value={id} textValue={RUNTIME_LABELS[id]}>
                    {RUNTIME_LABELS[id]}{capabilities.data && !runnable.includes(id) && id !== runtime ? " (unavailable)" : ""}
                  </SelectItem>)}
                </SelectContent>
              </Select>
              <FieldError name="runtime" errors={errors} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="timeoutSeconds">Timeout (seconds)</Label>
              <Input {...fieldProps("timeoutSeconds")} type="number" min={1} max={LIMITS.MAX_TIMEOUT_SECONDS} step={1}
                required value={timeout} onChange={(event) => { setTimeout(event.target.value); clearError("timeoutSeconds"); }} />
              <FieldError name="timeoutSeconds" errors={errors} />
            </div>
          </div>
          {capabilities.error && <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm" role="status">
            <p>Runtime availability couldn’t be checked.</p>
            <Button variant="outline" size="sm" type="button" onClick={() => void capabilities.refetch()}>Check again</Button>
          </div>}
          {selectedUnavailable && <p className="rounded-md border p-3 text-sm text-muted-foreground" role="status">
            {capabilities.data?.message ?? "The selected runtime is currently unavailable on the worker."}
          </p>}
          <div className="space-y-2">
            <Label htmlFor="code">Source code</Label>
            <Textarea {...fieldProps("code")} value={code} rows={10} wrap="off" spellCheck={false} required
              className="min-h-56 overflow-x-auto bg-muted/35 font-mono text-sm leading-6"
              onChange={(event) => { setSource(event.target.value); clearError("code"); }} />
            <FieldError name="code" errors={errors} />
          </div>
        </section>
      </fieldset>
      {saveError && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">{saveError}</p>}
      <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
        <p role="status" className="text-sm text-muted-foreground">
          {dirty ? "Unsaved changes" : mode === "edit" ? "All changes saved" : "New schedules start paused"}
        </p>
        <div className="flex flex-wrap gap-2">
          {mode === "create" && <Button asChild variant="ghost"><Link href="/automations">Cancel</Link></Button>}
          <Button type="submit" disabled={pending || (mode === "edit" && !dirty)}>
            {pending ? "Saving…" : mode === "edit" ? "Save changes" : enabled ? "Create and schedule" : "Create automation"}
          </Button>
        </div>
      </div>
    </form>
  );
}
