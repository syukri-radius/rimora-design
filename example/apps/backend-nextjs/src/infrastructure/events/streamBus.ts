import { EventEmitter } from "node:events";
import { IThreadStreamBus } from "../../application/ports";
import { SseThreadEvent } from "../../domain/events";

class InMemoryThreadStreamBus implements IThreadStreamBus {
  private readonly emitter = new EventEmitter();
  private readonly history = new Map<string, SseThreadEvent[]>();

  constructor() {
    this.emitter.setMaxListeners(200);
  }

  publish(event: SseThreadEvent): void {
    const list = this.history.get(event.thread_id) ?? [];
    list.push(event);
    if (list.length > 250) list.shift();
    this.history.set(event.thread_id, list);
    this.emitter.emit(`thread:${event.thread_id}`, event);
  }

  getHistory(threadId: string): SseThreadEvent[] {
    return [...(this.history.get(threadId) ?? [])];
  }

  subscribe(threadId: string, listener: (event: SseThreadEvent) => void): () => void {
    const channel = `thread:${threadId}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }
}

// Global singleton across Next.js route workers in POC dev/server runtime
const globalForBus = globalThis as unknown as { __rimoraStreamBus?: InMemoryThreadStreamBus };
export const threadStreamBus: IThreadStreamBus =
  globalForBus.__rimoraStreamBus ?? (globalForBus.__rimoraStreamBus = new InMemoryThreadStreamBus());
