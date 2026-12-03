// The reporting period the Production Head pages share. The app shell remounts a page on every
// route change, so the choice lives outside React (and in sessionStorage, so a reload keeps it)
// and every page reads the same one. Until the user picks a period it follows the data: the
// latest month with sales. The server always renders that default.
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useProductionHead } from "@/context/production-head";
import { SPAN_MODES, buildSpan, type Span, type SpanState } from "@/lib/production-head-span";

const STORAGE_KEY = "production-head-period";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

let picked: SpanState | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function isSpanState(x: unknown): x is SpanState {
  if (typeof x !== "object" || x === null) return false;
  const s = x as Record<string, unknown>;
  const day = (v: unknown) => v === "" || (typeof v === "string" && DAY.test(v));
  return (
    SPAN_MODES.some(([k]) => k === s["mode"]) && day(s["anchor"]) && day(s["from"]) && day(s["to"])
  );
}

function getSnapshot(): SpanState | null {
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (isSpanState(parsed)) picked = parsed;
    } catch {
      // Storage blocked or unreadable: keep the default.
    }
  }
  return picked;
}
const getServerSnapshot = () => null;
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function setPicked(s: SpanState) {
  picked = s;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // Not saved across reloads; the choice still holds for this visit.
  }
  for (const l of listeners) l();
}

interface SpanContextValue {
  span: Span;
  state: SpanState;
  setState: (s: SpanState) => void;
}

const SpanContext = createContext<SpanContextValue | null>(null);

export function SpanProvider({ children }: { children: ReactNode }) {
  const { model: m } = useProductionHead();
  const chosen = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const value = useMemo(() => {
    const state: SpanState = chosen ?? {
      mode: "month",
      anchor: `${m.focusMonth}-01`,
      from: "",
      to: "",
    };
    return { span: buildSpan(state, m.today, m.firstDate), state, setState: setPicked };
  }, [chosen, m.focusMonth, m.today, m.firstDate]);
  return <SpanContext.Provider value={value}>{children}</SpanContext.Provider>;
}

export function useSpan(): SpanContextValue {
  const ctx = useContext(SpanContext);
  if (!ctx) throw new Error("useSpan must be used inside SpanProvider");
  return ctx;
}
