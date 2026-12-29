import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  buildBenchmarkCorpus,
  MossRelayRuntime,
  SCENARIOS,
  SEED_DOCUMENTS,
} from "@mossrelay/index";
import type { QueryResult, ScenarioDefinition, WorkflowStep } from "@mossrelay/types";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Code2,
  Database,
  Download,
  ExternalLink,
  GitBranch,
  History,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Undo2,
  Zap,
} from "lucide-react";

type PanelTab = "ledger" | "checkpoints" | "memory" | "sdk";

const STATUS_META: Record<
  WorkflowStep["status"],
  { label: string; cls: string; dot: string }
> = {
  pending: {
    label: "Pending",
    cls: "bg-slate-800/80 text-slate-300 border-slate-700",
    dot: "bg-slate-500",
  },
  running: {
    label: "Running",
    cls: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    dot: "bg-sky-400 animate-pulse",
  },
  completed: {
    label: "Completed",
    cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    dot: "bg-emerald-400",
  },
  invalidated: {
    label: "Invalidated",
    cls: "bg-amber-500/15 text-amber-300 border-amber-500/35",
    dot: "bg-amber-400",
  },
  blocked_approval: {
    label: "Needs Approval",
    cls: "bg-rose-500/15 text-rose-300 border-rose-500/35",
    dot: "bg-rose-400",
  },
  skipped: {
    label: "Skipped",
    cls: "bg-slate-800/60 text-slate-400 border-slate-700",
    dot: "bg-slate-600",
  },
};

