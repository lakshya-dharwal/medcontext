export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="7" fill="#D63A47" />
      <path d="M11 11L21 12M11 11l5 10.5M21 12l-5 9.5" stroke="#fff" strokeWidth="1.6" />
      <circle cx="11" cy="11" r="3.2" fill="#fff" /><circle cx="21" cy="12" r="2.4" fill="#fff" /><circle cx="16" cy="21.5" r="3.6" fill="#fff" />
    </svg>
  )
}
export function Wordmark({ dark }: { dark?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <LogoMark />
      <span className={`font-serif text-[22px] leading-none tracking-tight ${dark ? 'text-white' : 'text-ink'}`}>MedContext</span>
    </span>
  )
}
