export function BrandMark({ size = "1.18em" }: { size?: string | number }) {
  return (
    <svg
      viewBox="0 0 36 36"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M18 1a17 17 0 1 0 17 17h-8a9 9 0 1 1-9-9zM21 1v8a9 9 0 0 1 6 6h8A17 17 0 0 0 21 1z" />
    </svg>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <span
      className={className}
      style={{
        display: "inline-flex",
        gap: ".32em",
        alignItems: "center",
        fontWeight: 800,
        letterSpacing: "-.06em",
        lineHeight: 1,
      }}
    >
      <BrandMark size="1.42em" />
      <span style={{ display: "grid", gap: ".14em", whiteSpace: "nowrap" }}>
        OpenERP{" "}
        <span
          style={{
            letterSpacing: ".28em",
            fontSize: ".43em",
            fontWeight: 700,
            textTransform: "uppercase",
          }}
        >
          Digital
        </span>
      </span>
    </span>
  );
}
