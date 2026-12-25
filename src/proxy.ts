import { clerkMiddleware } from "@clerk/nextjs/server";

// Only establishes the Clerk session for each request. Access is checked where
// the protected thing lives: `auth.protect()` in src/app/app/page.tsx, and
// `requireUser` / `requireAdmin` inside every Convex function.
export default clerkMiddleware();

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
