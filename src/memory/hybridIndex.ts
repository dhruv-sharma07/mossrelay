import type { MemoryDocument, QueryResult, SearchHit } from "../types.js";

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "are",
  "was",
  "were",
  "have",
  "has",
  "had",
  "but",
  "not",
  "you",
  "all",
  "can",
  "will",
  "should",
  "when",
  "what",
  "how",
  "after",
  "before",
  "over",
  "under",
  "only",
]);

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_\-./]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

interface IndexedEntry {
  doc: MemoryDocument;
  tf: Map<string, number>;
  length: number;
  vecNorm: number;
  isConstraint: boolean;
}

interface Posting {
  docIdx: number;
  tf: number;
  dw: number; // precomputed (1 + log(tf))
}

/**
 * Zero-dependency, local-first hybrid BM25 + TF-IDF cosine semantic index
 * backed by an inverted postings table for true sub-2ms in-process queries.
 */
export class LocalHybridIndex {
  private entries: IndexedEntry[] = [];
  private byId = new Map<string, number>();
  private postings = new Map<string, Posting[]>();
  private idfCache = new Map<string, number>();
  private totalLen = 0;
  private avgLen = 1;

  public get size(): number {
    return this.entries.length;
  }

  public get documents(): MemoryDocument[] {
    return this.entries.map((e) => e.doc);
  }

  public loadDocuments(docs: MemoryDocument[]): number {
    const start = nowMs();
    this.entries = [];
    this.byId.clear();
    this.postings.clear();
    this.idfCache.clear();
    this.totalLen = 0;

    for (const doc of docs) {
      this.appendEntry(doc);
    }
    this.rebuildCaches();
    return Number((nowMs() - start).toFixed(3));
  }

  public upsert(doc: MemoryDocument): number {
    const start = nowMs();
    if (this.byId.has(doc.id)) {
      const idx = this.byId.get(doc.id)!;
      const old = this.entries[idx];
      this.totalLen -= old.length;
      // Remove old postings for this docIdx
      for (const tok of old.tf.keys()) {
        const list = this.postings.get(tok);
        if (!list) continue;
        const next = list.filter((p) => p.docIdx !== idx);
        if (next.length === 0) this.postings.delete(tok);
        else this.postings.set(tok, next);
      }
      const rebuilt = this.buildEntry(doc);
      this.entries[idx] = rebuilt;
      this.totalLen += rebuilt.length;
      this.indexPostings(idx, rebuilt);
    } else {
      const idx = this.appendEntry(doc);
      this.indexPostings(idx, this.entries[idx]);
    }
    this.avgLen = this.entries.length > 0 ? this.totalLen / this.entries.length : 1;
    // Update cached IDF only for affected tokens
    const N = Math.max(1, this.entries.length);
    for (const tok of this.buildEntry(doc).tf.keys()) {
      const df = this.postings.get(tok)?.length ?? 0;
      this.idfCache.set(tok, Math.log(1 + (N - df + 0.5) / (df + 0.5)));
    }
    const entry = this.entries[this.byId.get(doc.id)!];
    entry.vecNorm = this.computeNorm(entry.tf);
    return Number((nowMs() - start).toFixed(3));
  }

  public query(
    queryText: string,
    opts?: {
      topK?: number;
      alpha?: number;
      categoryFilter?: MemoryDocument["metadata"]["category"];
    }
  ): QueryResult {
    const start = nowMs();
    const topK = opts?.topK ?? 5;
    const alpha = Math.max(0, Math.min(1, opts?.alpha ?? 0.6));
    const qTokens = tokenize(queryText);

    if (qTokens.length === 0 || this.entries.length === 0) {
      return {
        hits: [],
        latencyMs: Number((nowMs() - start).toFixed(3)),
        mode: "local-hybrid",
        alpha,
        corpusSize: this.entries.length,
      };
    }

    const qTf = new Map<string, number>();
    for (const t of qTokens) qTf.set(t, (qTf.get(t) ?? 0) + 1);

    const k1 = 1.4;
    const b = 0.72;
    const bm25Acc = new Map<number, number>();
    const dotAcc = new Map<number, number>();
    let qNormSq = 0;

    for (const [tok, count] of qTf.entries()) {
      const list = this.postings.get(tok);
      if (!list || list.length === 0) continue;
      const idf = this.idfCache.get(tok) ?? 0;
      const qw = (1 + Math.log(count)) * idf;
      qNormSq += qw * qw;
      const qwIdf = qw * idf;

      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const entry = this.entries[p.docIdx];
        if (
          opts?.categoryFilter &&
          entry.doc.metadata.category !== opts.categoryFilter
        ) {
          continue;
        }
        const denom = p.tf + k1 * (1 - b + (b * entry.length) / this.avgLen);
        bm25Acc.set(
          p.docIdx,
          (bm25Acc.get(p.docIdx) ?? 0) + idf * ((p.tf * (k1 + 1)) / denom)
        );
        dotAcc.set(p.docIdx, (dotAcc.get(p.docIdx) ?? 0) + qwIdf * p.dw);
      }
    }

