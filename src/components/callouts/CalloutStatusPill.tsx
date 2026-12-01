import { JobStatusPill, StatusPill } from "@/components/dashboard/StatusPill";

/** A callout's stage. It finishes with the customer's sign-off, so "Shipped" reads "Signed off". */
export function CalloutStatusPill({ status }: { status: string }) {
  if (status === "shipped" || status === "completed") return <StatusPill tone="success">Signed off</StatusPill>;
  return <JobStatusPill status={status} />;
}
