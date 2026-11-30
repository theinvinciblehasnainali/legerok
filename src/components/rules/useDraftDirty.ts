import { useEffect, useRef } from "react";

/**
 * Tracks whether an active rule draft has been modified since it was opened,
 * and reports the dirty state to RulesModal so accidental exits confirm first.
 */
export function useDraftDirty<T>(
  draft: T | null,
  onDirtyChange?: (dirty: boolean) => void
): void {
  const baselineRef = useRef<string | null>(null);

  useEffect(() => {
    if (!draft) {
      baselineRef.current = null;
      onDirtyChange?.(false);
      return;
    }

    const serialized = JSON.stringify(draft);
    if (baselineRef.current === null) {
      baselineRef.current = serialized;
      onDirtyChange?.(false);
      return;
    }

    onDirtyChange?.(serialized !== baselineRef.current);
  }, [draft, onDirtyChange]);
}
