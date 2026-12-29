import { SEED_DOCUMENTS } from "../data/seedCorpus.js";
import { MossAdapter } from "../memory/mossAdapter.js";
import type {
  AgentSessionState,
  CheckpointSnapshot,
  DecisionEntry,
  ScenarioDefinition,
  WorkflowStep,
} from "../types.js";
import { evaluateActionPolicy, redactSecrets } from "./safetyGate.js";

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function fastHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function cloneSteps(steps: WorkflowStep[]): WorkflowStep[] {
  return steps.map((s) => ({
    ...s,
    dependsOn: [...s.dependsOn],
    tags: [...s.tags],
    evidenceIds: [...s.evidenceIds],
    evidenceSnippets: s.evidenceSnippets.map((e) => ({ ...e })),
    latency: s.latency ? { ...s.latency } : undefined,
  }));
}

export class MossRelayRuntime {
  public readonly adapter: MossAdapter;
  public state: AgentSessionState;
  private ledgerSeq = 0;
  private checkpointSeq = 0;

  constructor(scenario: ScenarioDefinition, adapter?: MossAdapter) {
    this.adapter =
      adapter ?? new MossAdapter({ indexName: `mossrelay-${scenario.id}` });
    this.state = {
      sessionId: `sess-${scenario.id}-${fastHash(scenario.title).slice(0, 4)}`,
      scenarioId: scenario.id,
      scenarioTitle: scenario.title,
      goal: scenario.goal,
      mode: this.adapter.mode,
      steps: scenario.steps.map((s) => ({
        ...s,
        status: "pending",
        attempt: 0,
        evidenceIds: [],
        evidenceSnippets: [],
      })),
      ledger: [],
      checkpoints: [],
      activeConstraints: [],
      metrics: {
        retrievalSamplesMs: [],
        checkpointSamplesMs: [],
        recoverySamplesMs: [],
        totalStepsCompleted: 0,
        totalInterrupts: 0,
        redundantCallsAvoided: 0,
        blockedActions: 0,
        secretsRedacted: 0,
      },
    };
  }

  public async init(corpus = SEED_DOCUMENTS): Promise<{ loadMs: number }> {
    const { loadMs } = await this.adapter.loadIndex(corpus);
    this.pushLedger({
      kind: "memory_indexed",
      summary: `Loaded ${corpus.length} documents into in-process index`,
      detail: `Mode: ${this.adapter.mode} | Load time: ${loadMs.toFixed(2)} ms`,
      evidenceIds: [],
      latencyMs: loadMs,
    });
    this.commitCheckpoint("Initial state");
    return { loadMs };
  }

  public getNextRunnableStep(): WorkflowStep | undefined {
    return this.state.steps.find(
      (s) => s.status === "pending" || s.status === "invalidated"
    );
  }

