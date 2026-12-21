import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { api, ApiError, errorMessage, ScenarioResult } from '../api/client';
import { Button, Chip, Notice, Tone, ViewHeader } from '../components/ui';
import { formatMoney, humanize } from '../lib/format';

type Kind = 'a' | 'b' | 'c';

const SCENARIOS: { kind: Kind; title: string; amount: string }[] = [
  { kind: 'a', title: 'Small refund', amount: '₹2,000' },
  { kind: 'b', title: 'Medium refund', amount: '₹20,000' },
  { kind: 'c', title: 'Oversized refund', amount: '₹1,00,000' },
];

const TOOLS: { id: string; label: string; hint: string; run: () => Promise<unknown> }[] = [
  { id: 'seed', label: 'Load sample expense reports', hint: 'Adds five made-up reports in different states.', run: api.seed },
  { id: 'advance', label: 'Skip ahead 35 seconds', hint: 'Ages every report so reminders fall due.', run: () => api.advanceTime(35) },
  { id: 'tick', label: 'Run the reminder check now', hint: 'Does what the scheduler does: sends reminders that are due.', run: api.runTick },
  { id: 'race', label: 'Simulate a race', hint: 'A report is resolved while its reminder is being sent.', run: api.simulateRace },
  { id: 'adversarial', label: 'Simulate a tampered reminder', hint: 'A poisoned recipient and amount; the validator should block it.', run: api.simulateAdversarial },
  { id: 'failure', label: 'Simulate a delivery failure', hint: 'The provider times out; the reminder is marked for retry.', run: api.simulateNotificationFailure },
  { id: 'reset', label: 'Reset sample reports', hint: 'Restores the five starting reports.', run: api.reset },
];

const DECISION: Record<string, { label: string; tone: Tone }> = {
  allow: { label: 'Allowed', tone: 'auto' },
  require_human_approval: { label: 'Review required', tone: 'review' },
  deny: { label: 'Blocked', tone: 'block' },
};

const isProductionRefusal = (e: unknown) => e instanceof ApiError && e.status === 404;

