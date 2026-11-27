/** The ExaSpark ring: its neutral arcs take the text colour; the lime, blue and orange parts never change. */
export function SparkMark({ size = 20 }: { size?: number }) {
  return (
    <svg className="spark-mark" viewBox="0 0 48 48" width={size} height={size} fill="none" aria-hidden="true">
      <path d="M18.75 7.83 A17 17 0 0 1 37.40 13.53" stroke="currentColor" strokeWidth="4.5" />
      <path d="M9.58 33.01 A17 17 0 0 1 8.47 17.08" stroke="currentColor" strokeWidth="4.5" />
      <path d="M39.98 18.19 A17 17 0 0 1 41 24" stroke="#ddff00" strokeWidth="4.5" />
      <path d="M40.49 28.11 A17 17 0 0 1 37.02 34.93" stroke="#2249df" strokeWidth="4.5" />
      <path d="M33.99 37.75 A17 17 0 0 1 26.96 40.74" stroke="#2249df" strokeWidth="4.5" />
      <path d="M22.81 40.96 A17 17 0 0 1 12.63 36.63" stroke="#2249df" strokeWidth="4.5" />
      <circle cx="12.19" cy="11.77" r="3.2" fill="#ff4a20" />
    </svg>
  );
}
