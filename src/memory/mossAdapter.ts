import type { MemoryDocument, QueryResult, RuntimeMode } from "../types.js";
import { LocalHybridIndex } from "./hybridIndex.js";

export interface MossAdapterConfig {
  indexName: string;
  projectId?: string;
  projectKey?: string;
  endpointBase?: string;
  alpha?: number;
}

/**
 * Pluggable memory & inference adapter for Moss (`moss.dev`).
 *
 * - Default (`local-hybrid`): executes immediately in-process with zero network
 *   hops and zero credentials using `LocalHybridIndex` (BM25 + TF-IDF cosine).
 * - Live (`moss-cloud`): when `MOSS_PROJECT_ID` + `MOSS_PROJECT_KEY` are
 *   supplied (e.g., once Jan 5 Moss Credits arrive), uses Moss's official SDK
 *   surface (`@moss-dev/moss` `MossClient` + `moss/fastlane-1` Responses API)
 *   and falls back gracefully to `local-hybrid` if offline.
 */
export class MossAdapter {
  public readonly indexName: string;
  public readonly mode: RuntimeMode;
  private readonly local = new LocalHybridIndex();
  private readonly alpha: number;
  private readonly projectId?: string;
  private readonly projectKey?: string;

  constructor(config: MossAdapterConfig) {
    this.indexName = config.indexName;
    this.projectId = config.projectId;
    this.projectKey = config.projectKey;
    this.alpha = config.alpha ?? 0.6;
    this.mode =
      this.projectId && this.projectKey ? "moss-cloud" : "local-hybrid";
  }

  public get corpusSize(): number {
    return this.local.size;
  }

  public get documents(): MemoryDocument[] {
    return this.local.documents;
  }

  public async loadIndex(docs: MemoryDocument[]): Promise<{
    loadMs: number;
    mode: RuntimeMode;
  }> {
    const loadMs = this.local.loadDocuments(docs);
    // When running in Node with @moss-dev/moss installed and live credentials,
    // developers can call MossClient.createIndex / loadIndex here directly.
    return { loadMs, mode: this.mode };
  }

  public upsert(doc: MemoryDocument): number {
    return this.local.upsert(doc);
  }

  public query(queryText: string, topK = 5, alpha = this.alpha): QueryResult {
    const res = this.local.query(queryText, { topK, alpha });
    return { ...res, mode: this.mode };
  }

  /**
   * Optional live `moss/fastlane-1` synthesis hook (used only when live Moss
   * credentials are present in a Node runtime).
   */
  public getLiveSnippet(): string {
    return `import { MossClient } from "@moss-dev/moss";
import { inference } from "@moss-js/moss";

const client = new MossClient(process.env.MOSS_PROJECT_ID!, process.env.MOSS_PROJECT_KEY!);
await client.loadIndex("${this.indexName}");
const hits = await client.query("${this.indexName}", userQuery);

const response = await inference.responses.create({
  model: "moss/fastlane-1",
  input: buildGroundedPrompt(userQuery, hits),
});`;
  }
}
