"use client";

import { useEffect, useRef } from "react";

/**
 * Run `clear` when organization or branch scope changes after mount.
 * The first value is the screen's own scope and is left in place.
 */
export function useClearOnScopeChange(scopeKey, clear) {
  const seenRef = useRef(scopeKey);

  useEffect(() => {
    if (Object.is(seenRef.current, scopeKey)) return;
    seenRef.current = scopeKey;
    clear();
  }, [scopeKey, clear]);
}
