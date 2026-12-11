/**
 * Bounds how long the operator waits for an upstream operation.
 * A timeout/abort stops orchestration; it cannot forcibly cancel a provider
 * promise unless that provider also supports AbortSignal.
 */
export async function withTimeout<T>(
  operation: Promise<T>,
  options: { timeoutMs: number; timeoutCode: string; signal?: AbortSignal }
): Promise<T> {
  const { timeoutMs, timeoutCode, signal } = options;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw new Error("TIMEOUT_CONFIGURATION_INVALID");
  if (signal?.aborted) throw new Error("AGENT_ABORTED");
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      callback();
    };
    const onAbort = () => finish(() => reject(new Error("AGENT_ABORTED")));
    const timer = setTimeout(() => finish(() => reject(new Error(timeoutCode))), timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    operation.then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
  });
}
