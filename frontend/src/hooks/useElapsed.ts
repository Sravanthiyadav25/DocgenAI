import { useEffect, useRef, useState } from "react";

/** Formats a millisecond duration as `m:ss`, e.g. 45000 -> "0:45". */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Ticks once per second while `running` is true.
 *
 * `elapsedMs` restarts from zero whenever `resetKey` changes, which is how the
 * generation screen resets its timer on a retry.
 */
export function useElapsed(running: boolean, resetKey?: unknown): number {
  const [elapsedMs, setElapsedMs] = useState(0);
  const startedAt = useRef<number | null>(null);

  useEffect(() => {
    startedAt.current = null;
    setElapsedMs(0);
  }, [resetKey]);

  useEffect(() => {
    if (!running) return;

    startedAt.current = Date.now();
    setElapsedMs(0);

    const id = window.setInterval(() => {
      if (startedAt.current === null) return;
      setElapsedMs(Date.now() - startedAt.current);
    }, 1000);

    return () => window.clearInterval(id);
  }, [running]);

  return elapsedMs;
}