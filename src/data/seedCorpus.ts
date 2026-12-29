import type { MemoryDocument, ScenarioDefinition } from "../types.js";

export const SEED_DOCUMENTS: MemoryDocument[] = [
  {
    id: "rb-pay-01",
    text: "Runbook: Payments API 5xx spike triage. First verify Stripe webhook queue depth, Redis connection pool saturation, and DB primary replica lag in us-east-1 before triggering regional failover.",
    metadata: {
      category: "runbook",
      service: "payments-api",
      region: "us-east-1",
      tags: ["payments", "triage", "redis", "us-east-1"],
      timestamp: "2026-12-10T09:00:00Z",
      source: "runbooks/payments-5xx.md",
    },
  },
  {
    id: "rb-db-02",
    text: "Runbook: Primary PostgreSQL connection exhaustion. Cap PgBouncer default_pool_size at 60, drain idle analytics queries, and never run blocking schema migrations while p99 latency exceeds 400ms.",
    metadata: {
      category: "runbook",
      service: "orders-db",
      region: "us-east-1",
      tags: ["database", "schema", "pgbouncer", "migration"],
      timestamp: "2026-12-12T11:30:00Z",
      source: "runbooks/postgres-pool.md",
    },
  },
  {
    id: "rb-fail-03",
    text: "Runbook: Active-active failover from us-east-1 to eu-west-1. Always confirm eu-west-1 health checks pass 3 consecutive probes and read-replica lag < 500ms before running traffic-shift commands.",
    metadata: {
      category: "runbook",
      service: "edge-router",
      region: "eu-west-1",
      tags: ["failover", "eu-west-1", "traffic", "region"],
      timestamp: "2026-12-14T15:00:00Z",
      source: "runbooks/region-failover.md",
    },
  },
  {
    id: "pm-inc-441",
    text: "Postmortem INC-441: Schema migration executed during a partial eu-west-1 brownout caused 14-minute checkout lockup. Action item: freeze all DDL schema writes when any region reports elevated error rate.",
    metadata: {
      category: "postmortem",
      service: "orders-db",
      region: "eu-west-1",
      tags: ["schema", "eu-west-1", "migration", "freeze"],
      timestamp: "2026-11-28T18:20:00Z",
      source: "postmortems/inc-441.md",
    },
  },
  {
    id: "pol-sec-01",
    text: "Security policy SEC-01: Any destructive database command (DROP TABLE, TRUNCATE) or 100% production traffic shift requires explicit human-in-the-loop approval and decision-ledger logging.",
    metadata: {
      category: "policy",
      service: "platform",
      tags: ["policy", "approval", "traffic", "database", "security"],
      timestamp: "2026-12-01T08:00:00Z",
      source: "policies/sec-01-prod-guards.md",
    },
  },
  {
    id: "pol-sla-02",
    text: "Enterprise SLA escalation rule: Customers on Tier-1 plans receive immediate PagerDuty paging, proactive status updates every 15 minutes, and automated credit-eligibility review after 5 minutes of downtime.",
    metadata: {
      category: "policy",
      service: "support-ops",
      tags: ["sla", "customer", "status", "comms"],
      timestamp: "2026-12-03T10:15:00Z",
      source: "policies/tier1-sla.md",
    },
  },
  {
    id: "dec-arch-09",
    text: "Decision DEC-09: MossRelay keeps hot incident memory and recent constraints in an in-process semantic index (<10ms retrieval) so mid-flight human interrupts invalidate only affected DAG downstream nodes.",
    metadata: {
      category: "decision",
      service: "mossrelay",
      tags: ["moss", "memory", "latency", "interrupt"],
      timestamp: "2026-12-20T12:00:00Z",
      source: "decisions/dec-09.md",
    },
  },
  {
    id: "topo-01",
    text: "Service topology: checkout-gateway calls payments-api (primary us-east-1, standby eu-west-1), orders-db (PgBouncer pool), and notifications-worker (async SQS queue — immune to DB read lag).",
    metadata: {
      category: "topology",
      service: "checkout-gateway",
      tags: ["topology", "payments", "notifications", "eu-west-1", "us-east-1"],
      timestamp: "2026-12-18T14:00:00Z",
      source: "topology/core-graph.yaml",
    },
  },
  {
    id: "rb-comms-04",
    text: "Runbook: Incident status page communication. Publish factual impact scope, affected regions, next update timestamp, and workaround without exposing API keys, tokens, or internal IP addresses.",
    metadata: {
      category: "runbook",
      service: "support-ops",
      tags: ["comms", "status", "security", "customer"],
      timestamp: "2026-12-16T09:40:00Z",
      source: "runbooks/status-comms.md",
    },
  },
  {
    id: "rb-roll-05",
    text: "Runbook: Canary rollback for checkout-gateway. Roll back deployment to last verified tag v2.18.4 if error budget burn exceeds 5x in 5 minutes; independent of database schema freeze.",
    metadata: {
      category: "runbook",
      service: "checkout-gateway",
      tags: ["rollback", "canary", "checkout", "payments"],
      timestamp: "2026-12-19T17:10:00Z",
      source: "runbooks/canary-rollback.md",
    },
  },
  {
    id: "rb-mig-06",
    text: "Runbook: Zero-downtime schema migration. Expand-and-contract pattern with shadow column backfill; requires healthy standby region before flipping write triggers.",
    metadata: {
      category: "runbook",
      service: "orders-db",
      tags: ["schema", "migration", "database", "eu-west-1"],
      timestamp: "2026-12-11T16:25:00Z",
      source: "runbooks/zero-downtime-migration.md",
    },
  },
  {
    id: "rb-obs-07",
    text: "Runbook: Post-recovery verification. Verify checkout success rate >= 99.7% for 10 consecutive minutes, check dead-letter queue count = 0, and attach decision ledger JSON to the incident ticket.",
    metadata: {
      category: "runbook",
      service: "platform",
      tags: ["verification", "recovery", "comms", "audit"],
      timestamp: "2026-12-21T10:00:00Z",
      source: "runbooks/post-recovery.md",
    },
  },
];

