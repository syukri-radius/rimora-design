/**
 * L7 W3C traceparent generator for Operator SDLC Workspace & HITL Gate Signer.
 */
export function createTraceparent(existingTraceId?: string): string {
  const randHex = (bytes: number) => {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
  };
  const traceId = existingTraceId && /^[0-9a-f]{32}$/i.test(existingTraceId)
    ? existingTraceId.toLowerCase()
    : randHex(16);
  const spanId = randHex(8);
  return `00-${traceId}-${spanId}-01`;
}
