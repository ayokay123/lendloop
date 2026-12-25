import { env } from "../_generated/server";

const CLERK_USERS_URL = "https://api.clerk.com/v1/users";
const CLERK_USER_ID = /^user_[A-Za-z0-9]+$/;

export interface Profile {
  name: string | null;
  email: string | null;
  emailVerified: boolean;
}

interface ClerkEmailAddress {
  id?: unknown;
  email_address?: unknown;
  verification?: { status?: unknown } | null;
}

function fullName(first: unknown, last: unknown): string | null {
  const parts = [first, last].filter((part): part is string => typeof part === "string" && part.trim() !== "");
  return parts.length > 0 ? parts.map((part) => part.trim()).join(" ") : null;
}

// Reads the user's name and primary email straight from Clerk. Clerk's session
// token carries neither unless the instance is configured to add them, so this
// keeps sign-up working (and the admin rule honest) on a default Clerk setup.
// Returns null when the lookup is not possible; the caller then falls back to
// a member row without an email.
export async function fetchClerkProfile(clerkUserId: string): Promise<Profile | null> {
  const secret = env.CLERK_SECRET_KEY;
  if (!secret || !CLERK_USER_ID.test(clerkUserId)) return null;

  let response: Response;
  try {
    response = await fetch(`${CLERK_USERS_URL}/${clerkUserId}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
  } catch (error) {
    console.error("Clerk profile lookup failed:", error instanceof Error ? error.message : "network error");
    return null;
  }
  if (!response.ok) {
    console.error(`Clerk profile lookup failed with status ${response.status}`);
    return null;
  }

  const user: unknown = await response.json();
  if (typeof user !== "object" || user === null) return null;
  const { first_name, last_name, primary_email_address_id, email_addresses } = user as Record<string, unknown>;
  const addresses: ClerkEmailAddress[] = Array.isArray(email_addresses) ? email_addresses : [];
  const primary = addresses.find((address) => address.id === primary_email_address_id);
  const email = typeof primary?.email_address === "string" ? primary.email_address : null;

  return {
    name: fullName(first_name, last_name),
    email,
    emailVerified: email !== null && primary?.verification?.status === "verified",
  };
}
