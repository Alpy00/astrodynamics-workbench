/** An orbit with a small moon at its far end. */
export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <ellipse cx="16" cy="16" rx="13.4" ry="8.2" transform="rotate(-38 16 16)" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="11.2" cy="19.8" r="3.4" fill="currentColor" />
      <circle cx="26.4" cy="7.9" r="3.6" fill="currentColor" stroke="var(--bg)" strokeWidth="1.8" />
    </svg>
  );
}