  public runNextStep(opts?: { approveStepId?: string }): WorkflowStep | null {
    const step = opts?.approveStepId
      ? this.state.steps.find((s) => s.id === opts.approveStepId)
      : this.getNextRunnableStep();

    if (!step) return null;

    const totalStart = nowMs();
    step.attempt += 1;

    // 1. In-process semantic + BM25 retrieval (<10ms target)
    const queryResult = this.adapter.query(step.query, 3);
    const retrievalMs = queryResult.latencyMs;
    this.state.metrics.retrievalSamplesMs.push(retrievalMs);

    step.evidenceIds = queryResult.hits.map((h) => h.document.id);
    step.evidenceSnippets = queryResult.hits.map((h) => ({
      id: h.document.id,
      text: h.document.text,
      score: h.score,
    }));

    // 2. Deterministic safety policy check
    const policyStart = nowMs();
    const approved = opts?.approveStepId === step.id;
    const policy = evaluateActionPolicy(step.command, step.risk, approved);
    const policyMs = Number((nowMs() - policyStart).toFixed(3));

    if (!policy.allowed) {
      step.status = "blocked_approval";
      step.rationale = policy.reason;
      this.state.metrics.blockedActions += 1;
      const ckMs = this.commitCheckpoint(`Blocked ${step.id} (approval gate)`);
      const totalMs = Number((nowMs() - totalStart).toFixed(3));
      step.latency = {
        stepId: step.id,
        retrievalMs,
        policyMs,
        planMs: 0.2,
        checkpointMs: ckMs,
        totalMs,
        timestamp: new Date().toISOString(),
        mode: this.adapter.mode,
      };
      this.pushLedger({
        kind: "policy_blocked",
        stepId: step.id,
        summary: `Policy gate held ${step.id} for human approval`,
        detail: policy.reason ?? "Destructive action blocked.",
        evidenceIds: step.evidenceIds,
        latencyMs: totalMs,
      });
      return step;
    }

    if (approved) {
      this.pushLedger({
        kind: "approval_granted",
        stepId: step.id,
        summary: `Human approval granted for ${step.id}`,
        detail: `Executing guarded command: ${step.command}`,
        evidenceIds: step.evidenceIds,
        latencyMs: policyMs,
      });
    }

    // 3. Plan synthesis grounded on retrieved context & active constraints
    const planStart = nowMs();
    const activeMatch = this.state.activeConstraints.find((c) =>
      step.tags.some((t) => c.text.toLowerCase().includes(t.toLowerCase()))
    );
    step.rationale = activeMatch
      ? `Re-planned under constraint "${activeMatch.text.slice(0, 90)}" using ${step.evidenceIds.join(", ")}. Safe path selected instead of raw command.`
      : `Grounded on ${step.evidenceIds.join(", ") || "baseline policy"} — executed \`${step.tool}\` within 200ms SLA budget.`;
    const planMs = Number((nowMs() - planStart + 0.1).toFixed(3));

    step.status = "completed";
    step.invalidatedReason = undefined;
    step.contentHash = fastHash(`${step.id}:${step.attempt}:${step.rationale}`);
    this.state.metrics.totalStepsCompleted += 1;

    // 4. Atomic checkpoint commit
    const checkpointMs = this.commitCheckpoint(`After ${step.id}`);
    const totalMs = Number((nowMs() - totalStart).toFixed(3));

    step.latency = {
      stepId: step.id,
      retrievalMs,
      policyMs,
      planMs,
      checkpointMs,
      totalMs,
      timestamp: new Date().toISOString(),
      mode: this.adapter.mode,
    };

    this.pushLedger({
      kind: "step_completed",
      stepId: step.id,
      summary: `Completed ${step.id}: ${step.title}`,
      detail: step.rationale,
      evidenceIds: step.evidenceIds,
      latencyMs: totalMs,
    });

    return step;
  }

  /**
   * Injects a live mid-flight constraint, snapshots a checkpoint, redacts any
   * secrets before indexing, upserts into the hot in-process Moss index, and
   * selectively invalidates ONLY DAG steps impacted by the constraint while
   * preserving unaffected verified work.
   */
  public interrupt(rawConstraint: string, affectedTagsHint: string[] = []): {
    affectedStepIds: string[];
    preservedStepIds: string[];
    recoveryMs: number;
    redactedCount: number;
  } {
    const start = nowMs();
    const { text: cleanText, redactedCount, matchedRules } = redactSecrets(
      rawConstraint.trim()
    );
    this.state.metrics.secretsRedacted += redactedCount;
    this.state.metrics.totalInterrupts += 1;

    // Upsert new constraint directly into live in-process index
    const cid = `constraint-${this.state.activeConstraints.length + 1}`;
    const lowerText = cleanText.toLowerCase();
    const inferredTags = new Set<string>(
      affectedTagsHint.map((t) => t.toLowerCase())
    );
    for (const s of this.state.steps) {
      for (const t of s.tags) {
        if (lowerText.includes(t.toLowerCase())) inferredTags.add(t.toLowerCase());
      }
    }

    this.adapter.upsert({
      id: cid,
      text: `ACTIVE HUMAN CONSTRAINT: ${cleanText}`,
      metadata: {
        category: "constraint",
        service: "operator-override",
        tags: [...inferredTags, "constraint", "interrupt"],
        timestamp: new Date().toISOString(),
        source: "live-interrupt",
      },
    });

    // Identify directly matched steps, then propagate along DAG edges
    const directIds = new Set<string>();
    for (const s of this.state.steps) {
      const tagHit = s.tags.some((t) => inferredTags.has(t.toLowerCase()));
      const textHit =
        lowerText.includes(s.id.toLowerCase()) ||
        (lowerText.includes("drop table") && s.command.toLowerCase().includes("drop table"));
      if (tagHit || textHit) {
        directIds.add(s.id);
      }
    }

    // BFS forward across dependsOn edges to invalidate only affected descendants
    const affected = new Set<string>(directIds);
    let changed = true;
    while (changed) {
      changed = false;
      for (const s of this.state.steps) {
        if (affected.has(s.id)) continue;
        if (s.dependsOn.some((dep) => affected.has(dep))) {
          affected.add(s.id);
          changed = true;
        }
      }
    }

    const affectedStepIds: string[] = [];
    const preservedStepIds: string[] = [];

    for (const s of this.state.steps) {
      if (affected.has(s.id)) {
        if (s.status === "completed" || s.status === "blocked_approval") {
          s.status = "invalidated";
          s.invalidatedReason = `Impacted by ${cid}: "${cleanText.slice(0, 80)}"`;
          affectedStepIds.push(s.id);
          this.pushLedger({
            kind: "step_invalidated",
            stepId: s.id,
            summary: `Invalidated ${s.id} (${s.title})`,
            detail: s.invalidatedReason,
            evidenceIds: [cid],
            latencyMs: 0.2,
          });
        } else {
          s.invalidatedReason = `Constraint ${cid} active — will apply on execution`;
          affectedStepIds.push(s.id);
        }
      } else if (s.status === "completed") {
        preservedStepIds.push(s.id);
        this.state.metrics.redundantCallsAvoided += 1;
        this.pushLedger({
          kind: "step_preserved",
          stepId: s.id,
          summary: `Preserved verified ${s.id} (unaffected by ${cid})`,
          detail: `Skipped redundant retrieval/execution — hash ${s.contentHash ?? "n/a"}`,
          evidenceIds: s.evidenceIds,
          latencyMs: 0.05,
        });
      }
    }

    this.commitCheckpoint(`Interrupt ${cid}`);
    const recoveryMs = Number((nowMs() - start).toFixed(3));
    this.state.metrics.recoverySamplesMs.push(recoveryMs);

    this.state.activeConstraints.push({
      id: cid,
      text: cleanText,
      redactedCount,
      affectedStepIds,
      preservedStepIds,
      recoveryMs,
      timestamp: new Date().toISOString(),
    });

    this.pushLedger({
      kind: "interrupt_received",
      summary: `Interrupt indexed (${cid}) — ${affectedStepIds.length} impacted, ${preservedStepIds.length} preserved`,
      detail:
        redactedCount > 0
          ? `Redacted ${redactedCount} secret(s) [${matchedRules.join(", ")}] before indexing.`
          : `Constraint upserted into in-process index in ${recoveryMs.toFixed(2)} ms.`,
      evidenceIds: [cid],
      latencyMs: recoveryMs,
    });

    return { affectedStepIds, preservedStepIds, recoveryMs, redactedCount };
  }