function downloadJson(name: string, payload: string) {
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [corpusScale, setCorpusScale] = useState<"seed" | "1200">("seed");
  const [panelTab, setPanelTab] = useState<PanelTab>("ledger");
  const [interruptInput, setInterruptInput] = useState(
    SCENARIOS[0].suggestedInterrupt.constraint
  );
  const [searchQuery, setSearchQuery] = useState("eu-west-1 failover replica lag");
  const [alpha, setAlpha] = useState(0.6);
  const [searchRes, setSearchRes] = useState<QueryResult | null>(null);
  const [version, setVersion] = useState(0);
  const runtimeRef = useRef<MossRelayRuntime | null>(null);

  const scenario: ScenarioDefinition = SCENARIOS[scenarioIdx];

  const initRuntime = async (sc: ScenarioDefinition, scale: "seed" | "1200") => {
    const rt = new MossRelayRuntime(sc);
    const corpus = scale === "1200" ? buildBenchmarkCorpus(1200) : SEED_DOCUMENTS;
    await rt.init(corpus);
    runtimeRef.current = rt;
    setInterruptInput(sc.suggestedInterrupt.constraint);
    setSearchRes(rt.adapter.query(searchQuery, 5, alpha));
    setVersion((v) => v + 1);
  };

  useEffect(() => {
    initRuntime(scenario, corpusScale);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenarioIdx, corpusScale]);

  const rt = runtimeRef.current;
  const state = rt?.state;

  const stats = useMemo(() => {
    if (!state) {
      return { p50: 0, p95: 0, ckP95: 0, lastRecovery: 0, completed: 0 };
    }
    return {
      p50: MossRelayRuntime.percentile(state.metrics.retrievalSamplesMs, 50),
      p95: MossRelayRuntime.percentile(state.metrics.retrievalSamplesMs, 95),
      ckP95: MossRelayRuntime.percentile(state.metrics.checkpointSamplesMs, 95),
      lastRecovery:
        state.metrics.recoverySamplesMs[
          state.metrics.recoverySamplesMs.length - 1
        ] ?? 0,
      completed: state.steps.filter((s) => s.status === "completed").length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, version]);

  const handleRunNext = () => {
    if (!rt) return;
    rt.runNextStep();
    setSearchRes(rt.adapter.query(searchQuery, 5, alpha));
    setVersion((v) => v + 1);
  };

  const handleApprove = (stepId: string) => {
    if (!rt) return;
    rt.runNextStep({ approveStepId: stepId });
    setVersion((v) => v + 1);
  };

  const handleInterrupt = (textOverride?: string, tags?: string[]) => {
    if (!rt) return;
    const text = (textOverride ?? interruptInput).trim();
    if (!text) return;
    rt.interrupt(text, tags ?? scenario.suggestedInterrupt.affectedTags);
    setSearchRes(rt.adapter.query(text, 5, alpha));
    setSearchQuery(text.slice(0, 64));
    setVersion((v) => v + 1);
  };

  const handleRollback = (cpId: string) => {
    if (!rt) return;
    rt.rollbackToCheckpoint(cpId);
    setVersion((v) => v + 1);
  };

  const handleSearch = (q: string, a = alpha) => {
    setSearchQuery(q);
    setAlpha(a);
    if (!rt) return;
    setSearchRes(rt.adapter.query(q, 5, a));
  };

  const nextRunnable = rt?.getNextRunnableStep();

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#080C0F]/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center">
              <Zap className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-white tracking-tight">MossRelay</span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                  local-hybrid · &lt;10ms
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                Long-Horizon Agent with Checkpoints, Decision DAG &amp; Selective Interrupt Recovery
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="https://moss.dev/"
              target="_blank"
              rel="noreferrer"
              className="hidden md:inline-flex items-center gap-1 text-xs text-slate-400 hover:text-emerald-300 px-2.5 py-1.5"
            >
              Built for Moss <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://github.com/dhruv-sharma07/mossrelay"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700 text-slate-200"
            >
              <Code2 className="w-3.5 h-3.5 text-emerald-400" />
              GitHub
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 flex-1 space-y-5">
        {/* Scenario Switcher + Corpus Scale */}
        <section className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="flex flex-wrap gap-2">
            {SCENARIOS.map((sc, idx) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setScenarioIdx(idx)}
                className={`text-left px-3.5 py-2.5 rounded-xl border transition-all ${
                  scenarioIdx === idx
                    ? "bg-emerald-500/10 border-emerald-400/50 text-white"
                    : "bg-[#0D1318] border-slate-800 text-slate-400 hover:text-slate-200"
                }`}
              >
                <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-400">
                  {sc.badge}
                </div>
                <div className="text-xs font-semibold mt-0.5">{sc.title}</div>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">Index size:</span>
            <button
              type="button"
              onClick={() => setCorpusScale("seed")}
              className={`px-2.5 py-1.5 rounded-lg font-mono border ${
                corpusScale === "seed"
                  ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-200"
                  : "border-slate-800 text-slate-400"
              }`}
            >
              12 curated
            </button>
            <button
              type="button"
              onClick={() => setCorpusScale("1200")}
              className={`px-2.5 py-1.5 rounded-lg font-mono border ${
                corpusScale === "1200"
                  ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-200"
                  : "border-slate-800 text-slate-400"
              }`}
            >
              1,200 docs
            </button>
          </div>
        </section>

        {/* Measured Telemetry Strip */}
        {state && (
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              {
                label: "Retrieval p50",
                value: `${stats.p50.toFixed(2)} ms`,
                sub: "SLA < 10.0 ms",
                accent: "text-emerald-300",
              },
              {
                label: "Retrieval p95",
                value: `${stats.p95.toFixed(2)} ms`,
                sub: `${rt?.adapter.corpusSize ?? 0} indexed docs`,
                accent: stats.p95 < 10 ? "text-emerald-300" : "text-amber-300",
              },
              {
                label: "Checkpoint p95",
                value: `${stats.ckP95.toFixed(2)} ms`,
                sub: `${state.checkpoints.length} snapshots`,
                accent: "text-sky-300",
              },
              {
                label: "Interrupt Recovery",
                value: `${stats.lastRecovery.toFixed(2)} ms`,
                sub: `${state.metrics.totalInterrupts} event(s)`,
                accent: "text-amber-300",
              },
              {
                label: "Calls Avoided",
                value: `${state.metrics.redundantCallsAvoided}`,
                sub: "preserved on interrupt",
                accent: "text-emerald-300",
              },
              {
                label: "Safety & Secrets",
                value: `${state.metrics.blockedActions}/${state.metrics.secretsRedacted}`,
                sub: "blocked / redacted",
                accent: "text-rose-300",
              },
            ].map((k) => (
              <div key={k.label} className="card p-3.5">
                <div className="text-[11px] text-slate-400">{k.label}</div>
                <div className={`text-xl font-bold font-mono mt-0.5 ${k.accent}`}>
                  {k.value}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">{k.sub}</div>
              </div>
            ))}
          </section>
        )}

        {/* Main 2-Column Workbench */}
        {state && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Workflow Steps + Interrupt Console */}
            <div className="lg:col-span-7 space-y-4">
              <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">
                    Durable Workflow · {stats.completed}/{state.steps.length} Complete
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5 truncate max-w-md">
                    {state.goal}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!nextRunnable}
                    onClick={handleRunNext}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {nextRunnable ? `Run ${nextRunnable.id}` : "All Done"}
                  </button>
                  <button
                    type="button"
                    onClick={() => initRuntime(scenario, corpusScale)}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs border border-slate-700 text-slate-300 hover:text-white"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                </div>
              </div>

              {/* Steps List */}
              <div className="space-y-2.5">
                {state.steps.map((step) => {
                  const meta = STATUS_META[step.status];
                  return (
                    <div key={step.id} className="card p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2 justify-between">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700">
                            {step.id}
                          </span>
                          <span className="text-sm font-semibold text-white truncate">
                            {step.title}
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border ${meta.cls}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                          {meta.label}
                        </span>
                      </div>

                      <div className="font-mono text-[11px] text-slate-400 bg-[#080C0F] border border-slate-800/80 rounded-lg px-3 py-1.5 overflow-x-auto">
                        $ {step.command}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <GitBranch className="w-3 h-3" />
                          deps: {step.dependsOn.length ? step.dependsOn.join(", ") : "root"}
                        </span>
                        <span>·</span>
                        <span>risk: {step.risk}</span>
                        {step.contentHash && (
                          <>
                            <span>·</span>
                            <span className="font-mono text-slate-400">
                              #{step.contentHash}
                            </span>
                          </>
                        )}
                        {step.latency && (
                          <span className="ml-auto font-mono text-emerald-300">
                            ret {step.latency.retrievalMs.toFixed(2)}ms · tot{" "}
                            {step.latency.totalMs.toFixed(2)}ms
                          </span>
                        )}
                      </div>

                      {step.invalidatedReason && (
                        <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 flex items-start gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                          <span>{step.invalidatedReason}</span>
                        </div>
                      )}

                      {step.rationale && step.status !== "invalidated" && (
                        <p className="text-xs text-slate-300 leading-relaxed">
                          {step.rationale}
                        </p>
                      )}

                      {step.evidenceSnippets.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {step.evidenceSnippets.map((ev) => (
                            <span
                              key={ev.id}
                              className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20"
                              title={ev.text}
                            >
                              {ev.id} ({ev.score.toFixed(2)})
                            </span>
                          ))}
                        </div>
                      )}

                      {step.status === "blocked_approval" && (
                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleApprove(step.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Approve &amp; Execute {step.id}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Mid-Flight Interrupt Injector */}
              <div className="card p-4 border-amber-500/30 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                    <ShieldAlert className="w-4 h-4" />
                    Mid-Flight Interrupt &amp; Selective DAG Invalidation
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleInterrupt(
                        `${scenario.suggestedInterrupt.constraint} (debug key sk-demo1234567890abcdef)`
                      )
                    }
                    className="text-[11px] font-mono text-slate-400 hover:text-amber-300 underline"
                  >
                    + Test secret redaction
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={interruptInput}
                  onChange={(e) => setInterruptInput(e.target.value)}
                  className="w-full rounded-lg bg-[#080C0F] border border-slate-700 px-3 py-2 text-xs text-slate-200 outline-none focus:border-amber-400"
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-500">
                    Upserts constraint into hot index &amp; preserves unaffected completed steps.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleInterrupt()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 shrink-0"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    Inject Interrupt
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Ledger / Checkpoints / Memory / Live Moss SDK */}
            <div className="lg:col-span-5 card overflow-hidden">
              <div className="flex items-center border-b border-slate-800 overflow-x-auto">
                {(
                  [
                    ["ledger", `Ledger (${state.ledger.length})`, History],
                    ["checkpoints", `Checkpoints (${state.checkpoints.length})`, Clock],
                    ["memory", "Memory", Database],
                    ["sdk", "Moss SDK", Code2],
                  ] as const
                ).map(([k, lbl, Icon]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPanelTab(k)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-3 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                      panelTab === k
                        ? "border-emerald-400 text-emerald-300"
                        : "border-transparent text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="p-4 max-h-[680px] overflow-y-auto space-y-2.5">
                {panelTab === "ledger" && (
                  <>
                    <div className="flex justify-end pb-1">
                      <button
                        type="button"
                        onClick={() =>
                          downloadJson(
                            `${state.sessionId}-ledger.json`,
                            rt?.exportState() ?? "{}"
                          )
                        }
                        className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded border border-slate-700 text-slate-300 hover:text-white"
                      >
                        <Download className="w-3 h-3" />
                        Export Session JSON
                      </button>
                    </div>
                    {state.ledger.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-lg bg-[#080C0F] border border-slate-800/80 p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] uppercase text-emerald-400">
                            #{entry.seq} · {entry.kind.replace("_", " ")}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">
                            {entry.latencyMs.toFixed(2)} ms
                          </span>
                        </div>
                        <div className="font-medium text-slate-200">{entry.summary}</div>
                        <div className="text-[11px] text-slate-400">{entry.detail}</div>
                      </div>
                    ))}
                  </>
                )}

                {panelTab === "checkpoints" && (
                  <div className="space-y-2">
                    {[...state.checkpoints].reverse().map((cp) => (
                      <div
                        key={cp.id}
                        className="rounded-lg bg-[#080C0F] border border-slate-800 p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {cp.id} · {cp.label}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            hash #{cp.hash} · {cp.completedCount} done · {cp.invalidatedCount} inv
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRollback(cp.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium border border-slate-700 text-slate-300 hover:border-emerald-400 hover:text-emerald-300 shrink-0"
                        >
                          <Undo2 className="w-3 h-3" />
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {panelTab === "memory" && (
                  <div className="space-y-3">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        value={searchQuery}
                        onChange={(e) => handleSearch(e.target.value)}
                        placeholder="Query runbooks, postmortems, constraints..."
                        className="w-full pl-8 pr-3 py-2 rounded-lg text-xs bg-[#080C0F] border border-slate-700 text-slate-200 outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        Hybrid alpha: <code className="text-emerald-300">{alpha.toFixed(1)}</code>{" "}
                        (0=BM25, 1=vector)
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.1}
                        value={alpha}
                        onChange={(e) => handleSearch(searchQuery, Number(e.target.value))}
                        className="w-28 accent-emerald-400"
                      />
                    </div>
                    {searchRes && (
                      <div className="text-[11px] font-mono text-emerald-300 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {searchRes.hits.length} hits from {searchRes.corpusSize} docs in{" "}
                        {searchRes.latencyMs.toFixed(3)} ms
                      </div>
                    )}
                    <div className="space-y-2">
                      {searchRes?.hits.map((h) => (
                        <div
                          key={h.document.id}
                          className="rounded-lg bg-[#080C0F] border border-slate-800 p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between font-mono text-[10px]">
                            <span className="text-emerald-400">
                              {h.document.id} · {h.document.metadata.category}
                            </span>
                            <span className="text-slate-400">
                              score {h.score.toFixed(3)}
                            </span>
                          </div>
                          <p className="text-slate-300 leading-relaxed text-[11px]">
                            {h.document.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {panelTab === "sdk" && (
                  <div className="space-y-3 text-xs">
                    <p className="text-slate-300 leading-relaxed">
                      This browser workbench runs MossRelay&apos;s zero-dependency{" "}
                      <code className="font-mono text-emerald-300">local-hybrid</code>{" "}
                      runtime so anyone can test sub-10ms retrieval and interruption
                      recovery with zero keys. Once Moss Inference credits are attached,
                      set <code className="font-mono">MOSS_PROJECT_ID</code> and{" "}
                      <code className="font-mono">MOSS_PROJECT_KEY</code> to swap into live{" "}
                      <code className="font-mono text-emerald-300">moss/fastlane-1</code>:
                    </p>
                    <pre className="p-3 rounded-lg bg-[#080C0F] border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
                      {rt?.adapter.getLiveSnippet()}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-slate-800/70 py-4 px-6 text-center text-[11px] text-slate-500">
        MossRelay · MIT License · Built for Moss Inference Hackathon 2027 (Long-Horizon Agents) ·
        Honest mode: runs local-hybrid BM25+vector in-browser; live Moss cloud ready via env keys.
      </footer>
    </div>
  );
}
