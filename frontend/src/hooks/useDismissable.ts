import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

interface Dismissable<T extends HTMLElement> {
  ref: RefObject<T | null>;
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  close: () => void;
}

/**
 * Open/close state for popovers, dropdowns and drawers. Closes automatically on
 * an outside `mousedown` or on `Escape`.
 */
export function useDismissable<T extends HTMLElement = HTMLDivElement>(
  initialOpen = false,
): Dismissable<T> {
  const ref = useRef<T | null>(null);
  const [open, setOpen] = useState(initialOpen);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const toggle = useCallback(() => setOpen((prev) => !prev), []);
  const close = useCallback(() => setOpen(false), []);

  return { ref, open, setOpen, toggle, close };
}