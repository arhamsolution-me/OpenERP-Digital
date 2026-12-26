import { Security } from "./Security";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Check,
  LockKeyhole,
  Mail,
  PencilLine,
  RefreshCw,
  Reply,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { api, desktop,local, message, type User, type Business } from "./api";
import "./account.css";

type Props = {
  view: string;
  user: User;
  business?: Business;
  refresh: () => void;
};
type Profile = Record<string, string>;
type MailRow = {
  id: string;
  sender: string;
  recipient: string;
  subject: string;
  body: string;
  status:
    | "draft"
    | "queued"
    | "sending"
    | "sent"
    | "failed"
    | "delivered"
    | "internal";
  created_at: string;
};
type Draft = Pick<MailRow, "recipient" | "subject" | "body"> & { id?: string };
const defaultZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const zones = Array.from(
  new Set([
    "UTC",
    defaultZone,
    ...(Intl.supportedValuesOf?.("timeZone") || []),
  ]),
);
function mailDate(value: Date, profile: Profile) {
  const locale = ["en-GB", "en-US", "en-CA"].includes(profile.date_format)
    ? profile.date_format
    : "en-GB";
  const numeric = locale === "en-CA";
  return new Intl.DateTimeFormat(locale, {
    day: numeric ? "2-digit" : "numeric",
    month: numeric ? "2-digit" : "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: profile.clock_format === "12h",
    timeZone: zones.includes(profile.timezone) ? profile.timezone : defaultZone,
  }).format(value);
}

