"use client";

import { useMutation, useQuery } from "convex/react";
import { FunctionReturnType } from "convex/server";
import { ReactNode } from "react";
import { api } from "@convex/_generated/api";
import { useAction, useNow } from "@/lib/hooks";
import { LOAN_STATUS_LABELS, activityText, formatDate } from "@/lib/labels";

type Loan = FunctionReturnType<typeof api.loans.myRequests>[number];

function LoanRow({ loan, who, children }: { loan: Loan; who: string; children?: ReactNode }) {
  const now = useNow();
  return (
    <li className="row">
      <div className="row-main">
        <h3>{loan.toolName}</h3>
        <p className="meta">
          {who} · {formatDate(loan.startDate)} – {formatDate(loan.endDate)}
        </p>
        {loan.activity.length > 0 && (
          <ul className="activity" aria-label="Automation activity">
            {loan.activity.map((a) => (
              <li key={`${a.kind}-${a.at}`} className={a.status === "failed" ? "activity-failed" : undefined}>
                {activityText(a.label, a.status, a.at, now)}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="row-side">
        <span className={`status status-${loan.status}`}>{LOAN_STATUS_LABELS[loan.status]}</span>
        {children}
      </div>
    </li>
  );
}

function LoanList(props: { loans: Loan[] | undefined; empty: string; render: (loan: Loan) => ReactNode }) {
  if (props.loans === undefined) return <p className="muted">Loading…</p>;
  if (props.loans.length === 0) return <p className="empty">{props.empty}</p>;
  return <ul className="rows">{props.loans.map(props.render)}</ul>;
}

export function MyRequests() {
  const loans = useQuery(api.loans.myRequests, {});
  const cancel = useAction(useMutation(api.loans.cancel));
  return (
    <section aria-labelledby="requests-heading">
      <h2 id="requests-heading">My requests</h2>
      {cancel.error && <p className="alert" role="alert">{cancel.error}</p>}
      <LoanList
        loans={loans}
        empty="You have not asked to borrow anything yet."
        render={(loan) => (
          <LoanRow key={loan._id} loan={loan} who={`From ${loan.ownerName}`}>
            {loan.status === "requested" && (
              <button className="btn" disabled={cancel.pending} onClick={() => cancel.run({ loanId: loan._id })}>Cancel request</button>
            )}
          </LoanRow>
        )}
      />
    </section>
  );
}

export function IncomingRequests() {
  const loans = useQuery(api.loans.incoming, {});
  const decide = useAction(useMutation(api.loans.decide));
  const returned = useAction(useMutation(api.loans.markReturned));
  const error = decide.error ?? returned.error;
  return (
    <section aria-labelledby="incoming-heading">
      <h2 id="incoming-heading">Incoming requests</h2>
      {error && <p className="alert" role="alert">{error}</p>}
      <LoanList
        loans={loans}
        empty="Nobody has asked to borrow your tools yet."
        render={(loan) => (
          <LoanRow key={loan._id} loan={loan} who={`For ${loan.borrowerName}`}>
            {loan.status === "requested" && (
              <div className="actions">
                <button className="btn btn-primary" disabled={decide.pending} onClick={() => decide.run({ loanId: loan._id, approve: true })}>Approve</button>
                <button className="btn" disabled={decide.pending} onClick={() => decide.run({ loanId: loan._id, approve: false })}>Decline</button>
              </div>
            )}
            {loan.status === "approved" && (
              <button className="btn btn-primary" disabled={returned.pending} onClick={() => returned.run({ loanId: loan._id })}>Mark returned</button>
            )}
          </LoanRow>
        )}
      />
    </section>
  );
}

export function AdminPanel() {
  const loans = useQuery(api.loans.listAll, {});
  const lenders = useQuery(api.users.listLenders, {});
  const trust = useAction(useMutation(api.users.setTrustedLender));
  const returned = useAction(useMutation(api.loans.markReturned));
  const error = trust.error ?? returned.error;
  return (
    <section aria-labelledby="admin-heading">
      <h2 id="admin-heading">Admin</h2>
      {error && <p className="alert" role="alert">{error}</p>}
      <h3 className="subhead">Lenders</h3>
      {lenders === undefined && <p className="muted">Loading…</p>}
      <ul className="rows">
        {lenders?.map((user) => (
          <li key={user._id} className="row">
            <div className="row-main">
              <h3>{user.name}</h3>
              <p className="meta">{user.email} · {user.role}</p>
            </div>
            <div className="row-side">
              {user.trustedLender && <span className="badge">Trusted lender</span>}
              <button className="btn" disabled={trust.pending} onClick={() => trust.run({ userId: user._id, trusted: !user.trustedLender })}>
                {user.trustedLender ? "Remove trusted" : "Mark as trusted"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <h3 className="subhead">All loans</h3>
      <LoanList
        loans={loans}
        empty="No loans yet."
        render={(loan) => (
          <LoanRow key={loan._id} loan={loan} who={`${loan.ownerName} → ${loan.borrowerName}`}>
            {loan.status === "approved" && (
              <button className="btn" disabled={returned.pending} onClick={() => returned.run({ loanId: loan._id })}>Mark returned</button>
            )}
          </LoanRow>
        )}
      />
    </section>
  );
}
