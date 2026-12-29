import { buildBenchmarkCorpus, SCENARIOS } from "./data/seedCorpus.js";
import { MossRelayRuntime } from "./engine/agentRuntime.js";
import { LocalHybridIndex } from "./memory/hybridIndex.js";

const QUERIES = [
  "payments-api 5xx spike redis connection pool",
  "eu-west-1 failover replica lag health check",
  "postgresql pgbouncer schema migration freeze",
  "tier-1 sla status communication redact secrets",
  "destructive drop table policy approval",
  "canary rollback checkout-gateway error budget",
  "post recovery verification dead letter queue",
  "zero downtime shadow column backfill",
];

async function runBenchmark(): Promise<void> {
  const corpus = buildBenchmarkCorpus(1200);
  const index = new LocalHybridIndex();
  const loadMs = index.loadDocuments(corpus);

  // Warmup
  for (let i = 0; i < 10; i++) {
    index.query(QUERIES[i % QUERIES.length], { topK: 5 });
  }

  const retrievalMs: number[] = [];
  for (let i = 0; i < 200; i++) {
    const res = index.query(QUERIES[i % QUERIES.length], { topK: 5 });
    retrievalMs.push(res.latencyMs);
  }

  const runtime = new MossRelayRuntime(SCENARIOS[0]);
  await runtime.init(corpus);
  for (let i = 0; i < 4; i++) runtime.runNextStep();
  const interruptRes = runtime.interrupt(
    SCENARIOS[0].suggestedInterrupt.constraint,
    SCENARIOS[0].suggestedInterrupt.affectedTags
  );

  const p50 = MossRelayRuntime.percentile(retrievalMs, 50);
  const p95 = MossRelayRuntime.percentile(retrievalMs, 95);
  const p99 = MossRelayRuntime.percentile(retrievalMs, 99);
  const max = Math.max(...retrievalMs);
  const ckP95 = MossRelayRuntime.percentile(
    runtime.state.metrics.checkpointSamplesMs,
    95
  );

  console.log("\n=== MossRelay Local-First Latency Benchmark ===");
  console.log(`Runtime mode:         local-hybrid (zero network hops; pluggable @moss-dev/moss ready)`);
  console.log(`Indexed documents:    ${corpus.length} (load time: ${loadMs.toFixed(2)} ms)`);
  console.log(`Queries measured:     200 (after 10 warmup queries)`);
  console.log(`Retrieval p50:        ${p50.toFixed(3)} ms`);
  console.log(`Retrieval p95:        ${p95.toFixed(3)} ms  (target < 10.000 ms)`);
  console.log(`Retrieval p99:        ${p99.toFixed(3)} ms`);
  console.log(`Retrieval max:        ${max.toFixed(3)} ms`);
  console.log(`Checkpoint p95:       ${ckP95.toFixed(3)} ms  (target < 2.000 ms)`);
  console.log(
    `Interrupt recovery:   ${interruptRes.recoveryMs.toFixed(3)} ms  (affected: ${interruptRes.affectedStepIds.join(", ")} | preserved: ${interruptRes.preservedStepIds.join(", ")})`
  );
  console.log("===============================================\n");
}

runBenchmark();
