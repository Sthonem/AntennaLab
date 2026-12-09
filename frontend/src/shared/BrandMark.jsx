export default function BrandMark({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="33" r="3.4" fill="var(--signal)" />
      <rect x="22.7" y="20" width="2.6" height="14" rx="1.3" fill="var(--signal)" />
      <path d="M14.8 23.2a13 13 0 0 1 18.4 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M10.2 18.6a19.5 19.5 0 0 1 27.6 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" opacity="0.55" />
      <path d="M5.6 14a26 26 0 0 1 36.8 0" stroke="var(--signal)" strokeWidth="2.6" strokeLinecap="round" opacity="0.25" />
    </svg>
  )
}
