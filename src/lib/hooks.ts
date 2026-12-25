"use client";

import { useAction as useConvexAction, useConvexAuth, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "@convex/_generated/api";
import { errorMessage } from "./labels";

// Creates the user's row on first sign-in, then returns their profile.
export function useCurrentUser() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const ensure = useConvexAction(api.users.ensure);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    ensure({})
      .then(() => !cancelled && setReady(true))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, ensure]);

  const me = useQuery(api.users.me, isAuthenticated && ready ? {} : "skip");
  return { me: me ?? null, loading: isLoading || (isAuthenticated && !failed && !me), failed };
}

export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

// Runs an async action and exposes its pending state and error text.
export function useAction<Args extends unknown[]>(action: (...args: Args) => Promise<unknown>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(...args: Args): Promise<boolean> {
    setPending(true);
    setError(null);
    try {
      await action(...args);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setPending(false);
    }
  }
  return { run, pending, error };
}
