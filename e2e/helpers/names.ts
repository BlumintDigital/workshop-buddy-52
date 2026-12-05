import { e2eTarget } from "./env";

/** Display names of the seeded client and staff accounts; staging's seed names them differently. */
const staging = e2eTarget() === "staging";
export const CLIENT_NAME = process.env.E2E_CLIENT_NAME ?? (staging ? "Smoke Test Client" : "Demo Client");
export const STAFF_NAME = process.env.E2E_STAFF_NAME ?? (staging ? "Smoke Test Staff" : "Demo Staff");
