import { useState } from "react";
import { Popup } from "./Popup";
import { api, message } from "./api";

type Input = [string, string, string | undefined, number];
type Props = {
  label: string;
  subject: string;
  operation: string;
  target: string;
  fields?: Input[];
  member_id?: string;
  invitation_id?: string;
  reload: () => Promise<void>;
  done: (s: string) => void;
};
export function Manage({
  label,
  subject,
  operation,
  target,
  fields,
  member_id,
  invitation_id,
  reload,
  done,
}: Props) {
  const [open, show] = useState(false),
    [busy, lock] = useState(false),
    [error, report] = useState("");
  const warning: Record<string, string> = {
    archive_user:
      "This removes ERP access and ends all existing sessions. Archive or block any businesses owned by this account first. Records and memberships remain available for restoration.",
    restore_user:
      "Allow this user to sign in again with their previous memberships.",
    block:
      "All members will lose workspace access. Stripe billing will continue independently.",
    archive:
      "Remove this business from active use. Its data will be retained for restoration. Archiving does not cancel Stripe billing.",
    unblock:
      "Restore workspace access under its current subscription and trial terms.",
    remove:
      "Remove this membership and any matching invitation. The account and its records will remain.",
    cancel_invite: "This invitation will no longer grant access.",
    manager:
      "Managers can change and delete operational records and view restricted business modules.",
    staff: "This member will lose manager permissions.",
  };
  return (
    <>
      <button
        type="button"
        className={
          [
            "block",
            "archive",
            "archive_user",
            "remove",
            "cancel_invite",
          ].includes(operation)
            ? "ad-danger"
            : "plain"
        }
        aria-haspopup="dialog"
        onClick={() => {
          report("");
          show(true);
        }}
      >
        {label}
      </button>
      {open && (
        <Popup title={label} busy={busy} close={() => show(false)}>
          <p>
            <strong>{subject}</strong>
          </p>
          {warning[operation] && <p>{warning[operation]}</p>}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const values = Object.fromEntries(new FormData(e.currentTarget));
              if (!String(values.reason).trim()) {
                report("Enter a reason.");
                return;
              }
              lock(true);
              try {
                await api("manage", {
                  operation,
                  target,
                  details: { ...values, member_id, invitation_id },
                });
                await reload();
                done("Changes saved for " + subject);
                show(false);
              } catch (e) {
                report(message(e));
              } finally {
                lock(false);
              }
            }}
          >
            {fields?.map(([name, title, initial, max]) => (
              <label key={name}>
                {title}
                <input
                  name={name}
                  defaultValue={initial || ""}
                  required={name === "name" || name === "industry"}
                  maxLength={max}
                />
              </label>
            ))}
            <label>
              Reason for audit log
              <input
                name="reason"
                required
                maxLength={250}
                placeholder="Why are you making this change?"
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button disabled={busy}>
              {busy
                ? "Saving…"
                : fields
                  ? "Save changes"
                  : "Confirm " + label.toLowerCase()}
            </button>
          </form>
        </Popup>
      )}
    </>
  );
}
