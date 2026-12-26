import {quote} from "../plans";
import { useState } from "react";

import { ChevronDown } from "lucide-react";
import { label, money, resolve, sum } from "../catalog";

const roles = [
  [
    "Owner",
    "Set up the business, review its subscription and manage team access. Invite a manager or a staff member using their email.",
  ],
  [
    "Manager",
    "Oversee daily work and manage records in the business. For example, a manager can check inventory, review orders and record a purchase.",
  ],
  [
    "Staff",
    "Carry out daily tasks in the tools available to the team. Staff can record sales without access to payroll or salary details.",
  ],
];
export function AccessGuide() {
  const [role, set] = useState(0);
  return (
    <div className="np-roles">
      <div role="group" aria-label="Example roles">
        {roles.map(([title], i) => (
          <button key={title} aria-pressed={i === role} onClick={() => set(i)}>
            {title}
          </button>
        ))}
      </div>
      <p aria-live="polite" key={role}>
        {roles[role][1]}
      </p>
    </div>
  );
}
export function PricingGuide() {
  const example = resolve(["payroll", "attendance"]);
  const answers = [
    ["How do I pay?", "Choose a plan and open WhatsApp. Send your selection to +92 303 0111550 for payment instructions and confirmation. Opening the chat does not activate a plan."],
    [
      "Why are some modules selected together?",
      example.length === 3
        ? "Payroll and attendance both need employee records. Together, " +
          example.map(label).join(", ") +
          " cost " +
          money(quote(example)) +
          " a month. Employees is billed once."
        : "Required modules provide shared records. If two tools use the same module, it appears only once in your estimate.",
    ],
    [
      "How do I remove a required module?",
      "Look under its name to see which tools require it. Deselect those tools first. Use Clear selection to start over.",
    ],
    [
      "Does changing the estimate change my subscription?",
      "No. This calculator only prepares a selection for onboarding. Your existing business stays unchanged.",
    ],
    [
      "What happens after I sign up?",
      "Name your business and review the modules. You can adjust the selection during onboarding. Review the recurring price in Pakistani rupees before starting your seven-day trial.",
    ],
  ];
  return (
    <section className="np-guide np-intro">
      <h2>Pricing questions</h2>
      <div>
        {answers.map(([title, copy]) => (
          <details key={title}>
            <summary>
              {title}
              <ChevronDown size={19} />
            </summary>
            <p>{copy}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
