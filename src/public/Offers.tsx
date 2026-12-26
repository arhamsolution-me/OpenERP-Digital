import {paymentLink,planTitle,quote} from "../plans";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { label, money, resolve, sum, templates } from "../catalog";
import { discount, months, parseTerm, type Term } from "../term";
import "./offers.css";

const periods = [
  ["1 month", "month", 1],
  ["3 months", "month", 3],
  ["6 months", "month", 6],
  ["1 year", "year", 1],
  ["2 years", "year", 2],
  ["3 years", "year", 3],
  ["Mega", "once", 1],
] as const;

export function Offers() {
  const [params] = useSearchParams();
  const bundles = templates.filter(t => t.modules.length);
  const [industry, choose] = useState(
    bundles.find(t => t.name === params.get("industry")) ?? bundles[0],
  );
  const [plan, setPlan] = useState<Term["plan"]>(parseTerm(params).plan);
  const ids = resolve(industry.modules);
  const monthly = sum(ids);
  return (
    <section className="np-bound offers">
      <h1>Workspace <em>offers.</em></h1>
      <Link to={"/pricing?industry=Custom&plan="+plan}>Build a custom plan →</Link>
      <div className="offers-controls">
        <label>Industry
          <select value={industry.name} onChange={e => choose(bundles.find(t => t.name === e.target.value)!)}>
            {bundles.map(t => <option key={t.name} value={t.name}>{planTitle(t.name)}</option>)}
          </select>
        </label>
        <div role="group" aria-label="Workspace plan">
          {(["business", "personal"] as const).map(p => (
            <button key={p} aria-pressed={plan===p} onClick={() => setPlan(p)}>
              {p === "personal" ? "Personal" : "Business"}
            </button>
          ))}
        </div>
      </div>
      <div className="offers-layout">
        <aside>
          <h2>{planTitle(industry.name)}</h2>
          <p>{plan === "business" ? "For teams with shared access." : "One user. An extra 10% off discounted prices."}</p>
          <ul>
            {ids.map(id => <li key={id}>{label(id)}<span>{money(sum([id]))}</span></li>)}
          </ul>
          <strong>Monthly list price <span>{money(monthly)}</span></strong>
        </aside>
        <div className="offers-compare" aria-live="polite">
          <table aria-label={industry.name+" "+plan+" offers"}>
            <thead><tr><th>Term</th><th>You save</th><th>Term total</th><th>Plan</th></tr></thead>
            <tbody>
              {periods.map(([title,unit,count]) => {
                const query = new URLSearchParams({industry:industry.name,unit,count:String(count),plan});
                const term = parseTerm(query);
                const total = quote(ids,term);
                const saving = monthly*months(term)-total;
                const mega = unit==="once";
                return (
                  <tr key={title}>
                    <th scope="row">{title}<small>{mega?"One-time":discount(term)+"% off"+(plan==="personal"?" + 10%":"")}</small></th>
                    <td><span className="offer-label" aria-hidden="true">You save</span>{mega ? "—" : money(saving)}</td>
                    <td><span className="offer-label" aria-hidden="true">Term total</span><strong>{money(total)}</strong></td>
                    <td><div className="offer-actions"><Link aria-label={"Review "+title+" offer"} to={"/pricing?"+query.toString()}>
                      <span>Review</span> <ArrowRight size={17}/>
                    </Link><a aria-label={"WhatsApp · "+title+" plan"} href={paymentLink(industry.name,ids,term,total)} target="_blank" rel="noopener noreferrer">WhatsApp</a></div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p>Savings use the monthly list price for the same period. Each module is rounded to the nearest rupee. Mega is for new workspaces only.</p>
        </div>
      </div>
    </section>
  );
}
