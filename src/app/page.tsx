"use client";

import { SignInButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@convex/_generated/api";
import { CATEGORY_LABELS } from "@/lib/labels";

export default function HomePage() {
  const tools = useQuery(api.tools.listPublic, {});
  return (
    <main className="shell">
      <header className="hero" aria-labelledby="hero-heading">
        <p className="eyebrow">LendLoop · neighborhood tool board</p>
        <h1 id="hero-heading">
          Borrow what you need.
          <br />
          <em>Lend what you don&apos;t.</em>
        </h1>
        <p className="lede">
          The drill you use twice a year can live on someone else&apos;s shelf the rest of the time. See what your
          neighbors are lending, then sign in to ask for it.
        </p>
        <AuthLoading>
          <span className="btn btn-primary btn-large" aria-busy="true">Checking sign-in…</span>
        </AuthLoading>
        <Unauthenticated>
          <SignInButton mode="modal" forceRedirectUrl="/app">
            <button className="btn btn-primary btn-large">Sign in to lend or borrow</button>
          </SignInButton>
        </Unauthenticated>
        <Authenticated>
          <Link className="btn btn-primary btn-large" href="/app">Open the board</Link>
        </Authenticated>
      </header>

      <section aria-labelledby="available-heading">
        <div className="section-head">
          <h2 id="available-heading">Available right now</h2>
          {tools && <span className="count">{tools.length} {tools.length === 1 ? "tool" : "tools"}</span>}
        </div>
        {tools === undefined && <p className="muted">Loading tools…</p>}
        {tools?.length === 0 && <p className="empty">Nothing is listed yet. Be the first neighbor to lend a tool.</p>}
        <ul className="pegboard">
          {tools?.map((tool) => (
            <li key={tool._id} className="peg">
              <span className="peg-name">{tool.name}</span>
              <span className="tag">{CATEGORY_LABELS[tool.category]}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