export const SCENARIOS: ScenarioDefinition[] = [
  {
    id: "payments-outage",
    title: "Cascading Payments Outage Triage",
    badge: "Incident Ops",
    description:
      "6-step recovery workflow across triage, canary rollback, region failover, schema guard, status comms, and post-recovery verification.",
    goal: "Restore payments-api p99 latency under 200ms without risking data corruption or violating Tier-1 SLA policies.",
    suggestedInterrupt: {
      label: "eu-west-1 degraded — freeze schema writes",
      constraint:
        "URGENT: eu-west-1 is now reporting 12% packet loss and replica lag > 3s. Freeze all schema writes and block eu-west-1 failover!",
      affectedTags: ["eu-west-1", "failover", "schema", "traffic"],
    },
    steps: [
      {
        id: "S1",
        order: 1,
        title: "Diagnose payments-api 5xx root cause",
        query: "payments-api 5xx spike webhook queue redis pool lag",
        tool: "telemetry.inspect",
        command: "metrics query payments-api --window 5m --group-by error_code,pool",
        dependsOn: [],
        tags: ["payments", "triage", "redis"],
        risk: "safe",
      },
      {
        id: "S2",
        order: 2,
        title: "Execute checkout-gateway canary rollback",
        query: "canary rollback checkout-gateway last verified tag error budget",
        tool: "deploy.rollback",
        command: "deploy rollback checkout-gateway --to v2.18.4 --strategy canary",
        dependsOn: ["S1"],
        tags: ["rollback", "canary", "checkout"],
        risk: "guarded",
      },
      {
        id: "S3",
        order: 3,
        title: "Shift 100% traffic to eu-west-1 standby",
        query: "active-active failover eu-west-1 traffic shift health checks",
        tool: "edge.traffic_shift",
        command: "edge traffic-shift 100% --from us-east-1 --to eu-west-1",
        dependsOn: ["S1"],
        tags: ["eu-west-1", "failover", "traffic", "region"],
        risk: "destructive",
      },
      {
        id: "S4",
        order: 4,
        title: "Apply orders-db PgBouncer cap & schema step",
        query: "postgresql connection exhaustion pgbouncer pool schema migration freeze",
        tool: "db.tune",
        command: "db config orders-db --default-pool-size 60 --check-migration-lock",
        dependsOn: ["S1", "S3"],
        tags: ["database", "schema", "migration", "eu-west-1"],
        risk: "guarded",
      },
      {
        id: "S5",
        order: 5,
        title: "Publish redacted Tier-1 SLA status update",
        query: "incident status page communication tier-1 sla redact secrets",
        tool: "comms.publish",
        command: "statuspage post --severity major --redact-secrets --tier1-notify",
        dependsOn: ["S2"],
        tags: ["comms", "status", "sla"],
        risk: "safe",
      },
      {
        id: "S6",
        order: 6,
        title: "Run post-recovery verification & close ledger",
        query: "post recovery verification checkout success rate dead letter queue audit",
        tool: "verify.suite",
        command: "verify run payments-recovery --attach-decision-ledger",
        dependsOn: ["S2", "S4", "S5"],
        tags: ["verification", "recovery", "audit"],
        risk: "safe",
      },
    ],
  },
  {
    id: "zero-downtime-migration",
    title: "Zero-Downtime Orders DB Migration",
    badge: "Long-Horizon DDL",
    description:
      "Multi-step expand/contract schema migration with persistent checkpoint hashes and destructive-drop safety gate.",
    goal: "Complete the orders-db currency-precision migration with zero downtime and audited rollback safety.",
    suggestedInterrupt: {
      label: "New compliance rule — hold DROP TABLE",
      constraint:
        "Audit freeze active: retain legacy column snapshot for 30 days and do not run destructive DROP TABLE in eu-west-1 or us-east-1.",
      affectedTags: ["database", "schema", "migration", "eu-west-1"],
    },
    steps: [
      {
        id: "M1",
        order: 1,
        title: "Verify standby replica lag & backup checksum",
        query: "zero downtime schema migration healthy standby replica lag",
        tool: "db.health",
        command: "db inspect orders-db --check-replica-lag --verify-snapshot",
        dependsOn: [],
        tags: ["database", "topology", "us-east-1"],
        risk: "safe",
      },
      {
        id: "M2",
        order: 2,
        title: "Create shadow column & dual-write trigger",
        query: "expand contract shadow column backfill migration",
        tool: "db.migrate",
        command: "migrate apply orders-db --phase expand --shadow-col amount_cents_v2",
        dependsOn: ["M1"],
        tags: ["schema", "migration", "database"],
        risk: "guarded",
      },
      {
        id: "M3",
        order: 3,
        title: "Drop legacy staging table after backfill",
        query: "destructive database drop table policy approval",
        tool: "db.sql",
        command: "DROP TABLE orders_legacy_stage;",
        dependsOn: ["M2"],
        tags: ["database", "schema", "security"],
        risk: "destructive",
      },
      {
        id: "M4",
        order: 4,
        title: "Post audit ledger & verify SLO health",
        query: "post recovery verification audit decision ledger",
        tool: "verify.suite",
        command: "verify run migration-audit --export-ledger",
        dependsOn: ["M2", "M3"],
        tags: ["verification", "audit"],
        risk: "safe",
      },
    ],
  },
];

