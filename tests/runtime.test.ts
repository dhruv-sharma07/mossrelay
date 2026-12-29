import { describe, expect, it } from "vitest";
import {
  buildBenchmarkCorpus,
  evaluateActionPolicy,
  LocalHybridIndex,
  MossRelayRuntime,
  redactSecrets,
  SCENARIOS,
  SEED_DOCUMENTS,
} from "../src/index.js";

describe("MossRelay Long-Horizon Agent Runtime", () => {
  it("retrieves relevant runbooks under 10ms over 1,200 indexed documents", () => {
    const corpus = buildBenchmarkCorpus(1200);
    const index = new LocalHybridIndex();
    index.loadDocuments(corpus);

    const res = index.query("eu-west-1 failover replica lag health check", { topK: 5 });
    expect(res.hits.length).toBe(5);
    expect(res.corpusSize).toBe(1200);
    expect(res.hits[0].document.id).toBe("rb-fail-03");
    expect(res.latencyMs).toBeLessThan(15); // generous CI margin around <10ms target
  });

  it("blocks destructive commands without human approval and redacts secrets", () => {
    const blocked = evaluateActionPolicy("DROP TABLE orders_legacy;", "destructive", false);
    expect(blocked.allowed).toBe(false);
    expect(blocked.requiresApproval).toBe(true);

    const approved = evaluateActionPolicy("DROP TABLE orders_legacy;", "destructive", true);
    expect(approved.allowed).toBe(true);

    const redacted = redactSecrets(
      "Freeze eu-west-1 using Bearer secretToken123456 and key sk-proj1234567890abcdef"
    );
    expect(redacted.redactedCount).toBe(2);
    expect(redacted.text).not.toContain("secretToken123456");
    expect(redacted.text).not.toContain("sk-proj1234567890abcdef");
  });

  it("selectively invalidates affected DAG nodes and preserves verified unaffected steps on interrupt", async () => {
    const runtime = new MossRelayRuntime(SCENARIOS[0]);
    await runtime.init(SEED_DOCUMENTS);

    // Run S1 (triage), S2 (canary rollback), S3 (eu-west-1 traffic shift -> blocked until approved)
    const s1 = runtime.runNextStep();
    expect(s1?.status).toBe("completed");
    const s2 = runtime.runNextStep();
    expect(s2?.status).toBe("completed");
    const s3 = runtime.runNextStep();
    expect(s3?.status).toBe("blocked_approval");

    // Inject mid-flight eu-west-1 + schema freeze constraint
    const res = runtime.interrupt(
      "Freeze schema writes and block eu-west-1 failover; key sk-test1234567890123456",
      ["eu-west-1", "failover", "schema"]
    );

    expect(res.redactedCount).toBe(1);
    expect(res.affectedStepIds).toContain("S3");
    expect(res.affectedStepIds).toContain("S4");
    expect(res.preservedStepIds).toContain("S1");
    expect(res.preservedStepIds).toContain("S2");
    expect(runtime.state.metrics.redundantCallsAvoided).toBe(2);

    // Verify S1 & S2 stayed completed while S3 became invalidated
    expect(runtime.state.steps.find((s) => s.id === "S1")?.status).toBe("completed");
    expect(runtime.state.steps.find((s) => s.id === "S2")?.status).toBe("completed");
    expect(runtime.state.steps.find((s) => s.id === "S3")?.status).toBe("invalidated");

    // Roll back to initial checkpoint
    expect(runtime.rollbackToCheckpoint("cp-1")).toBe(true);
    expect(runtime.state.steps.every((s) => s.status === "pending")).toBe(true);
  });

  it("completes full zero-downtime migration workflow with approval gate", async () => {
    const runtime = new MossRelayRuntime(SCENARIOS[1]);
    await runtime.init(SEED_DOCUMENTS);

    runtime.runNextStep(); // M1
    runtime.runNextStep(); // M2
    const m3Blocked = runtime.runNextStep(); // M3 DROP TABLE blocked
    expect(m3Blocked?.status).toBe("blocked_approval");

    const m3Approved = runtime.runNextStep({ approveStepId: "M3" });
    expect(m3Approved?.status).toBe("completed");

    const m4 = runtime.runNextStep();
    expect(m4?.status).toBe("completed");
    expect(runtime.state.checkpoints.length).toBeGreaterThanOrEqual(5);
  });
});
