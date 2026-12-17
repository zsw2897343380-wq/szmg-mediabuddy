import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "accent" | "green" | "amber" | "red" | "blue" | "violet";

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: BadgeTone }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
