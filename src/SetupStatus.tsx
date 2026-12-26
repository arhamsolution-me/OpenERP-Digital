import {paymentLink} from "./plans";
import {parseTerm} from "./term";
import { useEffect, useState } from "react";
import { api, desktop,openWeb, message, type Business } from "./api";
import { money } from "./catalog";
import { Link } from "react-router-dom";
import "./setup-status.css";
import { CalendarClock, ExternalLink } from "lucide-react";

export function SetupStatus({
  b,
  expired,
  uid,
}: {
  b: Business;
  expired: boolean;
  uid: string;
}) {
  const [details, setDetails] = useState<Record<string, string>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const owner = b.role === "owner";
  useEffect(() => {
    if (!owner || expired || (!desktop && b.storage_mode==="desktop")) return;
    api("settings", { business_id: b.id })
      .then(setDetails)
      .catch((e) => setError(message(e)));
  }, [b.id, expired, owner]);
  const fields: Record<string, string> = {
    email: "business email",
    phone: "phone",
    country: "country",
    city: "city",
    address: "address",
    team_size: "team size",
  };
  if (details?.name === "My workspace") fields.name = "company name";
  const missing = Object.keys(fields).filter(
    (k) => !details?.[k]?.trim() || k === "name",
  );
  const total = Object.keys(fields).length + (fields.name ? 2 : 3);
  const end = b.trial_ends_at && new Date(b.trial_ends_at);
  async function subscribe() {
    const term=parseTerm(new URLSearchParams({plan:b.plan||"business",unit:b.billing_unit||"month",count:String(b.billing_count||1)}));
    const url=paymentLink(b.industry,b.modules,term,Number(b.cycle_total??b.monthly),b.name,"activate");
    setError("");
    try {
      if(desktop){setBusy(true);await openWeb(url)}
      else window.open(url,"_blank","noopener,noreferrer");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if(desktop && !expired && end && ["Retail","Restaurant","HR","Custom"].includes(b.industry)){
    const extended = b.trial_started_at && +end-Date.parse(b.trial_started_at)>604800000;
    return <div className="retail-plan">
      <section>
        <div className="plan-heading">
          <strong><CalendarClock size={19}/>{extended?"Extended":"7-day"} free trial</strong>
          {owner && <button onClick={subscribe}>Pay via WhatsApp <ExternalLink size={15}/></button>}
        </div>
        <div className="plan-facts">
          <div>Access until<time dateTime={end.toISOString()}>{end.toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})} · {end.toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit"})}</time></div>
          {owner && <div>{b.plan==="personal"?"Personal":"Business"} plan<strong>{money(Number(b.cycle_total))} <span>/ {b.billing_count===1?b.billing_unit:b.billing_count+" "+b.billing_unit+"s"}</span></strong></div>}
        </div>
        <p>No automatic charge.{owner && " Contact us on WhatsApp for payment instructions."}</p>
      </section>
      {details && missing.length>0 && <section>
        <div className="plan-heading"><strong>Workspace setup</strong><b>{Math.round(100*(total-missing.length)/total)}%</b></div>
        <progress aria-label="Workspace setup" max={total} value={total-missing.length}/>
        <p>Still to add — {missing.map(k=>fields[k]).join(", ")}.</p>
        <Link to="/app?view=settings">Finish setup →</Link>
      </section>}
      {error && <p role="alert">{error}</p>}
    </div>
  }
  return (
    <>
      {end && (
        <section className="setup-strip">
          <div>
            <strong>
              {expired
                ? "Your free trial has ended"
                : b.trial_started_at &&
                    Date.parse(b.trial_ends_at!) -
                      Date.parse(b.trial_started_at) >
                      604800000
                  ? "Extended free trial"
                  : "7-day free trial"}
            </strong>
            <p>
              {expired
                ? owner
                  ? "Subscribe to reopen this workspace."
                  : "Ask your workspace owner to subscribe."
                : "Access until " +
                  end.toLocaleString() +
                  ". No automatic charge."}
            </p>
            {owner && (
              <p>
                {b.plan === "personal" ? "Personal" : "Business"} ·{" "}
                {money(Number(b.cycle_total))} every{" "}
                {b.billing_count === 1
                  ? b.billing_unit
                  : b.billing_count + " " + b.billing_unit + "s"}
              </p>
            )}
            {owner && !expired && (
              <p>
                Send your plan on WhatsApp to arrange payment.
              </p>
            )}

          </div>
          {owner && (
            <button disabled={busy} onClick={subscribe}>
              {busy
                ? "Opening…"
                : "Pay via WhatsApp"}
            </button>
          )}
        </section>
      )}
      {details && missing.length > 0 && (
        <section className="setup-strip setup-check">
          <div>
            <strong>
              Workspace setup ·{" "}
              {Math.round(((total - missing.length) * 100) / total)}% complete
            </strong>
            <progress max={total} value={total - missing.length} />
            <p>Still to add — {missing.map((k) => fields[k]).join(", ")}.</p>
          </div>
          <Link to="/app?view=settings">Finish setup →</Link>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
