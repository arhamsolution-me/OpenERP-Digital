import { useEffect, useState } from "react";
import { api, message, openWeb } from "../api";
import { DesktopStorage } from "../DesktopStorage";
import { Check, Printer, LockKeyhole } from "lucide-react";
export default function Preferences({ ctx, tab }: any) {
  const { b, settings } = ctx;
  const [d, set] = useState<any>({
    name: b.name,
    paper: "80mm",
    invoiceHeading: "Sales invoice",
    estimateHeading: "Estimate / Quotation",
    fontSize: "14px",
    ...settings,
  });
  const [busy, lock] = useState(false),
    [ok, note] = useState(""),
    [error, fail] = useState(""),
    [estimate, toggle] = useState(false),
    [format, preview] = useState(d.paper);
  const [hasPin, configured] = useState(false),
    [current, oldPin] = useState(""),
    [next, newPin] = useState("");
  const company = tab === "Company Info",
    owner = b.role === "owner",
    printer = tab === "Thermal Slip & Printer",
    security = tab === "Security & PIN";
  const pin = (mode: string) =>
    api("screen_pin", { business_id: b.id, mode, current, next });
  useEffect(() => {
    if (security)
      pin("status")
        .then((v) => configured(v.configured))
        .catch((e) => fail(message(e)));
  }, [tab]);
  async function submit(mode = "save") {
    lock(true);
    fail("");
    note("");
    try {
      if (security) {
        await pin(mode);
        if (mode === "lock") {
          ctx.onLock();
          return;
        }
        configured(mode === "set");
        oldPin("");
        newPin("");
        note(mode === "clear" ? "PIN removed." : "Session PIN saved.");
      } else {
        const { footer, autoPrint, ...data } = d;
        await ctx.saveSettings({
          ...data,
          ...(company ? {companySaved:"true"} : {}),
          receipt_footer: footer || "",
          autoPrint: String(!!autoPrint),
        });
        note("Saved on this computer.");
        if(company)ctx.onSaved?.();
      }
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  function field(k: string, label: string, type = "text") {
    return (
      <label>
        {label}
        <input
          required={k === "name"}
          maxLength={k === "name" ? 100 : 500}
          type={type}
          value={d[k] || ""}
          onChange={(e) => set({ ...d, [k]: e.target.value })}
        />
      </label>
    );
  }
  if (tab === "Database & Backups") return <DesktopStorage b={b} />;
  if (tab === "Supabase")
    return (
      <section className="panel">
        <h2>Supabase connection</h2>
        <p>
          Signed in to {b.name} as {b.role}. Supabase verifies access, team
          membership and subscription details. Retail transactions stay on this
          Windows profile.
        </p>
        <button
          onClick={async () => {
            try {
              await api("settings", { business_id: b.id });
              note("Workspace access verified.");
            } catch (e) {
              note(message(e));
            }
          }}
        >
          Check connection
        </button>{" "}
        <button className="plain" onClick={() => openWeb()}>
          Plans and account ↗
        </button>
        <p role="status">{ok}</p>
      </section>
    );
  if (tab === "System & About")
    return (
      <section className="panel">
        <h2>OpenERP Digital · Retail</h2>
        <p>Windows desktop · Encrypted local SQLite database</p>
        <p>
          {b.name} · {b.plan} · {b.modules.length} modules
        </p>
        <p>Powered by Devnexes Digital Solutions</p>
      </section>
    );
  return (
    <div className={printer ? "rd-preferences" : company?"rd-company":"rd-single"}>
      <form
        className="rd-pref"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(security ? "set" : "save");
        }}
      >
        {!company&&<h2>{printer ? "Receipt format & printer options" : tab}</h2>}
        <fieldset disabled={busy || !owner}>
          {security ? (
            <>
              <p>
                Use a six-digit PIN to lock the current desktop session. Closing
                the app clears the PIN. Sign in again on the next launch.
              </p>
              {hasPin && (
                <label>
                  Current PIN
                  <input
                    type="password"
                    pattern="[0-9]{6}"
                    inputMode="numeric"
                    required
                    value={current}
                    onChange={(e) => oldPin(e.target.value)}
                  />
                </label>
              )}
              <label>
                New PIN
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  pattern="[0-9]{6}"
                  value={next}
                  onChange={(e) => newPin(e.target.value)}
                />
              </label>
              {hasPin && (
                <div className="rd-actions">
                  <button type="button" onClick={() => submit("lock")}>
                    <LockKeyhole size={16} />
                    Lock now
                  </button>
                  <button
                    type="button"
                    className="plain"
                    onClick={() => submit("clear")}
                  >
                    Remove PIN
                  </button>
                </div>
              )}
              <button
                className="plain"
                type="button"
                onClick={() => ctx.go("profile")}
              >
                Profile and two-factor authentication
              </button>
            </>
          ) : company || printer ? (
            <>
              {printer && (
                <label>
                  Default paper format
                  <select
                    value={d.paper}
                    onChange={(e) => {
                      set({ ...d, paper: e.target.value });
                      preview(e.target.value);
                    }}
                  >
                    <option value="A4">A4 invoice</option>
                    <option value="80mm">80 mm thermal roll</option>
                    <option value="58mm">58 mm thermal roll</option>
                  </select>
                </label>
              )}
              {field("name", company ? "Company name" : "Store / header title")}
              {company && (
                <>
                  {field("legal_name", "Registered name")}
                  {field("registration", "Registration number")}
                  {field("contactPerson", "Contact person")}
                  {field("website", "Website")}
                  {field("country", "Country")}
                  {field("province", "Province")}
                  {field("city", "City")}
                  {field("postal_code", "Postal code")}
                </>
              )}
              {field("subtitle", "Subtitle / tagline")}
              {field("phone", "Phone")}
              {field("address", "Business address")}
              {field("tax", "NTN / STRN / Tax registration")}
              {field("email", "Business email", "email")}
              {printer && (
                <>
                  {field("invoiceHeading", "Invoice heading")}
                  {field("estimateHeading", "Estimate heading")}
                  {field("footer", "Receipt footer")}
                  <label className="rd-toggle">
                    <input
                      type="checkbox"
                      checked={!!d.autoPrint}
                      onChange={(e) =>
                        set({ ...d, autoPrint: e.target.checked })
                      }
                    />
                    Print after sale
                  </label>
                </>
              )}
            </>
          ) : (
            <>
              <label>
                Retail text size
                <select
                  value={d.fontSize}
                  onChange={(e) => set({ ...d, fontSize: e.target.value })}
                >
                  {[13, 14, 15, 16, 18].map((n) => (
                    <option key={n}>{n}px</option>
                  ))}
                </select>
              </label>
              <p style={{ fontSize: d.fontSize }}>
                Preview · Product code, stock and billing details
              </p>
            </>
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {ok && <p role="status">{ok}</p>}
        {owner && (
          <button disabled={busy}>
            <Check size={15} />
            {security ? "Set PIN" : "Save changes"}
          </button>
        )}
      </form>
      {printer && (
        <section className="rd-paper">
          <h2>Live receipt preview</h2>
          <div className="rd-actions">
            {["A4", "80mm", "58mm"].map((p) => (
              <button
                className={p === format ? "" : "plain"}
                key={p}
                onClick={() => preview(p)}
              >
                {p}
              </button>
            ))}
            <button className="plain" onClick={() => toggle(!estimate)}>
              {estimate ? "Show paid invoice" : "Show estimate"}
            </button>
            <button className="plain" onClick={() => window.print()}>
              <Printer size={16} />
              Print sample
            </button>
          </div>
          <div className="rd-preview">
            <article
              className={format === "A4" ? "rd-a4" : ""}
              style={{ width: format === "A4" ? "95%" : format }}
            >
              <h3>{d.name}</h3>
              {[d.subtitle, d.address, d.phone, d.email, d.tax]
                .filter(Boolean)
                .map((v, i) => (
                  <div key={i}>{v}</div>
                ))}
              <hr />
              <strong>{estimate ? d.estimateHeading : d.invoiceHeading}</strong>
              <p>PREVIEW · {estimate ? "Estimate" : "Paid"}</p>
              <hr />
              <div>Product · 2 × Rs. 150</div>
              <h4>Total · Rs. 300.00</h4>
              <hr />
              {d.footer}
            </article>
          </div>
        </section>
      )}
    </div>
  );
}
