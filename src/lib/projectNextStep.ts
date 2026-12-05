import { canSignOff } from "@/lib/callouts";

/** The one main action the project page offers at each stage (S30). */
export type NextStepKey = "write_quote" | "plan_work" | "start_qc" | "pass_qc" | "tell_client" | "create_invoice" | "sign_off";

export interface NextStepInput {
  status: string;
  isCallout?: boolean;
  /** The client declined the latest quote, so a new one is the way forward. */
  declined?: boolean;
  tasksTotal: number;
  tasksOpen: number;
  can: { quote: boolean; plan: boolean; quality: boolean; ship: boolean; invoice: boolean; sign: boolean };
}

/** The stage's main action for this person, or null when there's nothing for them to press. */
export function nextStep({ status, isCallout, declined, tasksTotal, tasksOpen, can }: NextStepInput): { key: NextStepKey; label: string } | null {
  if (isCallout && can.sign && canSignOff(status)) return { key: "sign_off", label: status === "completed" ? "Finish sign-off" : "Sign off on site" };
  switch (status) {
    case "received":
    case "evaluation":
      return can.quote ? { key: "write_quote", label: "Write quote" } : null;
    case "quote":
      return can.quote && declined ? { key: "write_quote", label: "Write quote" } : null;
    case "pending":
      return can.plan ? { key: "plan_work", label: "Plan the work" } : null;
    case "in_progress":
      return can.quality && tasksTotal > 0 && tasksOpen === 0 ? { key: "start_qc", label: "Start quality check" } : null;
    case "review":
      return can.quality ? { key: "pass_qc", label: "Pass quality check" } : null;
    case "completed":
      return !isCallout && can.ship ? { key: "tell_client", label: "Tell the client" } : null;
    case "shipped":
      return can.invoice ? { key: "create_invoice", label: "Create invoice" } : null;
    default:
      return null;
  }
}
