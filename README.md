# MossRelay

**Sub-200ms Local-First Long-Horizon Incident & Operations Agent — Persistent Memory, Decision DAG, Checkpoints & Selective Interruption Recovery.**

Built for the **Moss Inference Hackathon 2027** (*Long-Horizon Agents* track).

- **Live Interactive Workbench:** https://dhruv-sharma07.github.io/mossrelay/
- **License:** MIT
- **Track:** Long-Horizon Agents (persistent memory, decision history, seamless interruption recovery)

---

## Measured Local-First Benchmark (1,200 Indexed Documents)

Measured via `npm run bench` (200 hybrid BM25 + TF-IDF cosine queries after 10 warmup queries on Node 24, zero network hops):

| Metric | Measured Result | Hackathon Target |
|---|---:|---:|
| Index Load (1,200 docs) | **25.11 ms** | — |
| Retrieval **p50** | **0.519 ms** | `< 10.0 ms` |
| Retrieval **p95** | **0.941 ms** | `< 10.0 ms` |
| Retrieval **p99** | **1.456 ms** | — |
| Retrieval **max** | **1.886 ms** | — |
| Checkpoint Commit **p95** | **0.091 ms** | `< 2.0 ms` |
| Interrupt Recovery (index upsert + DAG invalidation) | **2.831 ms** | `< 25.0 ms` |

> **Honest runtime disclosure:** Default workbench mode (`local-hybrid`) runs MossRelay's zero-dependency inverted-index hybrid BM25 + cosine engine in-process so anyone can test sub-10ms retrieval and interruption recovery with zero credentials. Setting `MOSS_PROJECT_ID` and `MOSS_PROJECT_KEY` swaps directly into Moss's live SDK (`@moss-dev/moss` `MossClient` + `@moss-js/moss` `moss/fastlane-1`).

---

## Architecture

```mermaid
flowchart LR
  UI["Workbench UI<br/>(React + Vite + TS)"] --> Orch["Durable State Machine<br/>(agentRuntime.ts)"]
  Orch --> Ret["Pluggable Moss Adapter<br/>(LocalHybridIndex / MossClient)"]
  Orch --> Safe["Policy & Secret Gate<br/>(safetyGate.ts)"]
  Orch --> CK["Immutable Checkpoints<br/>(0.09ms p95 · Rollback)"]
  Orch --> Led["Append-Only Decision Ledger<br/>(Export JSON)"]
  INT["Mid-Flight Interrupt<br/>(Human Override)"] --> Safe
  Safe -->|"redact secrets"| Ret
  INT -->|"BFS DAG invalidation"| Orch
  Ret -.->|"with MOSS_PROJECT_KEY"| Moss["Moss Cloud<br/>(moss/fastlane-1)"]
```

### Core Guarantees
1. **Sub-1ms Local-First Retrieval:** Inverted postings index + precomputed IDF + configurable `alpha` blending (`0 = BM25`, `1 = vector cosine`) with recency/constraint boosting.
2. **Selective DAG Invalidation on Interrupt:** Inject a live constraint mid-run (e.g., *"eu-west-1 degraded — freeze schema writes"*). MossRelay snapshots the state, redacts any secrets before indexing, upserts into the hot index, invalidates **only** impacted downstream nodes via BFS across `dependsOn` edges, and preserves verified unaffected steps (avoiding redundant calls).
3. **Time-Travel Checkpoints:** Every step and interrupt writes a hashed snapshot (`cp-1`, `cp-2`, …) with one-click rollback.
4. **Deterministic Safety & Redaction Gate:** Blocks destructive operations (`DROP TABLE`, `TRUNCATE`, `traffic-shift 100%`) until explicit human approval, and redacts API keys / Bearer tokens / DB passwords before indexing.

---

## Quick Start

```bash
npm install
npm run build
npm test          # 4/4 Vitest suite (retrieval, safety gate, interrupt recovery, rollback)
npm run bench     # Reproducible 1,200-doc x 200-query latency benchmark

# Run interactive Web Studio locally
cd web && npm install && npm run dev
```

### Switching to Live Moss Cloud (e.g., Jan 5 Moss Credits)

```ts
import { MossClient } from "@moss-dev/moss";
import { inference } from "@moss-js/moss";

const client = new MossClient(process.env.MOSS_PROJECT_ID!, process.env.MOSS_PROJECT_KEY!);
await client.loadIndex("mossrelay-payments-outage");
const hits = await client.query("mossrelay-payments-outage", userQuery);

const response = await inference.responses.create({
  model: "moss/fastlane-1",
  input: buildGroundedPrompt(userQuery, hits),
});
```

---

## Project Structure

```text
src/
  types.ts               # Core workflow, ledger, checkpoint, telemetry types
  memory/hybridIndex.ts  # Inverted-index BM25 + TF-IDF cosine hybrid engine (<1ms p95)
  memory/mossAdapter.ts  # Pluggable adapter mirroring @moss-dev/moss + moss/fastlane-1
  engine/safetyGate.ts   # Destructive command approval gate & secret redactor
  engine/agentRuntime.ts # Durable state machine, DAG invalidation, rollback & metrics
  data/seedCorpus.ts     # Curated SRE runbooks, 2 multi-step scenarios, 1,200-doc generator
  bench.ts               # Reproducible latency benchmark CLI
tests/runtime.test.ts    # Vitest test suite
web/                     # Interactive React + Vite + Tailwind Workbench
```
