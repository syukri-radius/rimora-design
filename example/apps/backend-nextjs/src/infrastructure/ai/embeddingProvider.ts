import crypto from "node:crypto";
import { OpenAIEmbeddings } from "@langchain/openai";
import { IEmbeddingProvider } from "../../application/ports";
import { EMBEDDING_DIM } from "../db/sqliteRepo";

export class HybridEmbeddingProvider implements IEmbeddingProvider {
  public readonly dimension = EMBEDDING_DIM;

  async embedText(text: string): Promise<Float32Array> {
    if (process.env.OPENAI_API_KEY) {
      const model = new OpenAIEmbeddings({
        model: "text-embedding-3-small",
        dimensions: EMBEDDING_DIM,
      });
      const vec = await model.embedQuery(text);
      return new Float32Array(vec);
    }
    return this.deterministicHashEmbedding(text);
  }

  private deterministicHashEmbedding(text: string): Float32Array {
    const out = new Float32Array(EMBEDDING_DIM);
    const tokens = text.toLowerCase().split(/[^a-z0-9_]+/).filter(Boolean);
    for (const tok of tokens) {
      const digest = crypto.createHash("sha256").update(tok).digest();
      for (let i = 0; i < EMBEDDING_DIM; i++) {
        const byteVal = digest[i % digest.length];
        out[i] += (byteVal - 128) / 128;
      }
    }
    let norm = 0;
    for (let i = 0; i < EMBEDDING_DIM; i++) norm += out[i] * out[i];
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < EMBEDDING_DIM; i++) out[i] /= norm;
    return out;
  }
}
