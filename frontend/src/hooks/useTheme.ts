import { useCallback, useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'

const current = (): Theme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light')

/** Light/dark theme, stored in localStorage and applied as a `dark` class on <html>. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(current)
  useEffect(() => {
    const sync = () => setTheme(current())
    window.addEventListener('mc:theme', sync)
    return () => window.removeEventListener('mc:theme', sync)
  }, [])
  const set = useCallback((t: Theme) => {
    document.documentElement.classList.toggle('dark', t === 'dark')
    try { localStorage.setItem('mc-theme', t) } catch { /* private mode */ }
    window.dispatchEvent(new Event('mc:theme'))
  }, [])
  return { theme, setTheme: set, toggle: () => set(theme === 'dark' ? 'light' : 'dark') }
}
