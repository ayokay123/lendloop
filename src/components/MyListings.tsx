"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { useAction } from "@/lib/hooks";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@/lib/labels";
import { ToolForm } from "./ToolForm";

export function MyListings() {
  const tools = useQuery(api.tools.mine, {});
  const create = useAction(useMutation(api.tools.create));
  const update = useAction(useMutation(api.tools.update));
  const remove = useAction(useMutation(api.tools.remove));
  const [editing, setEditing] = useState<Id<"tools"> | null>(null);

  return (
    <section aria-labelledby="listings-heading" className="split">
      <div>
        <h2 id="listings-heading">My listings</h2>
        {remove.error && <p className="alert" role="alert">{remove.error}</p>}
        {tools === undefined && <p className="muted">Loading your listings…</p>}
        {tools?.length === 0 && <p className="empty">You have not listed anything yet. Add your first tool.</p>}
        <ul className="cards cards-single">
          {tools?.map((tool) => (
            <li key={tool._id} className="card">
              {editing === tool._id ? (
                <ToolForm
                  initial={{ name: tool.name, category: tool.category, condition: tool.condition, description: tool.description }}
                  submitLabel="Save changes"
                  pending={update.pending}
                  error={update.error}
                  onCancel={() => setEditing(null)}
                  onSubmit={async (values) => {
                    const ok = await update.run({ toolId: tool._id, ...values });
                    if (ok) setEditing(null);
                    return ok;
                  }}
                />
              ) : (
                <>
                  <div className="card-top">
                    <span className="tag">{CATEGORY_LABELS[tool.category]}</span>
                    <span className={`status status-${tool.status}`}>{tool.status === "available" ? "Available" : "On loan"}</span>
                  </div>
                  <h3>{tool.name}</h3>
                  <p>{tool.description}</p>
                  <p className="meta">{CONDITION_LABELS[tool.condition]}</p>
                  <div className="actions">
                    <button className="btn" onClick={() => setEditing(tool._id)}>Edit</button>
                    <button className="btn btn-danger" disabled={remove.pending} onClick={() => remove.run({ toolId: tool._id })}>Delete</button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
      <aside className="panel" aria-labelledby="new-tool-heading">
        <h3 id="new-tool-heading">List a tool</h3>
        <ToolForm submitLabel="Add listing" pending={create.pending} error={create.error} onSubmit={(values) => create.run(values)} />
      </aside>
    </section>
  );
}
