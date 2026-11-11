import { Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import logoUrl from "@/assets/anwar-organic-logo.png";

/** Centred auth card with the Anwar Organic logo above it. */
export function AuthShell({
  children,
  width = "narrow",
  hideLogo = false,
}: {
  children: ReactNode;
  width?: "narrow" | "wide";
  /** For a page whose card carries its own branded header with the logo. */
  hideLogo?: boolean;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-5 py-12">
      {hideLogo ? null : (
        <Link to="/" className="mb-6 flex items-center gap-2">
          <img src={logoUrl} alt="Anwar Organic" width={83} height={80} className="h-20 w-auto" />
          <span className="font-display text-xl font-extrabold">Anwar Organic</span>
        </Link>
      )}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className={cn(
          "w-full rounded-xl border border-border bg-card p-6 sm:p-8",
          width === "wide" ? "max-w-[720px]" : "max-w-[440px]",
        )}
      >
        {children}
      </motion.div>
    </div>
  );
}

export function AuthHeading({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-6">
      <h1 className="font-display text-2xl font-bold">{title}</h1>
      {description ? <p className="mt-2 text-sm text-muted-foreground">{description}</p> : null}
    </div>
  );
}

export function FieldError({ message }: { message?: string | null | undefined }) {
  return message ? <p className="text-xs text-destructive">{message}</p> : null;
}
