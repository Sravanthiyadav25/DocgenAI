import { useEffect, useState } from "react";

/**
 * Returns `value` once it has stopped changing for `delayMs`, so search inputs
 * stay controlled and responsive while filtering stays cheap.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): [T, (next: T) => void] {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return [debounced, setDebounced];
}