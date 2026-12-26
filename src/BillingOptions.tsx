import { useState } from "react";
import { limits, period, discount, type Term } from "./term";
import "./billing.css";

export function BillingOptions({
  term,
  onChange,
  mega=false,
}: {
  term: Term;
  onChange: (t: Term) => void;
  mega?:boolean;
}) {
  const [custom, setCustom] = useState(term.count > 1);
  const [draft, setDraft] = useState(String(term.count));
  const [invalid, setInvalid] = useState(false);
  function choose(unit: Term["unit"], count: number) {
    setDraft(String(count));
    setInvalid(false);
    onChange({ ...term, unit, count });
  }
  return (
    <div className="bill-options">
      <div>
        <strong>Workspace</strong>
        <div className="bill-switch">
          {(["personal", "business"] as const).map((plan) => (
            <button
              type="button"
              key={plan}
              aria-pressed={term.plan === plan}
              onClick={() => onChange({ ...term, plan })}
            >
              {plan === "personal" ? "Personal · −10%" : "Business"}
            </button>
          ))}
        </div>
        <small>
          {term.plan === "personal"
            ? "Save 10% on every module for a single owner."
            : "Standard rates include managers, staff and role controls."}{" "}
        </small>
      </div>
      <div>
        <strong>Billing cycle</strong>
        <div className="bill-switch">
          {(["month", "year", "custom"] as const).map((unit, i) => (
            <button
              type="button"
              key={unit}
              aria-pressed={custom ? unit === "custom" : unit === term.unit}
              onClick={() => {
                setCustom(unit === "custom");
                if(unit==="custom"&&term.unit==="once")choose("month",3);
                if (unit !== "custom") choose(unit, 1);
              }}
            >
              {["Monthly −20%", "Yearly −35%", "Custom"][i]}
            </button>
          ))}
          {mega&&<button type="button" aria-pressed={term.unit==="once"} onClick={()=>{setCustom(false);choose("once",1)}}>Mega · Once</button>}
        </div>
        {custom && (
          <div className="bill-custom">
            <span>Every</span>
            <input
              aria-label="Number of billing periods"
              type="number"
              min="1"
              max={limits[term.unit]}
              value={draft}
              onBlur={() => choose(term.unit, term.count)}
              onChange={(e) => {
                const n = e.target.valueAsNumber;
                setDraft(e.target.value);
                if (Number.isInteger(n) && n > 0 && n <= limits[term.unit])
                  choose(term.unit, n);
                else setInvalid(true);
              }}
            />
            <select
              aria-label="Billing unit"
              value={term.unit}
              onChange={(e) => {
                const unit = e.target.value as Term["unit"];
                choose(unit, Math.min(term.count, limits[unit]));
              }}
            >
              {["month","year"].map((u) => (
                <option key={u} value={u}>
                  {u}
                  {term.count === 1 ? "" : "s"}
                </option>
              ))}
            </select>
          </div>
        )}
        <small>
          {invalid
            ? "Enter 1 to " + limits[term.unit] + ". Current cycle retained."
            : term.unit==="once"?"New workspace · Pay once for selected modules. No renewal.":discount(term)+"% off · Price per " + period(term) + "."}{" "}
        </small>
      </div>
    </div>
  );
}
