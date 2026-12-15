export function Logo({ size = 22 }: { size?: number }) {
  return <svg className="logo" width={size} height={size} viewBox="0 0 22 22" aria-hidden="true"><rect width="22" height="22" rx="5" /><path d="M6 7l5 9 5-9" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
}
