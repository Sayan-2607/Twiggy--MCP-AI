import { Play, ShieldCheck, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, getMaskedTokenPreview } from '../lib/api';
import type { McpToolSchema } from '../shared/types';

interface McpConsoleViewProps {
  onCartChanged: () => Promise<void>;
}

const SAMPLE_ARGS: Record<string, string> = {
  search_restaurants: JSON.stringify({ city: 'Bengaluru', openOnly: true, limit: 5 }, null, 2),
  get_menu: JSON.stringify({ restaurantId: 'R001', safeOnly: true }, null, 2),
  add_to_cart: JSON.stringify({ dishId: 'D0001', quantity: 1 }, null, 2),
  view_cart: JSON.stringify({}, null, 2),
  preview_order: JSON.stringify({}, null, 2),
  place_order: JSON.stringify({ confirmationId: '<confirmationId_from_preview_order>', highValueConfirmed: false }, null, 2),
  track_order: JSON.stringify({ orderId: '<order_id>' }, null, 2),
  cancel_order: JSON.stringify({ orderId: '<order_id>', reason: 'Changed my mind' }, null, 2),
};

export function McpConsoleView({ onCartChanged }: McpConsoleViewProps) {
  const [tools, setTools] = useState<McpToolSchema[]>([]);
  const [endpointInfo, setEndpointInfo] = useState<{ endpoint: string; transport: string; authScheme: string } | null>(null);
  const [selectedTool, setSelectedTool] = useState<string>('search_restaurants');
  const [argsText, setArgsText] = useState<string>(SAMPLE_ARGS.search_restaurants);
  const [running, setRunning] = useState(false);
  const [response, setResponse] = useState<{ ok: boolean; durationMs: number; result: unknown } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getMcpTools()
      .then((res) => {
        setTools(res.tools);
        setEndpointInfo({
          endpoint: res.endpoint,
          transport: res.transport,
          authScheme: res.authScheme,
        });
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load MCP tools.'));
  }, []);

  function selectTool(name: string) {
    setSelectedTool(name);
    setArgsText(SAMPLE_ARGS[name] ?? '{}');
    setResponse(null);
    setError(null);
  }

  async function handleRun() {
    setError(null);
    let parsed: Record<string, unknown> = {};
    try {
      parsed = argsText.trim() ? (JSON.parse(argsText) as Record<string, unknown>) : {};
    } catch {
      setError('Arguments must be valid JSON.');
      return;
    }
    setRunning(true);
    try {
      const res = await api.executeMcpTool(selectedTool, parsed);
      setResponse({ ok: res.ok, durationMs: res.durationMs, result: res.result });
      if (['add_to_cart', 'place_order'].includes(selectedTool)) {
        onCartChanged().catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tool execution failed.');
    } finally {
      setRunning(false);
    }
  }

  const activeSchema = tools.find((t) => t.name === selectedTool);
  const maskedToken = getMaskedTokenPreview();

  const curlSnippet = `curl -X POST "${typeof window !== 'undefined' ? window.location.origin : ''}/mcp" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\
  -H "Authorization: Bearer <YOUR_BEARER_TOKEN>" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#F1F5F9]">
            MCP Developer Console
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Inspect and execute the exact same 8 tools exposed over remote Streamable HTTP at{' '}
            <span className="font-mono-num text-[#C4B5FD]">/mcp</span>.
          </p>
        </div>
        <div className="rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#111827] px-3.5 py-2 text-xs">
          <span className="text-[#64748B]">Session token (masked): </span>
          <span className="font-mono-num text-[#CBD5E1]">{maskedToken}</span>
        </div>
      </div>

      {endpointInfo && (
        <div className="grid gap-3 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4 text-xs md:grid-cols-3">
          <div>
            <div className="text-[#64748B]">Endpoint</div>
            <div className="mt-1 font-mono-num text-[#F1F5F9]">{endpointInfo.endpoint}</div>
          </div>
          <div>
            <div className="text-[#64748B]">Transport</div>
            <div className="mt-1 text-[#F1F5F9]">{endpointInfo.transport}</div>
          </div>
          <div>
            <div className="text-[#64748B]">Authentication</div>
            <div className="mt-1 font-mono-num text-[#10B981]">{endpointInfo.authScheme}</div>
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Tool List */}
        <div className="space-y-2 lg:col-span-4">
          {tools.map((tool) => {
            const active = selectedTool === tool.name;
            return (
              <button
                key={tool.name}
                onClick={() => selectTool(tool.name)}
                className={`w-full rounded-xl border p-3.5 text-left transition ${
                  active
                    ? 'border-[#7C3AED] bg-[#7C3AED]/10'
                    : 'border-[rgba(148,163,184,0.14)] bg-[#111827] hover:bg-[#172033]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Terminal className="h-3.5 w-3.5 text-[#A78BFA]" />
                  <span className="font-mono-num text-sm font-medium text-[#F1F5F9]">
                    {tool.name}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#94A3B8]">
                  {tool.safetyLayer}
                </p>
              </button>
            );
          })}
        </div>

        {/* Runner */}
        <div className="space-y-5 lg:col-span-8">
          <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-mono-num text-lg font-semibold text-[#C4B5FD]">
                  {selectedTool}
                </h2>
                <p className="mt-1 text-xs text-[#94A3B8]">{activeSchema?.description}</p>
              </div>
              <button
                onClick={handleRun}
                disabled={running}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {running ? 'Executing...' : 'Run Tool'}
              </button>
            </div>

            <div className="mt-4">
              <label className="mb-1.5 block text-xs text-[#94A3B8]">JSON Arguments</label>
              <textarea
                rows={7}
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                spellCheck={false}
                className="font-mono-num w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] p-3 text-xs text-[#E2E8F0] focus:border-[#7C3AED] focus:outline-none"
              />
            </div>

            {error && (
              <div className="mt-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]">
                {error}
              </div>
            )}

            {response && (
              <div className="mt-4">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className={response.ok ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                    {response.ok ? 'OK — Tool succeeded' : 'BLOCKED — Safety / validation response'}
                  </span>
                  <span className="font-mono-num text-[#64748B]">{response.durationMs}ms</span>
                </div>
                <pre className="font-mono-num max-h-80 overflow-auto rounded-lg border border-[rgba(148,163,184,0.14)] bg-[#0B0F19] p-3 text-[11px] text-[#CBD5E1]">
                  {JSON.stringify(response.result, null, 2)}
                </pre>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              <ShieldCheck className="h-4 w-4 text-[#10B981]" />
              External MCP Client Example
            </div>
            <pre className="font-mono-num mt-3 overflow-x-auto rounded-lg border border-[rgba(148,163,184,0.12)] bg-[#0B0F19] p-3 text-[11px] text-[#CBD5E1]">
              {curlSnippet}
            </pre>
            <p className="mt-2 text-[11px] text-[#64748B]">
              Raw bearer tokens are never logged or printed in this console. Provision isolated evaluation tokens via <span className="font-mono-num">POST /api/eval/token</span>.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
