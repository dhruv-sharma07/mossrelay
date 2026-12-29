export type RuntimeMode = "local-hybrid" | "moss-cloud";

export type StepStatus =
  | "pending"
  | "running"
  | "completed"
  | "invalidated"
  | "blocked_approval"
  | "skipped";

export type StepRisk = "safe" | "guarded" | "destructive";

export interface MemoryDocument {
  id: string;
  text: string;
  metadata: {
    category: "runbook" | "postmortem" | "policy" | "constraint" | "decision" | "topology";
    service: string;
    region?: string;
    tags: string[];
    timestamp: string;
    source: string;
  };
}

export interface SearchHit {
  document: MemoryDocument;
  score: number;
  bm25Score: number;
  vectorScore: number;
}

export interface QueryResult {
  hits: SearchHit[];
  latencyMs: number;
  mode: RuntimeMode;
  alpha: number;
  corpusSize: number;
}

export interface LatencySpan {
  stepId: string;
  retrievalMs: number;
  policyMs: number;
  planMs: number;
  checkpointMs: number;
  totalMs: number;
  timestamp: string;
  mode: RuntimeMode;
}

export interface WorkflowStep {
  id: string;
  order: number;
  title: string;
  query: string;
  tool: string;
  command: string;
  dependsOn: string[];
  tags: string[];
  risk: StepRisk;
  status: StepStatus;
  attempt: number;
  rationale?: string;
  evidenceIds: string[];
  evidenceSnippets: Array<{ id: string; text: string; score: number }>;
  latency?: LatencySpan;
  invalidatedReason?: string;
  contentHash?: string;
}

export interface DecisionEntry {
  id: string;
  seq: number;
  timestamp: string;
  kind:
    | "step_completed"
    | "interrupt_received"
    | "step_invalidated"
    | "step_preserved"
    | "policy_blocked"
    | "approval_granted"
    | "checkpoint_restored"
    | "memory_indexed";
  stepId?: string;
  summary: string;
  detail: string;
  evidenceIds: string[];
  latencyMs: number;
}

export interface CheckpointSnapshot {
  id: string;
  seq: number;
  timestamp: string;
  label: string;
  completedCount: number;
  invalidatedCount: number;
  hash: string;
  stepsState: WorkflowStep[];
  activeConstraints: string[];
}

export interface ScenarioDefinition {
  id: string;
  title: string;
  badge: string;
  description: string;
  goal: string;
  suggestedInterrupt: {
    label: string;
    constraint: string;
    affectedTags: string[];
  };
  steps: Array<{
    id: string;
    order: number;
    title: string;
    query: string;
    tool: string;
    command: string;
    dependsOn: string[];
    tags: string[];
    risk: StepRisk;
  }>;
}

export interface AgentSessionState {
  sessionId: string;
  scenarioId: string;
  scenarioTitle: string;
  goal: string;
  mode: RuntimeMode;
  steps: WorkflowStep[];
  ledger: DecisionEntry[];
  checkpoints: CheckpointSnapshot[];
  activeConstraints: Array<{
    id: string;
    text: string;
    redactedCount: number;
    affectedStepIds: string[];
    preservedStepIds: string[];
    recoveryMs: number;
    timestamp: string;
  }>;
  metrics: {
    retrievalSamplesMs: number[];
    checkpointSamplesMs: number[];
    recoverySamplesMs: number[];
    totalStepsCompleted: number;
    totalInterrupts: number;
    redundantCallsAvoided: number;
    blockedActions: number;
    secretsRedacted: number;
  };
}
