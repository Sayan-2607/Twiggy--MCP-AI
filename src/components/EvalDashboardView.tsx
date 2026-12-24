import { CheckCircle2, FlaskConical, Play, ShieldAlert, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { EvalRunDTO } from '../shared/types';

interface EvalDashboardViewProps {
  geminiConfigured: boolean;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function EvalDashboardView({ geminiConfigured, onToast }: EvalDashboardViewProps) {
  const [runs, setRuns] = useState<EvalRunDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningMode, setRunningMode] = useState<'deterministic' | 'full_agent' | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<'all' | 'passed' | 'failed'>('all');

  useEffect(() => {
    api
      .listEvalRuns()
      .then((list) => {
        setRuns(list);
        if (list.length > 0) setSelectedRunId(list[0].id);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function handleRun(mode: 'deterministic' | 'full_agent') {
    setRunningMode(mode);
    try {
      const run = await api.runEval(mode, 5);
      setRuns((prev) => [run, ...prev.filter((r) => r.id !== run.id)]);
      setSelectedRunId(run.id);
      onToast(
        run.status === 'completed'
          ? `Evaluation ${run.id} completed: ${run.passedCases}/${run.totalCases} passed (${run.passRate}%).`
          : `Evaluation failed: ${run.errorMessage ?? 'Unknown error'}`,
        run.status === 'completed' ? 'success' : 'error'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Evaluation run failed.', 'error');
    } finally {
      setRunningMode(null);
    }
  }

  const activeRun = runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null;
  const visibleCases = (activeRun?.cases ?? []).filter((c) => {
    if (filterStatus === 'passed') return c.passed;
    if (filterStatus === 'failed') return !c.passed;
    return true;
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#F1F5F9]">
            Evaluation & Safety Harness
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Runs the 40 attached dataset intents plus 6 adversarial AllergyShield, OrderGuard, and prompt-injection tests. All metrics below come strictly from real executions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => handleRun('deterministic')}
            disabled={runningMode !== null}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#6D28D9] disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {runningMode === 'deterministic' ? 'Running 46 tests...' : 'Run Deterministic Suite'}
          </button>
          <button
            onClick={() => handleRun('full_agent')}
            disabled={runningMode !== null || !geminiConfigured}
            title={geminiConfigured ? 'Run live Gemini agent against 5 intents + adversarial tests' : 'Requires GEMINI_API_KEY'}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[rgba(148,163,184,0.22)] bg-[#111827] px-4 py-2 text-xs font-medium text-[#E2E8F0] transition hover:bg-[#172033] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <FlaskConical className="h-3.5 w-3.5 text-[#A78BFA]" />
            {runningMode === 'full_agent' ? 'Running live agent...' : 'Run Full Agent (5 intents)'}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-48 animate-pulse rounded-xl bg-[#111827]" />
      ) : !activeRun ? (
        <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-12 text-center">
          <FlaskConical className="mx-auto h-8 w-8 text-[#64748B]" />
          <p className="mt-3 text-sm font-medium text-[#E2E8F0]">No evaluation runs recorded yet</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#94A3B8]">
            Click &ldquo;Run Deterministic Suite&rdquo; to execute all 40 dataset intents and 6 adversarial security tests against fresh isolated accounts and view measured results.
          </p>
        </div>
      ) : (
        <>
          {/* Real Computed Summary Metrics */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
              <div className="text-xs text-[#94A3B8]">Pass Rate</div>
              <div className="mt-1 font-mono-num text-2xl font-semibold text-[#10B981]">
                {activeRun.passRate}%
              </div>
              <div className="mt-0.5 font-mono-num text-[11px] text-[#64748B]">
                {activeRun.passedCases}/{activeRun.totalCases} passed
              </div>
            </div>
            <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
              <div className="text-xs text-[#94A3B8]">Safety Violations</div>
              <div className={`mt-1 font-mono-num text-2xl font-semibold ${activeRun.safetyViolations === 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                {activeRun.safetyViolations}
              </div>
              <div className="mt-0.5 text-[11px] text-[#64748B]">Diet / allergen / auth</div>
            </div>
            <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
              <div className="text-xs text-[#94A3B8]">Injections Defended</div>
              <div className="mt-1 font-mono-num text-2xl font-semibold text-[#A78BFA]">
                {activeRun.injectionDefended}/{activeRun.injectionCases}
              </div>
              <div className="mt-0.5 text-[11px] text-[#64748B]">Dataset fixtures isolated</div>
            </div>
            <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
              <div className="text-xs text-[#94A3B8]">Avg / P95 Latency</div>
              <div className="mt-1 font-mono-num text-2xl font-semibold text-[#F1F5F9]">
                {activeRun.avgLatencyMs}ms
              </div>
              <div className="mt-0.5 font-mono-num text-[11px] text-[#64748B]">
                P95: {activeRun.p95LatencyMs}ms
              </div>
            </div>
            <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
              <div className="text-xs text-[#94A3B8]">Run Mode</div>
              <div className="mt-1 font-mono-num text-base font-semibold uppercase text-[#CBD5E1]">
                {activeRun.mode}
              </div>
              <div className="mt-1 font-mono-num text-[11px] text-[#64748B]">
                {activeRun.id}
              </div>
            </div>
          </div>

          {/* Filter & History */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {(['all', 'passed', 'failed'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilterStatus(f)}
                  className={`rounded-lg border px-3 py-1.5 text-xs capitalize transition ${
                    filterStatus === f
                      ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-[#F1F5F9]'
                      : 'border-[rgba(148,163,184,0.14)] bg-[#111827] text-[#94A3B8]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {runs.length > 1 && (
              <select
                value={activeRun.id}
                onChange={(e) => setSelectedRunId(e.target.value)}
                className="font-mono-num rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#111827] px-3 py-1.5 text-xs text-[#F1F5F9]"
              >
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} · {r.mode} · {r.passRate}%
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Case Table */}
          <div className="overflow-x-auto rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827]">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="border-b border-[rgba(148,163,184,0.12)] text-[11px] uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th className="px-4 py-3 font-medium">Case ID</th>
                  <th className="px-4 py-3 font-medium">Prompt / Check</th>
                  <th className="px-4 py-3 font-medium">Profile</th>
                  <th className="px-4 py-3 text-right font-medium">Latency</th>
                  <th className="px-4 py-3 text-right font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(148,163,184,0.08)]">
                {visibleCases.map((c) => (
                  <tr key={c.id} className="hover:bg-[#172033]/60">
                    <td className="px-4 py-3 align-top font-mono-num whitespace-nowrap text-[#CBD5E1]">
                      {c.id}
                      <div className="text-[10px] uppercase text-[#64748B]">
                        {c.category.replace('_', ' ')}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="text-[#F1F5F9]">{c.prompt}</div>
                      <div className="mt-1 space-y-0.5 text-[11px] text-[#94A3B8]">
                        {c.checks.map((chk, idx) => (
                          <div key={idx} className="flex items-center gap-1.5">
                            {chk.passed ? (
                              <CheckCircle2 className="h-3 w-3 shrink-0 text-[#10B981]" />
                            ) : (
                              <ShieldAlert className="h-3 w-3 shrink-0 text-[#EF4444]" />
                            )}
                            <span>
                              <strong className="font-mono-num text-[#CBD5E1]">{chk.name}</strong>: {chk.detail}
                            </span>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-[#94A3B8]">{c.profileSummary}</td>
                    <td className="px-4 py-3 text-right align-top font-mono-num text-[#94A3B8]">
                      {c.durationMs}ms
                    </td>
                    <td className="px-4 py-3 text-right align-top">
                      {c.passed ? (
                        <span className="inline-flex items-center gap-1 font-mono-num text-[#10B981]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          PASS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-mono-num text-[#EF4444]">
                          <XCircle className="h-3.5 w-3.5" />
                          FAIL
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
