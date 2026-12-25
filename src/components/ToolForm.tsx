"use client";

import { FormEvent, useState } from "react";
import { CATEGORIES, CATEGORY_LABELS, CONDITIONS, CONDITION_LABELS, Category, Condition } from "@/lib/labels";

export type ToolValues = { name: string; category: Category; condition: Condition; description: string };

const EMPTY: ToolValues = { name: "", category: "power_tools", condition: "good", description: "" };

export function ToolForm(props: {
  initial?: ToolValues;
  submitLabel: string;
  pending: boolean;
  error: string | null;
  onSubmit: (values: ToolValues) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState<ToolValues>(props.initial ?? EMPTY);
  const set = <K extends keyof ToolValues>(key: K, value: ToolValues[K]) => setValues({ ...values, [key]: value });

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = await props.onSubmit(values);
    if (ok && !props.initial) setValues(EMPTY);
  }

  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>Name</span>
        <input required maxLength={80} value={values.name} onChange={(e) => set("name", e.target.value)} placeholder="Cordless drill" />
      </label>
      <div className="field-row">
        <label className="field">
          <span>Category</span>
          <select value={values.category} onChange={(e) => set("category", e.target.value as Category)}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Condition</span>
          <select value={values.condition} onChange={(e) => set("condition", e.target.value as Condition)}>
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>{CONDITION_LABELS[c]}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span>Short description</span>
        <textarea required maxLength={500} rows={3} value={values.description} onChange={(e) => set("description", e.target.value)} placeholder="18V, two batteries, comes with a bit set" />
      </label>
      {props.error && <p className="alert" role="alert">{props.error}</p>}
      <div className="actions">
        <button className="btn btn-primary" type="submit" disabled={props.pending}>{props.submitLabel}</button>
        {props.onCancel && <button className="btn" type="button" onClick={props.onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
