import { useCallback, useEffect, useState } from 'react'

/** Fetch on mount and whenever deps change; `reload()` refetches. Listens for global "mc:changed". */
export function useApi<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(() => {
    setLoading(true)
    return fn().then(d => { setData(d); setError(null) }).catch(setError).finally(() => setLoading(false))
  }, deps)
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const h = () => { load() }
    window.addEventListener('mc:changed', h)
    return () => window.removeEventListener('mc:changed', h)
  }, [load])
  return { data, error, loading, reload: load, setData }
}

export const notifyChanged = () => window.dispatchEvent(new Event('mc:changed'))
