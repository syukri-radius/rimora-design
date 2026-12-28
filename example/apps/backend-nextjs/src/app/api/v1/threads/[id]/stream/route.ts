import { NextResponse } from "next/server";
import { ONTOLOGY_VERSION } from "../../../../../../domain/ontology";
import { SseThreadEvent } from "../../../../../../domain/events";
import { sdlcUseCases, threadStreamBus } from "../../../../../../infrastructure/container";
import { CORS_HEADERS } from "../../../../../../infrastructure/http/ontologyMiddleware";

export const dynamic = "force-dynamic";

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const thread = await sdlcUseCases.getThread(id);

  if (!thread) {
    return NextResponse.json({ error: `Thread ${id} not found` }, { status: 404, headers: CORS_HEADERS });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      const writeFrame = (evt: SseThreadEvent) => {
        const frame = `event: ${evt.event_type}\ndata: ${JSON.stringify(evt)}\n\n`;
        controller.enqueue(encoder.encode(frame));
      };

      // 1. Emit immediate snapshot frame so late subscribers sync current checkpoint
      writeFrame({
        event_type: "snapshot",
        thread_id: thread.id,
        node_id: thread.current_node_id,
        phase: "SYNC",
        status: thread.status,
        delta: `Synced thread checkpoint (${thread.status}) at node ${thread.current_node_id}`,
        ontology_version: thread.ontology_version ?? ONTOLOGY_VERSION,
        timestamp: new Date().toISOString(),
      });

      // 2. Replay buffered execution history frames for this thread
      for (const past of threadStreamBus.getHistory(id)) {
        writeFrame(past);
      }

      // 3. Subscribe to live token/node events
      const unsubscribe = threadStreamBus.subscribe(id, (liveEvt) => {
        try {
          writeFrame(liveEvt);
        } catch {
          unsubscribe();
        }
      });

      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keep-alive\n\n"));
        } catch {
          clearInterval(keepAlive);
          unsubscribe();
        }
      }, 15000);

      req.signal.addEventListener("abort", () => {
        clearInterval(keepAlive);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