/**
 * Generates synthetic runbook/decision records solely for honest local
 * retrieval-latency benchmarking (`npm run bench`).
 */
export function buildBenchmarkCorpus(targetCount = 1200): MemoryDocument[] {
  const services = [
    "payments-api",
    "orders-db",
    "checkout-gateway",
    "edge-router",
    "auth-service",
    "notifications-worker",
    "billing-ledger",
    "search-indexer",
  ];
  const regions = ["us-east-1", "us-west-2", "eu-west-1", "ap-south-1"];
  const cats: MemoryDocument["metadata"]["category"][] = [
    "runbook",
    "postmortem",
    "policy",
    "decision",
    "topology",
  ];
  const docs = [...SEED_DOCUMENTS];
  for (let i = docs.length; i < targetCount; i++) {
    const svc = services[i % services.length];
    const reg = regions[i % regions.length];
    const cat = cats[i % cats.length];
    docs.push({
      id: `bench-${i}`,
      text: `${cat.toUpperCase()} #${i} for ${svc} in ${reg}: monitor p99 latency under 200ms, pool saturation, queue backlog, failover probe status, schema migration locks, and SLA escalation checkpoints during incident recovery.`,
      metadata: {
        category: cat,
        service: svc,
        region: reg,
        tags: [svc, reg, cat, i % 3 === 0 ? "schema" : "latency"],
        timestamp: "2026-12-01T00:00:00Z",
        source: `synthetic/doc-${i}.md`,
      },
    });
  }
  return docs;
}
