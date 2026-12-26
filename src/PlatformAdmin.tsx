import { Action } from "./Popup";
import { useEffect, useState, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { api, message } from "./api";
import { catalog, money } from "./catalog";
import {available} from "./plans";
import { AdminDirectory } from "./AdminDirectory";
import { Summary, Metrics } from "./AdminMetrics";
import "./platform.css";

const tabs = [
  "Summary",
  "Users",
  "Businesses",
  "Subscriptions",
  "Usage",
  "Module pricing",
  "Audit log",
];
function Prices() {
  const [page, jump] = useState(0);
  const [query, search] = useState(""),
    [saving, lock] = useState(false),
    [error, report] = useState(""),
    [msg, notify] = useState("");
  const list = available().filter((m) =>
    m.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <section className="pa-sheet">
      <div className="pa-search">
      <input
        type="search"
        placeholder="Find a module"
        aria-label="Find a module"
        value={query}
        onChange={(e) => {
          jump(0);
          search(e.target.value);
        }}
      />
        <small>Edit list prices · Monthly offers shown</small>
      </div>
      {error && <p role="alert">{error}</p>}
      {msg && <p role="status">{msg}</p>}
      {!list.length && <p>No matching modules.</p>}
      <div className="pa-scroll"><table className="pa-table" aria-label="Monthly module pricing">
      <thead><tr><th>Module</th><th>Personal</th><th>Business</th><th>Actions</th></tr></thead>
      <tbody>{list.slice(page * 10, page * 10 + 10).map((m) => (
        <tr key={m.id + "-" + m.price}>
          <th scope="row">{m.name}</th>
          <td>{money(Math.round(m.price * 72/100))}</td>
          <td>{money(Math.round(m.price*80/100))}</td>
          <td>
          <Action
            title={"Edit price · " + m.name}
            trigger="Edit price"
            busy={saving}
          >
            {error && <p role="alert">{error}</p>}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const price = Number(
                  new FormData(e.currentTarget).get("price"),
                );
                report("");
                notify("");
                lock(true);
                try {
                  await api("price", { id: m.id, price });
                  m.price = price;
                  notify(m.name + " updated to " + money(price));
                } catch (e) {
                  report(message(e));
                } finally {
                  lock(false);
                }
              }}
            >
              <span>
                {m.name}
                <small>Monthly list price · {money(m.price)}</small>
              </span>
              <input
                aria-label={m.name}
                name="price"
                type="number"
                min={1}
                max={999999}
                defaultValue={m.price}
                required
              />
              <button disabled={saving}>Save</button>
            </form>
          </Action>
          </td>
        </tr>
      ))}</tbody></table></div>
      {list.length > 10 && (
        <div className="ep-pager">
          <button disabled={!page} onClick={() => jump(page - 1)}>
            Previous
          </button>
          <span>
            {page + 1} / {Math.ceil(list.length / 10)}
          </span>
          <button
            disabled={page * 10 + 10 >= list.length}
            onClick={() => jump(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
export function Admin() {
  const [params, setParams] = useSearchParams();
  const tab = tabs.find((t) => t === params.get("section")) || tabs[0];
  function choose(t: string) {
    setParams({ view: "admin", section: t });
    window.scrollTo(0, 0);
  }
  const [data, set] = useState<any>(),
    [error, report] = useState(""),
    [busy, lock] = useState(false),
    [updated, stamp] = useState("");
  const version = useRef(0);
  async function reload() {
    const n = ++version.current;
    lock(true);
    report("");
    try {
      const next = await api("admin");
      const fresh = await api("catalog");
      if (n === version.current)
        for (const module of catalog) {
          const found = fresh.find((m: any) => m.id === module.id);
          if (found) module.price = found.price;
        }
      if (n === version.current) {
        set(next);
        stamp(new Date().toLocaleTimeString());
      }
    } catch (e) {
      if (n === version.current) {
        set(undefined);
        report(message(e));
      }
    } finally {
      if (n === version.current) lock(false);
    }
  }
  useEffect(() => {
    void reload();
    return () => {
      version.current++;
    };
  }, []);
  if (!data)
    return error ? (
      <div>
        <p role="alert">{error}</p>
        <button onClick={reload}>Retry</button>
      </div>
    ) : (
      <p role="status">Loading platform dashboard…</p>
    );
  return (
    <div className="pa">
      <div className="pa-top">
        <button
          className="plain"
          disabled={busy}
          onClick={reload}
          title="Refresh platform data"
          aria-label="Update platform data"
        >
          <RefreshCw size={15} />
          {busy ? "Updating…" : "Updated " + updated}
        </button>
      </div>
      {tab === "Summary" ? (
        <Summary data={data} choose={choose} />
      ) : tab === "Users" || tab === "Businesses" ? (
        <AdminDirectory key={tab} {...{ data, tab, reload }} />
      ) : tab === "Module pricing" ? (
        <Prices />
      ) : (
        <Metrics key={tab} {...{ data, tab, reload }} />
      )}
    </div>
  );
}
