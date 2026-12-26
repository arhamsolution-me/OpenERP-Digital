import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import "./popup.css";

export function Popup({
  title,
  children,
  close,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="erp-popup"
      aria-labelledby={id}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="ep-title">
        <h2 id={id}>{title}</h2>
        <button
          type="button"
          disabled={busy}
          aria-label="Close dialog"
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <div className="ep-content">{children}</div>
    </dialog>
  );
}
export function Action({
  title,
  trigger,
  children,
  className = "plain",
  busy = false,
}: {
  title: string;
  trigger: ReactNode;
  children: ReactNode;
  className?: string;
  busy?: boolean;
}) {
  const [open, set] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={className}
        onClick={() => set(true)}
      >
        {trigger}
      </button>
      {open && (
        <Popup title={title} busy={busy} close={() => set(false)}>
          {children}
        </Popup>
      )}
    </>
  );
}
