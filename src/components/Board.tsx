"use client";

import { UserButton } from "@clerk/nextjs";
import Link from "next/link";
import { useState } from "react";
import { Browse } from "@/components/Browse";
import { AdminPanel, IncomingRequests, MyRequests } from "@/components/Loans";
import { MyListings } from "@/components/MyListings";
import { useCurrentUser } from "@/lib/hooks";

const TABS = [
  { id: "browse", label: "All tools" },
  { id: "listings", label: "My listings" },
  { id: "requests", label: "My requests" },
  { id: "incoming", label: "Incoming requests" },
] as const;

type TabId = (typeof TABS)[number]["id"] | "admin";

export function Board() {
  const { me, loading, failed } = useCurrentUser();
  const [tab, setTab] = useState<TabId>("browse");
  const isAdmin = me?.role === "admin";
  const tabs = isAdmin ? [...TABS, { id: "admin" as const, label: "Admin" }] : TABS;

  return (
    <div className="shell">
      <header className="topbar">
        <Link href="/" className="brand">LendLoop</Link>
        <div className="topbar-user">
          {me && (
            <span className="meta">
              {me.name}
              {isAdmin && <span className="badge">Admin</span>}
              {me.trustedLender && <span className="badge">Trusted lender</span>}
            </span>
          )}
          <UserButton />
        </div>
      </header>
      <nav aria-label="Board sections" className="tabs">
        {tabs.map((t) => (
          <button key={t.id} className="tab" aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      <main>
        {failed && <p className="alert" role="alert">We could not load your account. Refresh the page to try again.</p>}
        {loading && <p className="muted">Loading your board…</p>}
        {me && tab === "browse" && <Browse isAdmin={isAdmin} />}
        {me && tab === "listings" && <MyListings />}
        {me && tab === "requests" && <MyRequests />}
        {me && tab === "incoming" && <IncomingRequests />}
        {me && tab === "admin" && isAdmin && <AdminPanel />}
      </main>
    </div>
  );
}
