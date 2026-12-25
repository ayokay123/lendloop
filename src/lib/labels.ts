import { ConvexError } from "convex/values";

export const CATEGORY_LABELS = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  other: "Other",
} as const;

export const CONDITION_LABELS = {
  like_new: "Like new",
  good: "Good",
  fair: "Fair",
  worn: "Well used",
} as const;

export type Category = keyof typeof CATEGORY_LABELS;
export type Condition = keyof typeof CONDITION_LABELS;

export const CATEGORIES = Object.keys(CATEGORY_LABELS) as Category[];
export const CONDITIONS = Object.keys(CONDITION_LABELS) as Condition[];

export const LOAN_STATUS_LABELS = {
  requested: "Waiting for a reply",
  approved: "On loan",
  declined: "Declined",
  cancelled: "Cancelled",
  returned: "Returned",
} as const;

const EVENT_LABELS: Record<string, string> = {
  "loan.requested": "Request notice",
  "loan.approved": "Approval notice",
  "loan.declined": "Decline notice",
  "loan.cancelled": "Cancellation notice",
  "loan.returned": "Return notice",
  "overdue reminder": "Overdue reminder",
};

const STATUS_VERBS: Record<string, string> = { sent: "sent", pending: "queued", failed: "failed" };

export function activityText(label: string, status: string, at: number, now: number): string {
  return `${EVENT_LABELS[label] ?? label} ${STATUS_VERBS[status] ?? status} ${timeAgo(at, now)}`;
}

export function timeAgo(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function formatDate(value: string): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export function errorMessage(error: unknown): string {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return "Something went wrong. Please try again.";
}