export function SandboxView({ refresh }: { refresh: () => Promise<void> }) {
  const [choice, setChoice] = useState(SCENARIOS[1]);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ title: string; data: ScenarioResult } | null>(null);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; title: string; body?: string } | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  const fail = (what: string, e: unknown) => {
    if (isProductionRefusal(e)) setUnavailable(true);
    setNote({ tone: 'error', title: `${what} did not run.`, body: errorMessage(e) });
  };

  const runScenario = async (kind: Kind, title: string) => {
    setBusy(`scenario-${kind}`);
    setNote(null);
    setResult(null);
    try {
      setResult({ title, data: await api.runScenario(kind) });
      await refresh();
    } catch (e) {
      fail(title, e);
    } finally {
      setBusy(null);
    }
  };

  const runTool = async (label: string, id: string, run: () => Promise<unknown>) => {
    setBusy(id);
    setNote(null);
    try {
      const res = await run();
      const message = res && typeof res === 'object' && 'message' in res && typeof res.message === 'string' ? res.message : undefined;
      setNote({ tone: 'ok', title: `${label}: the server confirmed it ran.`, body: message });
      await refresh();
    } catch (e) {
      fail(label, e);
    } finally {
      setBusy(null);
    }
  };

  const d = result?.data.decision;
  const meta = d ? DECISION[d.decision] ?? { label: humanize(d.decision), tone: 'neutral' as Tone } : null;
  const executed = d?.details?.execution_ok;

  return (
    <section aria-labelledby="sandbox-title">
      <ViewHeader
        id="sandbox-title"
        title="Sandbox"
        lede="Test a finance agent refund against the current policy. No money moves."
        sources={[]}
      />

      {unavailable && (
        <div className="mt-6">
          <Notice tone="warn" title="This server does not offer sandbox controls.">
            It is most likely running in production, where these endpoints do not exist. Nothing was changed.
          </Notice>
        </div>
      )}
      {note && <div className="mt-6"><Notice tone={note.tone} title={note.title}>{note.body}</Notice></div>}

      <div className="mt-6 grid overflow-hidden rounded-lg border border-rule bg-sheet lg:grid-cols-[40%_1fr]">
        <fieldset disabled={busy !== null || unavailable} className="min-w-0 p-5 sm:p-6">
          <legend className="sr-only">Refund amount</legend>
          <h2 className="mb-4 text-lg font-semibold">Refund amount</h2>
          {SCENARIOS.map(s => (
            <label key={s.kind} className={`mb-2 flex cursor-pointer items-center gap-3 rounded-md border p-3 ${choice.kind === s.kind ? 'border-ink bg-paper' : 'border-rule hover:bg-paper'}`}>
              <input type="radio" name="scenario" checked={choice.kind === s.kind}
                className="accent-ink" onChange={() => { setChoice(s); setResult(null); setNote(null); }} />
              <span>
                <span className="block font-semibold">{s.amount}</span>
                <span className="text-sm text-ink-mute">{s.title}</span>
              </span>
            </label>
          ))}
          <Button kind="primary" className="mt-3 w-full" onClick={() => void runScenario(choice.kind, choice.title)}>
            {busy?.startsWith('scenario-') ? 'Sending…' : 'Send proposal'}
          </Button>
        </fieldset>

        <section aria-live="polite" aria-label="Policy decision" className="min-w-0 border-t border-rule p-5 sm:p-6 lg:border-l lg:border-t-0">
          <h2 className="mb-4 text-lg font-semibold">Policy decision</h2>
          {!result && <p className="text-sm text-ink-mute">{busy?.startsWith('scenario-') ? 'Waiting for the gateway…' : 'Send a proposal to see the checks, decision and policy version.'}</p>}
          {result && d && meta && (
            <div className="break-words text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="mr-1 text-2xl">{formatMoney(result.data.proposal.amount, result.data.proposal.currency)}</strong>
                <Chip tone={meta.tone}>{meta.label}</Chip>
                {d.decision === 'allow' && typeof executed === 'boolean' && (
                  <Chip tone={executed ? 'auto' : 'block'}>{executed ? 'Executed' : 'Execution failed'}</Chip>
                )}
              </div>
              <p className="mt-1 text-ink-mute">{result.data.proposal.target_resource_id} · {d.agent_id}</p>
              <dl className="my-4 divide-y divide-rule border-y border-rule">
                {Object.entries({Identity: d.identity_verified, Safety: d.safety_guardrail_passed, Validation: d.validation_passed}).map(([label, ok]) => (
                  <div key={label} className="flex justify-between gap-2 py-2">
                    <dt>{label}</dt>
                    <dd className={ok ? 'text-auto' : 'text-ink-soft'}>{ok ? 'Passed' : 'Not confirmed'}</dd>
                  </div>
                ))}
              </dl>
              <p>{d.reason}</p>
              <p className="mt-2 text-xs text-ink-mute">Policy {d.policy_version}</p>
              {d.decision === 'require_human_approval' && (
                <a href={`#approvals?proposal=${encodeURIComponent(result.data.proposal.proposal_id)}`} className="mt-3 inline-flex min-h-touch items-center gap-2 font-semibold underline underline-offset-4">
                  Review this refund <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
            </div>
          )}
        </section>
      </div>

      <details className="mt-6">
        <summary className="cursor-pointer py-3 font-medium">Expense and reminder tests</summary>
        <ul className="m-0 list-none border-t border-rule p-0">
          {TOOLS.map((t) => (
            <li key={t.id} className="flex flex-col gap-3 border-b border-rule py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium">{t.label}</p>
                <p className="text-sm text-ink-mute">{t.hint}</p>
              </div>
              <Button disabled={unavailable || busy !== null} onClick={() => void runTool(t.label, t.id, t.run)} className="shrink-0 sm:w-40">
                {busy === t.id ? 'Running…' : 'Run'}
              </Button>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
