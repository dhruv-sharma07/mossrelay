import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  buildBenchmarkCorpus,
  MossRelayRuntime,
  SCENARIOS,
  SEED_DOCUMENTS,
} from "@mossrelay/index";
import type { QueryResult, ScenarioDefinition, WorkflowStep } from "@mossrelay/types";
import {
  Download,
  ExternalLink,
  Play,
  RotateCcw,
  Search,
  Undo2,
} from "lucide-react";

type PanelTab = "ledger" | "checkpoints" | "memory" | "sdk";

const STATUS_META: Record<
  WorkflowStep["status"],
  { label: string; dot: string; text: string }
> = {
  pending: {
    label: "pending",
    dot: "bg-[#fafbf9] border-2 border-[#8c968e]",
    text: "text-[#56605a]",
  },
  running: {
    label: "running",
    dot: "bg-[#1f6feb] border-2 border-[#1f6feb]",
    text: "text-[#1f6feb]",
  },
  completed: {
    label: "done",
    dot: "bg-[#183d2e] border-2 border-[#183d2e]",
    text: "text-[#183d2e]",
  },
  invalidated: {
    label: "invalidated",
    dot: "bg-[#a64d14] border-2 border-[#a64d14]",
    text: "text-[#a64d14]",
  },
  blocked_approval: {
    label: "approval req.",
    dot: "bg-[#b42318] border-2 border-[#b42318]",
    text: "text-[#b42318]",
  },
  skipped: {
    label: "skipped",
    dot: "bg-[#c9d0c6] border-2 border-[#c9d0c6]",
    text: "text-[#56605a]",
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
      {/* Hardware Console Top Bar */}
      <header className="bg-[#183d2e] text-[#f3f6f2]">
        <div className="max-w-7xl mx-auto px-5 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="font-bold tracking-tight text-[16px]">mossrelay</span>
            <span className="text-[#9cb8aa] text-[12px] font-mono hidden sm:inline">
              / durable ops runtime · local-hybrid
            </span>
          </div>
          <div className="flex items-center gap-4 text-[12px]">
            <a
              href="https://moss.dev/"
              target="_blank"
              rel="noreferrer"
              className="hidden md:inline-flex items-center gap-1 text-[#c6d8cf] hover:text-white"
            >
              Moss Inference <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://github.com/dhruv-sharma07/mossrelay"
              target="_blank"
              rel="noreferrer"
              className="font-mono text-white underline decoration-[#6e9482] underline-offset-4 hover:decoration-white"
            >
              github/mossrelay
            </a>
          </div>
        </div>
      </header>

      {/* Scenario & Index Control Strip */}
      <div className="bg-[#e4e8e1] border-b border-[#c9d0c6]">
        <div className="max-w-7xl mx-auto px-5 py-2.5 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="flex flex-wrap gap-1.5">
            {SCENARIOS.map((sc, idx) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setScenarioIdx(idx)}
                className={`px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium transition-colors border ${
                  scenarioIdx === idx
                    ? "bg-[#183d2e] text-white border-[#183d2e]"
                    : "bg-[#fafbf9] text-[#1e2421] border-[#c9d0c6] hover:border-[#183d2e]"
                }`}
              >
                <span className="font-mono text-[10px] mr-1.5 opacity-75">
                  {sc.badge}
                </span>
                {sc.title}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-[4px] border border-[#b4beb1] bg-[#fafbf9] p-0.5 self-start lg:self-auto text-[11.5px] font-mono">
            <button
              type="button"
              onClick={() => setCorpusScale("seed")}
              className={`px-2.5 py-1 rounded-[3px] ${
                corpusScale === "seed" ? "bg-[#183d2e] text-white" : "text-[#56605a]"
              }`}
            >
              12 docs
            </button>
            <button
              type="button"
              onClick={() => setCorpusScale("1200")}
              className={`px-2.5 py-1 rounded-[3px] ${
                corpusScale === "1200" ? "bg-[#183d2e] text-white" : "text-[#56605a]"
              }`}
            >
              1,200 docs
            </button>
          </div>
        </div>
      </div>

      <main className="max-w-7xl w-full mx-auto px-5 py-5 flex-1 space-y-5">
        {/* Single Monospace Timing Readout Strip */}
        {state && (
          <section className="instrument flex flex-wrap divide-x divide-[#c9d0c6]">
            {[
              ["ret p50", `${stats.p50.toFixed(2)} ms`, "text-[#183d2e]"],
              ["ret p95", `${stats.p95.toFixed(2)} ms`, stats.p95 < 10 ? "text-[#183d2e]" : "text-[#a64d14]"],
              ["ckpt p95", `${stats.ckP95.toFixed(2)} ms`, "text-[#1e2421]"],
              ["recovery", `${stats.lastRecovery.toFixed(2)} ms`, "text-[#a64d14]"],
              ["calls saved", `${state.metrics.redundantCallsAvoided}`, "text-[#183d2e]"],
              ["blocked / redacted", `${state.metrics.blockedActions} / ${state.metrics.secretsRedacted}`, "text-[#1e2421]"],
            ].map(([label, val, cls]) => (
              <div key={label} className="px-4 py-3 flex-1 min-w-[125px]">
                <div className="text-[10.5px] font-mono uppercase text-[#56605a]">{label}</div>
                <div className={`text-[18px] font-mono font-medium mt-0.5 ${cls}`}>{val}</div>
              </div>
            ))}
          </section>
        )}

        {/* Main Split Workbench */}
        {state && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Connected Vertical Checkpoint Rail + Interrupt Strip */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#c9d0c6]">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono text-[#56605a]">
                    RUN · {stats.completed}/{state.steps.length} STEPS · {rt?.adapter.corpusSize ?? 0} INDEXED DOCS
                  </div>
                  <p className="text-[14px] font-medium text-[#1e2421] mt-0.5 truncate max-w-lg">
                    {state.goal}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!nextRunnable}
                    onClick={handleRunNext}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[4px] text-[12.5px] font-semibold bg-[#183d2e] hover:bg-[#275e48] disabled:bg-[#c9d0c6] disabled:text-[#56605a] text-white transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {nextRunnable ? `Execute ${nextRunnable.id}` : "Complete"}
                  </button>
                  <button
                    type="button"
                    onClick={() => initRuntime(scenario, corpusScale)}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-[4px] text-[12.5px] border border-[#b4beb1] bg-[#fafbf9] hover:border-[#183d2e] text-[#1e2421]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                </div>
              </div>

              {/* Connected Vertical Step Rail */}
              <ol className="space-y-3 list-none p-0 m-0">
                {state.steps.map((step) => {
                  const meta = STATUS_META[step.status];
                  return (
                    <li key={step.id} className="rail-line pl-9 relative">
                      <span
                        className={`absolute left-[5px] top-[14px] w-3.5 h-3.5 rounded-full z-10 ${meta.dot}`}
                        aria-hidden="true"
                      />
                      <div className="instrument p-3.5 space-y-2">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span className="font-mono text-[11.5px] font-medium text-[#56605a]">
                              {step.id}
                            </span>
                            <span className="text-[14px] font-semibold text-[#1e2421] truncate">
                              {step.title}
                            </span>
                          </div>
                          <span className={`font-mono text-[11px] uppercase ${meta.text}`}>
                            {meta.label}
                          </span>
                        </div>

                        <div className="font-mono text-[11.5px] bg-[#edf0eb] border border-[#d6dcd3] rounded-[3px] px-2.5 py-1.5 text-[#1e2421] overflow-x-auto">
                          $ {step.command}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#56605a]">
                          <span>deps:{step.dependsOn.length ? step.dependsOn.join(",") : "root"}</span>
                          <span>·</span>
                          <span>risk:{step.risk}</span>
                          {step.contentHash && <span>· #{step.contentHash}</span>}
                          {step.latency && (
                            <span className="ml-auto text-[#183d2e]">
                              ret {step.latency.retrievalMs.toFixed(2)}ms / tot {step.latency.totalMs.toFixed(2)}ms
                            </span>
                          )}
                        </div>

                        {step.invalidatedReason && (
                          <div className="text-[12px] text-[#a64d14] bg-[#fbf1ea] border-l-2 border-[#a64d14] px-3 py-1.5">
                            {step.invalidatedReason}
                          </div>
                        )}

                        {step.rationale && step.status !== "invalidated" && (
                          <p className="text-[12.5px] text-[#3f4742] leading-relaxed">
                            {step.rationale}
                          </p>
                        )}

                        {step.evidenceSnippets.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {step.evidenceSnippets.map((ev) => (
                              <span
                                key={ev.id}
                                className="font-mono text-[10.5px] px-1.5 py-0.5 bg-[#e6eee9] text-[#183d2e] rounded-[3px]"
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
                              className="px-3 py-1 rounded-[4px] text-[12px] font-semibold bg-[#b42318] hover:bg-[#912018] text-white"
                            >
                              Approve &amp; execute {step.id}
                            </button>
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>

              {/* Copper-Ruled Interrupt Injector */}
              <div className="instrument border-l-4 border-l-[#a64d14] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-[#a64d14]">
                    Mid-Flight Interrupt &amp; Selective Invalidation
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleInterrupt(
                        `${scenario.suggestedInterrupt.constraint} (debug key sk-demo1234567890abcdef)`
                      )
                    }
                    className="text-[11px] font-mono text-[#56605a] hover:text-[#a64d14] underline"
                  >
                    + test secret redaction
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={interruptInput}
                  onChange={(e) => setInterruptInput(e.target.value)}
                  className="w-full rounded-[4px] bg-white border border-[#c9d0c6] px-3 py-2 text-[12.5px] text-[#1e2421] focus:outline-none focus:border-[#a64d14]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11.5px] text-[#56605a]">
                    Upserts constraint into hot index; unaffected completed steps stay intact.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleInterrupt()}
                    className="px-3.5 py-1.5 rounded-[4px] text-[12.5px] font-semibold bg-[#a64d14] hover:bg-[#8a3f10] text-white"
                  >
                    Inject interrupt
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Tape / Ledger Inspector */}
            <aside className="lg:col-span-5 instrument overflow-hidden">
              <div className="flex items-center border-b border-[#c9d0c6] bg-[#edf0eb] overflow-x-auto">
                {(
                  [
                    ["ledger", `Ledger (${state.ledger.length})`],
                    ["checkpoints", `Checkpoints (${state.checkpoints.length})`],
                    ["memory", "Memory"],
                    ["sdk", "Moss SDK"],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPanelTab(k)}
                    className={`px-3.5 py-2.5 text-[12px] whitespace-nowrap border-b-2 transition-colors ${
                      panelTab === k
                        ? "border-[#183d2e] text-[#183d2e] font-semibold bg-[#fafbf9]"
                        : "border-transparent text-[#56605a] hover:text-[#1e2421]"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="p-4 max-h-[680px] overflow-y-auto">
                {panelTab === "ledger" && (
                  <div>
                    <div className="flex justify-end pb-2.5 border-b border-[#e4e8e1]">
                      <button
                        type="button"
                        onClick={() =>
                          downloadJson(`${state.sessionId}-ledger.json`, rt?.exportState() ?? "{}")
                        }
                        className="inline-flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 py-1 rounded-[4px] border border-[#b4beb1] text-[#1e2421] hover:border-[#183d2e]"
                      >
                        <Download className="w-3 h-3" />
                        Export JSON
                      </button>
                    </div>
                    <div className="divide-y divide-[#e4e8e1]">
                      {state.ledger.map((entry) => (
                        <div key={entry.id} className="py-2.5 text-[12px] space-y-0.5">
                          <div className="flex items-center justify-between font-mono text-[10.5px]">
                            <span className="text-[#183d2e] uppercase">
                              #{entry.seq} · {entry.kind.replace("_", " ")}
                            </span>
                            <span className="text-[#56605a]">{entry.latencyMs.toFixed(2)} ms</span>
                          </div>
                          <div className="font-semibold text-[#1e2421]">{entry.summary}</div>
                          <div className="text-[11.5px] text-[#56605a]">{entry.detail}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {panelTab === "checkpoints" && (
                  <div className="divide-y divide-[#e4e8e1]">
                    {[...state.checkpoints].reverse().map((cp) => (
                      <div key={cp.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-semibold text-[#1e2421] truncate">
                            {cp.id} · {cp.label}
                          </div>
                          <div className="text-[11px] font-mono text-[#56605a] mt-0.5">
                            #{cp.hash} · {cp.completedCount} done · {cp.invalidatedCount} inv
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRollback(cp.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] text-[11.5px] font-medium border border-[#183d2e] text-[#183d2e] hover:bg-[#183d2e] hover:text-white shrink-0"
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
                      <Search className="w-3.5 h-3.5 text-[#56605a] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        value={searchQuery}
                        onChange={(e) => handleSearch(e.target.value)}
                        placeholder="Query runbooks, postmortems, constraints…"
                        className="w-full pl-8 pr-3 py-1.5 rounded-[4px] text-[12.5px] bg-white border border-[#b4beb1] text-[#1e2421] focus:outline-none focus:border-[#183d2e]"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11.5px] text-[#56605a]">
                      <span>
                        Hybrid alpha: <code className="text-[#183d2e] font-semibold">{alpha.toFixed(1)}</code>{" "}
                        (0=BM25 · 1=vector)
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.1}
                        value={alpha}
                        onChange={(e) => handleSearch(searchQuery, Number(e.target.value))}
                        className="w-28 accent-[#183d2e]"
                      />
                    </div>
                    {searchRes && (
                      <div className="text-[11.5px] font-mono text-[#183d2e]">
                        {searchRes.hits.length} hits from {searchRes.corpusSize} docs · {searchRes.latencyMs.toFixed(3)} ms
                      </div>
                    )}
                    <div className="divide-y divide-[#e4e8e1] border-t border-[#e4e8e1]">
                      {searchRes?.hits.map((h) => (
                        <div key={h.document.id} className="py-2.5 space-y-1">
                          <div className="flex justify-between font-mono text-[10.5px]">
                            <span className="text-[#183d2e] font-medium">
                              {h.document.id} · {h.document.metadata.category}
                            </span>
                            <span className="text-[#56605a]">{h.score.toFixed(3)}</span>
                          </div>
                          <p className="text-[12px] text-[#3f4742] leading-relaxed">
                            {h.document.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {panelTab === "sdk" && (
                  <div className="space-y-3 text-[12.5px]">
                    <p className="text-[#3f4742] leading-relaxed">
                      Runs the zero-dependency <code className="text-[#183d2e]">local-hybrid</code> runtime in-browser. Set <code>MOSS_PROJECT_ID</code> and <code>MOSS_PROJECT_KEY</code> to connect live <code>moss/fastlane-1</code>:
                    </p>
                    <pre className="p-3 rounded-[4px] bg-[#edf0eb] border border-[#c9d0c6] text-[11px] font-mono text-[#1e2421] overflow-x-auto leading-relaxed">
                      {rt?.adapter.getLiveSnippet()}
                    </pre>
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}
      </main>

      <footer className="border-t border-[#c9d0c6] py-4 px-5 text-center text-[11.5px] text-[#56605a]">
        MossRelay · MIT License · Moss Inference Hackathon 2027 · Local-hybrid BM25 + vector in-browser; live Moss cloud via env keys.
      </footer>
    </div>
  );
}
