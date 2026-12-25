"use client";

import { useMutation, useQuery } from "convex/react";
import { FormEvent, useState } from "react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { useAction } from "@/lib/hooks";
import { CATEGORIES, CATEGORY_LABELS, CONDITION_LABELS, Category } from "@/lib/labels";

function RequestForm({ toolId, onDone }: { toolId: Id<"tools">; onDone: () => void }) {
  const request = useMutation(api.loans.request);
  const { run, pending, error } = useAction(request);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await run({ toolId, startDate, endDate })) onDone();
  }

  return (
    <form className="form form-inline" onSubmit={submit}>
      <label className="field">
        <span>From</span>
        <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      </label>
      <label className="field">
        <span>Until</span>
        <input type="date" required min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
      </label>
      <div className="actions">
        <button className="btn btn-primary" type="submit" disabled={pending}>Send request</button>
        <button className="btn" type="button" onClick={onDone}>Cancel</button>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
    </form>
  );
}

export function Browse({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState<Category | "all">("all");
  const tools = useQuery(api.tools.list, category === "all" ? {} : { category });
  const remove = useMutation(api.tools.remove);
  const removal = useAction(remove);
  const [requesting, setRequesting] = useState<Id<"tools"> | null>(null);

  return (
    <section aria-labelledby="browse-heading">
      <div className="section-head">
        <h2 id="browse-heading">All tools</h2>
        <label className="field field-compact">
          <span>Category</span>
          <select value={category} onChange={(e) => setCategory(e.target.value as Category | "all")}>
            <option value="all">Everything</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
            ))}
          </select>
        </label>
      </div>
      {removal.error && <p className="alert" role="alert">{removal.error}</p>}
      {tools === undefined && <p className="muted">Loading tools…</p>}
      {tools?.length === 0 && <p className="empty">No tools in this category yet.</p>}
      <ul className="cards">
        {tools?.map((tool) => (
          <li key={tool._id} className="card">
            <div className="card-top">
              <span className="tag">{CATEGORY_LABELS[tool.category]}</span>
              <span className={`status status-${tool.status}`}>{tool.status === "available" ? "Available" : "On loan"}</span>
            </div>
            <h3>{tool.name}</h3>
            <p>{tool.description}</p>
            <p className="meta">
              {CONDITION_LABELS[tool.condition]} · {tool.mine ? "Your listing" : tool.ownerName}
              {tool.ownerTrusted && <span className="badge">Trusted lender</span>}
            </p>
            {requesting === tool._id ? (
              <RequestForm toolId={tool._id} onDone={() => setRequesting(null)} />
            ) : (
              <div className="actions">
                {!tool.mine && (
                  <button className="btn btn-primary" onClick={() => setRequesting(tool._id)}>Request to borrow</button>
                )}
                {isAdmin && !tool.mine && (
                  <button className="btn btn-danger" disabled={removal.pending} onClick={() => removal.run({ toolId: tool._id })}>
                    Remove listing
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
