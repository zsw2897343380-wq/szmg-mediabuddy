import type { ReactNode } from "react";

export interface StatCardProps {
  label: string;
  value: ReactNode;
  accent?: boolean;
}

export function StatCard({ label, value, accent }: StatCardProps) {
  return (
    <div className={accent ? "stat-card stat-accent" : "stat-card"}>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
    </div>
  );
}