function useUnsaved(active: boolean) {
  useEffect(() => {
    if (!active) return;
    function guard(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [active]);
}

function Identity({ name, sub }: { name: string; sub: string }) {
  const words = name.trim().split(/\s+/);
  return (
    <div className="na-identity">
      <span aria-hidden="true">
        {(words[0][0] || "").toUpperCase()}
        {words.length > 1 && words.at(-1)?.[0].toUpperCase()}
      </span>
      <div>
        <h2>{name}</h2>
        <p>{sub}</p>
      </div>
    </div>
  );
}

function Details({
  view,
  business,
  user,
  refresh,
  section,
  selectSection,
}: Props & { section: string; selectSection: (value: string) => void }) {
  const personal = view === "profile";
  const [data, set] = useState<Profile>();
  const [original, remember] = useState<Profile>();
  const [busy, save] = useState(false),
    [error, report] = useState(""),
    [status, notify] = useState("");
  const [retry, again] = useState(0);
  const writable = personal || business?.role === "owner";
  const key = personal ? {} : { business_id: business?.id };
  const dirty =
    !!data && Object.keys(data).some((k) => data[k] !== original?.[k]);
  useUnsaved(dirty);
  useEffect(() => {
    let active = true;
    report("");
    api(view, personal ? {} : { business_id: business?.id })
      .then((record) => {
        if (!active) return;
        const fields: Profile = personal
          ? {
              full_name: "",
              job_title: "",
              department: "",
              date_format: "en-GB",
              clock_format: "24h",
              inbox_order: "newest",
              reply_signature: "include",
              phone: "",
              timezone: defaultZone,
              signature: "",
            }
          : {
              name: business!.name,
              legal_name: "",
              billing_email: "",
              country: "",
              city: "",
              postal_code: "",
              team_size: "",
              email: "",
              phone: "",
              address: "",
              website: "",
              timezone: defaultZone,
              receipt_footer: "",
            };
        for (const name in fields)
          if (typeof record?.[name] === "string" && record[name])
            fields[name] = record[name];
        set(fields);
        remember(fields);
      })
      .catch((e) => {
        if (active) report(message(e));
      });
    return () => {
      active = false;
    };
  }, [view, personal, business?.id, business?.name, user.id, retry]);

  if (!data)
    return (
      <div className="na-surface">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button onClick={() => again((n) => n + 1)}>Try again</button>
          </>
        ) : (
          <p>Loading {personal ? "your profile" : "business settings"}…</p>
        )}
      </div>
    );
  function control(id: string) {
    return {
      value: data![id],
      onChange: (
        e: React.ChangeEvent<
          HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
        >,
      ) => {
        set({ ...data, [id]: e.target.value });
        notify("");
        report("");
      },
    };
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dirty || !writable || busy) return;
    const fields = Object.fromEntries(
      Object.entries(data!).map(([k, v]) => [k, v.trim()]),
    );
    if (!fields[personal ? "full_name" : "name"]) {
      report("A name is required.");
      return;
    }
    save(true);
    report("");
    notify("");
    try {
      await api("save_" + view, { ...fields, ...key });
      remember(fields);
      set(fields);
      notify(personal ? "Profile saved." : "Business settings saved.");
      refresh();
    } catch (e) {
      report(message(e));
    } finally {
      save(false);
    }
  }
  return (
    <form
      className="na-surface na-details"
      onInvalidCapture={(e) => {
        const group = (e.target as HTMLElement).closest(".na-group");
        if (group?.id) selectSection(group.id.slice(3));
      }}
      onSubmit={submit}
    >
      <Identity
        name={
          (personal ? data.full_name : data.name).trim() ||
          (personal ? user.email : business!.name)
        }
        sub={
          personal ? user.email : business!.industry + " · " + business!.status
        }
      />
      <div className="na-shortcuts" role="group" aria-label="Jump to settings">
        {[
          ["details", personal ? "Personal details" : "Company"],
          ["preferences", personal ? "Mailbox" : "Location"],
          ["signature", personal ? "Signature" : "Receipts"],
          ...(personal && !local ? [["security", "Security & 2FA"]] : []),
        ].map(([id, label]) => (
          <button
            type="button"
            className="plain"
            key={id}
            aria-pressed={section === id}
            onClick={() => selectSection(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {!writable && (
        <p className="na-note">
          Only the business owner can change these settings.
        </p>
      )}
      <fieldset disabled={!writable || busy}>
        <div
          className="na-group"
          hidden={section !== "details"}
          id="na-details"
          tabIndex={-1}
        >
          <div>
            <h3>{personal ? "Personal details" : "Business details"}</h3>
            <p>
              {personal
                ? "These details belong to your account across all workspaces."
                : desktop?"Saved only on this PC. Your subscription name stays unchanged.":"Workspace members can see these details. Use business contact information."}
            </p>
          </div>
          <div className="na-fields">
            <label className="na-wide">
              {personal ? "Full name" : "Business name"}
              <input
                {...control(personal ? "full_name" : "name")}
                required
                maxLength={100}
                autoComplete={personal ? "name" : "organization"}
              />
            </label>
            {personal ? (
              <label>
                Department
                <input
                  {...control("department")}
                  maxLength={100}
                  placeholder="Operations"
                />
              </label>
            ) : (
              <>
                <label>
                  Registered company name
                  <input {...control("legal_name")} maxLength={200} />
                </label>
                <label>
                  Team size
                  <select {...control("team_size")}>
                    <option value="">Choose a range</option>
                    {Array.from(
                      new Set([
                        "1",
                        "2–10",
                        "11–50",
                        "51–200",
                        "201–500",
                        "501+",
                        data.team_size,
                      ]),
                    )
                      .filter(Boolean)
                      .map((size) => (
                        <option key={size}>{size}</option>
                      ))}
                  </select>
                </label>
              </>
            )}
            {personal ? (
              <label>
                Job title
                <input
                  {...control("job_title")}
                  maxLength={100}
                  autoComplete="organization-title"
                />
              </label>
            ) : (
              <label>
                Business email
                <input
                  {...control("email")}
                  maxLength={254}
                  type="email"
                  placeholder="hello@company.com"
                />
              </label>
            )}
            <label>
              Phone number
              <input
                type="tel"
                {...control("phone")}
                autoComplete="tel"
                maxLength={40}
              />
            </label>
            {personal ? (
              <label>
                <span>
                  <LockKeyhole size={14} /> Sign-in email
                </span>
                <input value={user.email} readOnly />
              </label>
            ) : (
              <>
                <label>
                  Billing contact email
                  <input
                    {...control("billing_email")}
                    type="email"
                    maxLength={254}
                    placeholder="accounts@company.com"
                  />
                </label>
                <label>
                  Website
                  <input
                    type="url"
                    pattern="https?://.+"
                    {...control("website")}
                    placeholder="https://company.com"
                    maxLength={500}
                  />
                </label>
              </>
            )}
          </div>
        </div>
        <div
          className="na-group"
          hidden={section !== "preferences"}
          id="na-preferences"
          tabIndex={-1}
        >
          <div>
            <h3>{personal ? "Mailbox preferences" : "Business location"}</h3>
            <p>
              {personal
                ? "Choose how dates and messages appear across your workspaces."
                : "Enter the main office address and local time zone."}
            </p>
            {personal && (
              <p className="na-preview">{mailDate(new Date(), data)}</p>
            )}
          </div>
          <div className="na-fields">
            {!personal && (
              <>
                <label className="na-wide">
                  Business address
                  <textarea
                    {...control("address")}
                    rows={2}
                    autoComplete="street-address"
                    maxLength={500}
                  />
                </label>
                <label>
                  City
                  <input
                    {...control("city")}
                    autoComplete="address-level2"
                    maxLength={100}
                  />
                </label>
                <label>
                  Postal code
                  <input
                    {...control("postal_code")}
                    autoComplete="postal-code"
                    maxLength={24}
                  />
                </label>
                <label>
                  Country or region
                  <input
                    {...control("country")}
                    autoComplete="country-name"
                    maxLength={100}
                  />
                </label>
              </>
            )}
            <label>
              Time zone
              <select {...control("timezone")}>
                {Array.from(new Set([data.timezone, ...zones])).map((zone) => (
                  <option key={zone} value={zone}>
                    {zone.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            {personal && (
              <>
                <label>
                  Date format
                  <select {...control("date_format")}>
                    <option value="en-GB">31 Dec 2026</option>
                    <option value="en-US">Dec 31, 2026</option>
                    <option value="en-CA">2026-12-31</option>
                  </select>
                </label>
                <label>
                  Time format
                  <select {...control("clock_format")}>
                    <option value="24h">24-hour</option>
                    <option value="12h">12-hour (AM/PM)</option>
                  </select>
                </label>
                <label>
                  Message order
                  <select {...control("inbox_order")}>
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                  </select>
                </label>
              </>
            )}
          </div>
        </div>
        <div
          className="na-group"
          hidden={section !== "signature"}
          id="na-signature"
          tabIndex={-1}
        >
          <div>
            <h3>{personal ? "Email signature" : "Receipt footer"}</h3>
            <p>
              {personal
                ? "New messages include this signature. You can edit it before sending."
                : "Add a return policy or a short thank-you to your printed receipts."}
            </p>
          </div>
          <div>
            <label>
              {personal ? "Signature" : "Footer text"}
              <textarea
                rows={4}
                {...control(personal ? "signature" : "receipt_footer")}
                maxLength={500}
              />
            </label>
            <small>
              {data[personal ? "signature" : "receipt_footer"].length} / 500
            </small>
            {personal && (
              <label>
                Signature on replies
                <select {...control("reply_signature")}>
                  <option value="include">Include signature</option>
                  <option value="omit">Leave replies blank</option>
                </select>
              </label>
            )}
          </div>
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {writable && (
        <div className="na-actions">
          <span role="status">
            {status ? (
              <>
                <Check size={16} />
                {status}
              </>
            ) : dirty ? (
              "Unsaved changes"
            ) : (
              ""
            )}
          </span>
          <button
            type="button"
            className="plain"
            disabled={busy || !dirty}
            onClick={() => {
              set(original);
              report("");
              notify("");
            }}
          >
            Discard
          </button>
          <button disabled={!dirty || busy}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      )}
    </form>
  );
}

const folders = ["Inbox", "Drafts", "Outbox", "Sent"] as const;
type Folder = (typeof folders)[number];
function folder(row: Pick<MailRow, "status">): Folder {
  if (row.status === "draft") return "Drafts";
  if (
    row.status === "queued" ||
    row.status === "sending" ||
    row.status === "failed"
  )
    return "Outbox";
  return "Sent";
}
const descriptions = {
  Inbox: "Messages from members of this workspace appear here.",
  Drafts: "Choose Compose, then save a draft to finish it later.",
  Outbox: "Messages waiting for delivery or needing attention appear here.",
  Sent: "Sent messages will appear here after you send your first email.",
};
const stateText = {
  draft: "Draft",
  queued: "Queued",
  sending: "Sending",
  failed: "Failed",
  delivered: "Delivered",
  internal: "Workspace message",
  sent: "Sent",
};

function Compose({
  draft,
  onClose,
  onSave,
  business,
  user,
}: {
  draft: Draft;
  onClose: () => void;
  onSave: (result: { id: string; status: MailRow["status"] }) => void;
  business: Business;
  user: User;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, set] = useState(draft),
    [error, report] = useState(""),
    [busy, lock] = useState(false);
  const [confirming, review] = useState(false);
  const dirty =
    text.recipient !== draft.recipient ||
    text.subject !== draft.subject ||
    text.body !== draft.body;
  useUnsaved(dirty);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  function close() {
    if (!busy && (!dirty || window.confirm("Discard these unsaved changes?")))
      onClose();
  }
  function control(key: keyof Omit<Draft, "id">) {
    return {
      value: text[key],
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
      ) => {
        set({ ...text, [key]: e.target.value });
        report("");
      },
    };
  }
  async function commit(send: boolean) {
    if (busy) return;
    lock(true);
    report("");
    try {
      const result = await api("save_mail", {
        business_id: business.id,
        id: text.id,
        recipient: text.recipient.trim().toLowerCase(),
        subject: text.subject.trim(),
        body: text.body.trim(),
        send,
      });
      onSave(result);
    } catch (e) {
      report(message(e));
      review(false);
    } finally {
      lock(false);
    }
  }
  return (
    <dialog
      className="na-compose"
      ref={dialog}
      aria-labelledby="na-title"
      onCancel={(event) => {
        event.preventDefault();
        if (confirming && !busy) review(false);
        else close();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.body.trim() || !text.subject.trim()) {
            report("Enter a subject and message.");
            return;
          }
          if (confirming) void commit(true);
          else review(true);
        }}
      >
        <div className="na-row">
          <h2 id="na-title">
            {confirming ? "Review email" : text.id ? "Edit draft" : "New email"}
          </h2>
          <button
            type="button"
            className="plain"
            aria-label="Close composer"
            onClick={close}
            disabled={busy}
          >
            <X size={19} />
          </button>
        </div>
        <p>
          From {user.email} · {business.name}
        </p>
        {confirming ? (
          <div className="na-review">
            <p>
              To <strong>{text.recipient}</strong>
            </p>
            <h3>{text.subject}</h3>
            <div className="na-message">{text.body}</div>
            <p className="na-note">
              {local
                ? "Local preview delivers to workspace members only. External emails stay queued."
                : "Workspace members receive internal messages. Approved owners send to other recipients through the shared Gmail account."}
            </p>
          </div>
        ) : (
          <fieldset disabled={busy}>
            <label>
              To
              <input
                {...control("recipient")}
                placeholder="recipient@example.com"
                type="email"
                required
                maxLength={254}
                autoComplete="off"
              />
            </label>
            <label>
              Subject
              <input {...control("subject")} required maxLength={160} />
            </label>
            <label>
              Message
              <textarea
                rows={9}
                aria-label="Message"
                {...control("body")}
                required
                maxLength={10000}
              />
            </label>
          </fieldset>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="na-actions">
          {confirming ? (
            <button
              className="plain"
              type="button"
              onClick={() => review(false)}
              disabled={busy}
            >
              Edit email
            </button>
          ) : (
            <button
              className="plain"
              type="button"
              disabled={busy || !dirty}
              onClick={() => commit(false)}
            >
              Save draft
            </button>
          )}
          <button disabled={busy} type="submit">
            {confirming && <Send size={16} />}
            {busy ? "Working…" : confirming ? "Send email" : "Review email"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
function Mailbox({ user, business }: { user: User; business: Business }) {
  const [mail, setMail] = useState<MailRow[]>(),
    [profile, setProfile] = useState<Profile>({});
  const [current, select] = useState<Folder>("Inbox"),
    [selected, open] = useState<string>();
  const [query, search] = useState(""),
    [draft, edit] = useState<Draft>();
  const [status, notify] = useState(""),
    [error, report] = useState(""),
    [busy, lock] = useState(false);
  const payload = { business_id: business.id };
  const seq = useRef(0);
  const self = user.email.toLowerCase();
  function matches(row: MailRow, tab: Folder) {
    if (tab === "Inbox")
      return row.status === "internal" && row.recipient.toLowerCase() === self;
    return row.sender.toLowerCase() === self && folder(row) === tab;
  }
  async function load() {
    const id = ++seq.current;
    lock(true);
    report("");
    try {
      const [rows, person] = await Promise.all([
        api("mail", payload),
        api("profile"),
      ]);
      if (seq.current !== id) return;
      setMail(
        rows
          .slice()
          .sort(
            (a: MailRow, b: MailRow) =>
              (person?.inbox_order === "oldest" ? -1 : 1) *
              (Date.parse(b.created_at) - Date.parse(a.created_at)),
          ),
      );
      setProfile(person || {});
    } catch (e) {
      if (seq.current === id) report(message(e));
    } finally {
      if (seq.current === id) lock(false);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      seq.current++;
    };
  }, [business.id, user.id]);
  const signature = profile.signature ? "\n\n" + profile.signature : "";
  const normalized = query.trim().toLowerCase();
  const filtered = mail?.filter(
    (m) =>
      matches(m, current) &&
      [m.recipient, m.sender, m.subject, m.body]
        .join(" ")
        .toLowerCase()
        .includes(normalized),
  );
  const row = filtered?.find((m) => m.id === selected);
  function switchTo(tab: Folder) {
    open(undefined);
    search("");
    select(tab);
    notify("");
  }
  function date(value: string) {
    return mailDate(new Date(value), profile);
  }
  function saved(result: {
    id: string;
    status: MailRow["status"];
    reason?: string;
  }) {
    edit(undefined);
    switchTo(folder(result));
    notify(
      {
        draft: "Draft saved.",
        internal: "Message delivered to the workspace inbox.",
        queued: local
          ? "Queued in the local preview. No external email was sent."
          : "Queued for delivery. Check the Outbox for updates.",
        failed: result.reason || "Delivery failed. Check your outbox.",
        sending: "Sending. Check your outbox for updates.",
        sent: "Email sent.",
        delivered: "Email delivered.",
      }[result.status],
    );
    void load();
  }
  async function discard(id: string) {
    if (!window.confirm("Delete this draft permanently?")) return;
    lock(true);
    report("");
    try {
      await api("delete_mail", { ...payload, id });
      open(undefined);
      notify("Draft deleted.");
      await load();
    } catch (e) {
      report(message(e));
      lock(false);
    }
  }
  return (
    <div className="na-surface na-mail">
      <div className="na-row">
        <div>
          <h2>{user.email}</h2>
          <p>
            {local
              ? "External delivery is disabled in local preview."
              : "Team messages stay in the workspace. External sending requires an approved workspace owner."}
          </p>
        </div>
        <button
          disabled={!mail || busy}
          onClick={() => edit({ recipient: "", subject: "", body: signature })}
        >
          <PencilLine size={17} /> Compose
        </button>
      </div>
      <div className="na-folders" aria-label="Mail folders" role="group">
        {folders.map((tab) => (
          <button
            key={tab}
            aria-pressed={current === tab}
            onClick={() => switchTo(tab)}
          >
            {tab}
            {!!mail && (
              <span>{mail.filter((m) => matches(m, tab)).length}</span>
            )}
          </button>
        ))}
      </div>
      <div className="na-row">
        {row ? (
          <button className="plain" onClick={() => open(undefined)}>
            <ArrowLeft size={16} /> Back to {current}
          </button>
        ) : (
          <label className="na-search">
            <Search size={16} />
            <input
              type="search"
              aria-label={"Search " + current}
              value={query}
              onChange={(e) => {
                open(undefined);
                search(e.target.value);
              }}
              placeholder={"Search " + current}
            />
          </label>
        )}
        <button
          className="plain"
          disabled={busy}
          aria-label="Refresh mailbox"
          onClick={() => {
            notify("");
            void load();
          }}
        >
          <RefreshCw size={17} />
        </button>
      </div>
      {status && (
        <p className="na-note" role="status">
          {status}
        </p>
      )}
      {error && <p role="alert">{error} Use Refresh mailbox to try again.</p>}
      {busy && <p role="status">Updating mailbox…</p>}
      {row ? (
        <article>
          <div className="na-row">
            <h2>{row.subject || "(No subject)"}</h2>
            <span>{stateText[row.status]}</span>
          </div>
          <small>From {row.sender}</small>
          <small>To {row.recipient || "(No recipient)"}</small>
          <small>{date(row.created_at)}</small>
          <div className="na-message">{row.body || "(Empty message)"}</div>
          <div className="na-actions">
            {current === "Drafts" ? (
              <>
                <button
                  className="plain"
                  disabled={busy}
                  onClick={() => discard(row.id)}
                >
                  <Trash2 size={16} /> Delete draft
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    edit({
                      id: row.id,
                      recipient: row.recipient,
                      subject: row.subject,
                      body: row.body,
                    })
                  }
                >
                  <PencilLine size={16} /> Edit draft
                </button>
              </>
            ) : current === "Inbox" ? (
              <button
                disabled={busy}
                onClick={() =>
                  edit({
                    recipient: row.sender,
                    subject: (/^Re:/i.test(row.subject)
                      ? row.subject
                      : "Re: " + row.subject
                    ).slice(0, 160),
                    body: profile.reply_signature === "omit" ? "" : signature,
                  })
                }
              >
                <Reply size={17} /> Reply
              </button>
            ) : (
              row.status === "failed" && (
                <button
                  disabled={busy}
                  onClick={() =>
                    edit({
                      recipient: row.recipient,
                      subject: row.subject,
                      body: row.body,
                    })
                  }
                >
                  Copy to new email
                </button>
              )
            )}
          </div>
        </article>
      ) : filtered?.length ? (
        <div>
          {filtered.map((m) => (
            <button
              className="na-mail-row"
              key={m.id}
              onClick={() => {
                open(m.id);
                notify("");
              }}
            >
              <strong>
                {current === "Inbox"
                  ? m.sender
                  : m.recipient || "(No recipient)"}
              </strong>
              <span>
                {m.subject || "(No subject)"}
                <small>{m.body || "(Empty message)"}</small>
              </span>
              <span>
                <small>{date(m.created_at)}</small>
                <small>{stateText[m.status]}</small>
              </span>
            </button>
          ))}
        </div>
      ) : mail && !error && !busy ? (
        <div className="na-empty">
          <Mail size={28} />
          <h3>{normalized ? "No matching emails" : current + " is empty"}</h3>
          <p>
            {normalized
              ? "Try another address or subject."
              : descriptions[current]}
          </p>
        </div>
      ) : null}
      {draft && (
        <Compose
          {...{ user, business, draft }}
          onClose={() => edit(undefined)}
          onSave={saved}
        />
      )}
    </div>
  );
}

export function Account(props: Props) {
  const [section, selectSection] = useState(() =>
    props.view === "profile" && location.hash === "#security" && !local
      ? "security"
      : "details",
  );
  if (!props.business && props.view !== "profile")
    return <p>Select a business to open this page.</p>;
  return (
    <div
      className="na-account"
      key={[props.user.id, props.business?.id, props.view].join("/")}
    >
      {props.view === "email" ? (
        <Mailbox user={props.user} business={props.business!} />
      ) : (
        <>
          <Details {...props} section={section} selectSection={selectSection} />
          {props.view === "profile" && !local && section === "security" && (
            <div id="na-security" tabIndex={-1}>
              <Security />
            </div>
          )}
        </>
      )}
    </div>
  );
}
