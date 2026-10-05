import { useEffect, useRef, useState } from "react";
import { buildWebSocketUrl, getStoredTokens } from "../api/client";
import type { PresenceViewer } from "../types";

export interface PresenceState {
  viewers: PresenceViewer[];
  connected: boolean;
}

const MAX_BACKOFF_MS = 15000;
const BASE_BACKOFF_MS = 1000;

/**
 * Tracks who else is viewing a document.
 *
 * This socket is presence-only: it reads `count`/`viewers` and never sends
 * anything, so no document content can leave the browser over it. Reconnects
 * with exponential backoff because presence is useful on resume but not worth
 * failing hard over.
 */
export function usePresence(documentId: string | undefined): PresenceState {
  const [viewers, setViewers] = useState<PresenceViewer[]>([]);
  const [connected, setConnected] = useState(false);
  const attemptRef = useRef(0);
  const closedRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!documentId) {
      setViewers([]);
      setConnected(false);
      return;
    }

    closedRef.current = false;
    const { access } = getStoredTokens();
    if (!access) {
      setViewers([]);
      setConnected(false);
      return;
    }

    let socket: WebSocket | null = null;

    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const connect = () => {
      if (closedRef.current) return;
      socket = new WebSocket(
        buildWebSocketUrl(`/ws/documents/${documentId}`, access),
      );

      socket.onopen = () => {
        attemptRef.current = 0;
        setConnected(true);
      };

      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as {
            type?: string;
            viewers?: PresenceViewer[];
          };
          if (data.type === "presence" && Array.isArray(data.viewers)) {
            setViewers(data.viewers);
          }
        } catch {
          // Ignore anything that is not a presence frame.
        }
      };

      socket.onerror = () => {
        // onclose always follows, which is where reconnection is handled.
      };

      socket.onclose = () => {
        setConnected(false);
        setViewers([]);
        if (closedRef.current) return;
        attemptRef.current += 1;
        const delay = Math.min(
          BASE_BACKOFF_MS * 2 ** (attemptRef.current - 1),
          MAX_BACKOFF_MS,
        );
        clearTimer();
        timerRef.current = window.setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      closedRef.current = true;
      clearTimer();
      socket?.close();
      setViewers([]);
      setConnected(false);
    };
  }, [documentId]);

  return { viewers, connected };
}