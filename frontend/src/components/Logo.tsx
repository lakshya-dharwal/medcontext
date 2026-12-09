/** Mark: three linked nodes, one of them red. Works on light and dark. */
export function LogoMark({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={className}>
      <rect width="24" height="24" rx="7" fill="#E5484D" />
      <path d="M8 8.5 16.5 9.5M8 8.5l4 8M16.5 9.5 12 16.5" stroke="#fff" strokeOpacity=".75" strokeWidth="1.3" />
      <circle cx="8" cy="8.5" r="2.4" fill="#fff" /><circle cx="16.5" cy="9.5" r="1.8" fill="#fff" />
      <circle cx="12" cy="16.5" r="2.8" fill="#fff" />
    </svg>
  )
}

export function Wordmark({ dark, size = 24 }: { dark?: boolean; size?: number }) {
  return (
    <span className="flex items-center gap-2">
      <LogoMark size={size} />
      <span className={`font-display font-semibold text-[15px] tracking-[-0.01em] ${dark ? 'text-white' : 'text-ink'}`}>MedContext</span>
    </span>
  )
}
