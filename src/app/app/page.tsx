import { auth } from "@clerk/nextjs/server";
import { Board } from "@/components/Board";

// The check lives on the page itself (Clerk's resource-based protection):
// signed-out visitors are redirected to sign-in before anything renders.
export default async function BoardPage() {
  await auth.protect();
  return <Board />;
}
