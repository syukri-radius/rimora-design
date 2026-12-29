import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";
import { ApprovalRecord, RagChunk, RagSearchHit, SdlcThread, SwimlanePhase, Workflow } from "../../domain/entities";
import { IThreadRepository, IVectorRagRepository, IWorkflowRepository } from "../../domain/repositories";

export const EMBEDDING_DIM = 64;

const dbPath =
  process.env.RIMORA_DB_PATH ||
  path.resolve(process.cwd(), "../../shared/data/rimora.sqlite");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("busy_timeout = 5000");

// Load native C sqlite-vec extension (vec0 virtual table + KNN MATCH support)
sqliteVec.load(db);

db.exec(`
  CREATE TABLE IF NOT EXISTS workflows (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    version TEXT NOT NULL,
    nodes_json TEXT NOT NULL,
    edges_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sdlc_threads (
    id TEXT PRIMARY KEY,
    workflow_id TEXT NOT NULL,
    current_node_id TEXT NOT NULL,
    status TEXT NOT NULL,
    intent TEXT NOT NULL,
    artifacts_json TEXT NOT NULL,
    ontology_version TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`);
try { db.exec("ALTER TABLE sdlc_threads ADD COLUMN status TEXT NOT NULL DEFAULT 'PENDING';"); } catch {}
try { db.exec("ALTER TABLE sdlc_threads ADD COLUMN status_json TEXT NOT NULL DEFAULT '\"PENDING\"';"); } catch {}
db.exec(`

  CREATE TABLE IF NOT EXISTS approval_ledger (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    gate_node_id TEXT NOT NULL,
    approver TEXT NOT NULL,
    decision TEXT NOT NULL,
    comment TEXT NOT NULL,
    artifact_sha256 TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rag_chunks (
    rowid INTEGER PRIMARY KEY AUTOINCREMENT,
    chunk_id TEXT UNIQUE NOT NULL,
    phase TEXT NOT NULL,
    ontology_noun TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE VIRTUAL TABLE IF NOT EXISTS vec_rag_chunks USING vec0(
    chunk_rowid INTEGER PRIMARY KEY,
    embedding float[64]
  );
`);

export class SqliteWorkflowRepository implements IWorkflowRepository {
  async save(w: Workflow): Promise<Workflow> {
    db.prepare(`
      INSERT INTO workflows (id, name, version, nodes_json, edges_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        version = excluded.version,
        nodes_json = excluded.nodes_json,
        edges_json = excluded.edges_json
    `).run(w.id, w.name, w.version, JSON.stringify(w.nodes), JSON.stringify(w.edges), w.created_at);
    return w;
  }

  async findById(id: string): Promise<Workflow | null> {
    const row = db.prepare("SELECT * FROM workflows WHERE id = ?").get(id) as any;
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      version: row.version,
      nodes: JSON.parse(row.nodes_json),
      edges: JSON.parse(row.edges_json),
      created_at: row.created_at,
    };
  }

  async listAll(): Promise<Workflow[]> {
    const rows = db.prepare("SELECT * FROM workflows ORDER BY created_at DESC").all() as any[];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      version: r.version,
      nodes: JSON.parse(r.nodes_json),
      edges: JSON.parse(r.edges_json),
      created_at: r.created_at,
    }));
  }
}

export class SqliteThreadRepository implements IThreadRepository {
  async save(t: SdlcThread): Promise<SdlcThread> {
    t.updated_at = new Date().toISOString();
    db.prepare(`
      INSERT INTO sdlc_threads (id, workflow_id, current_node_id, status, status_json, intent, artifacts_json, ontology_version, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        current_node_id = excluded.current_node_id,
        status = excluded.status,
        status_json = excluded.status_json,
        artifacts_json = excluded.artifacts_json,
        updated_at = excluded.updated_at
    `).run(
      t.id,
      t.workflow_id,
      t.current_node_id,
      t.status,
      JSON.stringify(t.status),
      t.intent,
      JSON.stringify(t.artifacts),
      t.ontology_version,
      t.updated_at
    );
    return t;
  }

  async findById(id: string): Promise<SdlcThread | null> {
    const r = db.prepare("SELECT * FROM sdlc_threads WHERE id = ?").get(id) as any;
    if (!r) return null;
    return {
      id: r.id,
      workflow_id: r.workflow_id,
      current_node_id: r.current_node_id,
      status: r.status,
      intent: r.intent,
      artifacts: JSON.parse(r.artifacts_json),
      ontology_version: r.ontology_version,
      updated_at: r.updated_at,
    };
  }

  async recordApproval(rec: ApprovalRecord): Promise<void> {
    db.prepare(`
      INSERT INTO approval_ledger (id, thread_id, gate_node_id, approver, decision, comment, artifact_sha256, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      rec.id,
      rec.thread_id,
      rec.gate_node_id,
      rec.approver,
      rec.decision,
      rec.comment,
      rec.artifact_sha256,
      rec.created_at
    );
  }
}

export class SqliteVecRagRepository implements IVectorRagRepository {
  async upsertChunk(chunk: RagChunk, embedding: Float32Array): Promise<RagChunk> {
    const tx = db.transaction(() => {
      const info = db
        .prepare(`
          INSERT INTO rag_chunks (chunk_id, phase, ontology_noun, content, created_at)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(chunk.chunk_id, chunk.phase, chunk.ontology_noun, chunk.content, chunk.created_at);

      const rowid = BigInt(info.lastInsertRowid);
      const rawBytes = Buffer.from(embedding.buffer, embedding.byteOffset, embedding.byteLength);
      db.prepare(`
        INSERT INTO vec_rag_chunks (chunk_rowid, embedding)
        VALUES (?, ?)
      `).run(rowid, rawBytes);
    });
    tx();
    return chunk;
  }

  async searchScopedSlice(
    queryEmbedding: Float32Array,
    phase: SwimlanePhase,
    ontologySlice: string[],
    topK: number
  ): Promise<RagSearchHit[]> {
    const rawQuery = Buffer.from(queryEmbedding.buffer, queryEmbedding.byteOffset, queryEmbedding.byteLength);
    const placeholders = ontologySlice.map(() => "?").join(", ");

    // KNN search in vec0 joined against rag_chunks filtered strictly by Ontology Slice
    const sql = `
      SELECT
        c.chunk_id,
        c.phase,
        c.ontology_noun,
        c.content,
        v.distance
      FROM vec_rag_chunks v
      JOIN rag_chunks c ON c.rowid = v.chunk_rowid
      WHERE v.embedding MATCH ?
        AND k = ?
        AND c.phase = ?
        AND c.ontology_noun IN (${placeholders})
      ORDER BY v.distance ASC
    `;

    const rows = db.prepare(sql).all(rawQuery, Math.max(topK * 4, 16), phase, ...ontologySlice) as any[];
    return rows.slice(0, topK).map((r) => ({
      chunk_id: r.chunk_id,
      phase: r.phase,
      ontology_noun: r.ontology_noun,
      content: r.content,
      distance: Number(r.distance),
    }));
  }
}