    const qNorm = Math.sqrt(qNormSq) || 1;
    let maxBm25 = 0.0001;
    let maxVec = 0.0001;
    const raw: Array<{ docIdx: number; bm25: number; vec: number }> = [];

    for (const [docIdx, bm25] of bm25Acc.entries()) {
      const entry = this.entries[docIdx];
      const dot = dotAcc.get(docIdx) ?? 0;
      const vec = entry.vecNorm > 0 ? dot / (qNorm * entry.vecNorm) : 0;
      if (bm25 > maxBm25) maxBm25 = bm25;
      if (vec > maxVec) maxVec = vec;
      raw.push({ docIdx, bm25, vec });
    }

    const scored: SearchHit[] = new Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      const entry = this.entries[r.docIdx];
      const boost = entry.isConstraint ? 1.35 : 1.0;
      const score = ((1 - alpha) * (r.bm25 / maxBm25) + alpha * (r.vec / maxVec)) * boost;
      scored[i] = {
        document: entry.doc,
        score: Number(score.toFixed(4)),
        bm25Score: Number(r.bm25.toFixed(4)),
        vectorScore: Number(r.vec.toFixed(4)),
      };
    }

    scored.sort((a, b) => b.score - a.score);

    return {
      hits: scored.slice(0, topK),
      latencyMs: Number((nowMs() - start).toFixed(3)),
      mode: "local-hybrid",
      alpha,
      corpusSize: this.entries.length,
    };
  }

  private buildEntry(doc: MemoryDocument): IndexedEntry {
    const metaText = [
      doc.metadata.category,
      doc.metadata.service,
      doc.metadata.region ?? "",
      doc.metadata.tags.join(" "),
    ].join(" ");
    const tokens = tokenize(`${doc.text} ${metaText}`);
    const tf = new Map<string, number>();
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      tf.set(tok, (tf.get(tok) ?? 0) + 1);
    }
    return {
      doc,
      tf,
      length: Math.max(1, tokens.length),
      vecNorm: 1,
      isConstraint: doc.metadata.category === "constraint",
    };
  }

  private appendEntry(doc: MemoryDocument): number {
    const idx = this.entries.length;
    const entry = this.buildEntry(doc);
    this.byId.set(doc.id, idx);
    this.entries.push(entry);
    this.totalLen += entry.length;
    this.indexPostings(idx, entry);
    return idx;
  }

  private indexPostings(docIdx: number, entry: IndexedEntry): void {
    for (const [tok, count] of entry.tf.entries()) {
      let list = this.postings.get(tok);
      if (!list) {
        list = [];
        this.postings.set(tok, list);
      }
      list.push({ docIdx, tf: count, dw: 1 + Math.log(count) });
    }
  }

  private computeNorm(tf: Map<string, number>): number {
    let sumSq = 0;
    for (const [tok, count] of tf.entries()) {
      const idf = this.idfCache.get(tok) ?? 0;
      const w = (1 + Math.log(count)) * idf;
      sumSq += w * w;
    }
    return Math.sqrt(sumSq) || 1;
  }

  private rebuildCaches(): void {
    const N = Math.max(1, this.entries.length);
    this.avgLen = this.totalLen / N;
    this.idfCache.clear();
    for (const [tok, list] of this.postings.entries()) {
      const df = list.length;
      this.idfCache.set(tok, Math.log(1 + (N - df + 0.5) / (df + 0.5)));
    }
    for (const entry of this.entries) {
      entry.vecNorm = this.computeNorm(entry.tf);
    }
  }
}