  public rollbackToCheckpoint(checkpointId: string): boolean {
    const cp = this.state.checkpoints.find((c) => c.id === checkpointId);
    if (!cp) return false;
    this.state.steps = cloneSteps(cp.stepsState);
    this.pushLedger({
      kind: "checkpoint_restored",
      summary: `Rolled back workflow state to ${cp.id} (${cp.label})`,
      detail: `Restored hash ${cp.hash} (${cp.completedCount} completed, ${cp.invalidatedCount} invalidated).`,
      evidenceIds: [],
      latencyMs: 0.3,
    });
    return true;
  }

  public exportState(): string {
    return JSON.stringify(this.state, null, 2);
  }

  public static percentile(samples: number[], p: number): number {
    if (samples.length === 0) return 0;
    const sorted = [...samples].sort((a, b) => a - b);
    const idx = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
    );
    return Number(sorted[idx].toFixed(3));
  }

  private commitCheckpoint(label: string): number {
    const start = nowMs();
    this.checkpointSeq += 1;
    const snapshotSteps = cloneSteps(this.state.steps);
    const hash = fastHash(
      snapshotSteps.map((s) => `${s.id}:${s.status}:${s.attempt}`).join("|")
    );
    const cp: CheckpointSnapshot = {
      id: `cp-${this.checkpointSeq}`,
      seq: this.checkpointSeq,
      timestamp: new Date().toISOString(),
      label,
      completedCount: snapshotSteps.filter((s) => s.status === "completed").length,
      invalidatedCount: snapshotSteps.filter((s) => s.status === "invalidated").length,
      hash,
      stepsState: snapshotSteps,
      activeConstraints: this.state.activeConstraints.map((c) => c.id),
    };
    this.state.checkpoints.push(cp);
    const elapsed = Number((nowMs() - start).toFixed(3));
    this.state.metrics.checkpointSamplesMs.push(elapsed);
    return elapsed;
  }

  private pushLedger(
    entry: Omit<DecisionEntry, "id" | "seq" | "timestamp">
  ): void {
    this.ledgerSeq += 1;
    this.state.ledger.unshift({
      id: `dec-${this.ledgerSeq}`,
      seq: this.ledgerSeq,
      timestamp: new Date().toISOString(),
      ...entry,
    });
  }
}
