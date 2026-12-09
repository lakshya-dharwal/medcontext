import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { cx } from './ui'

type Toast = { id: number; title: string; body?: string; tone: 'ok' | 'warn' | 'error' }
const Ctx = createContext<(t: Omit<Toast, 'id'>) => void>(() => {})
export const useToast = () => useContext(Ctx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random()
    setItems(x => [...x, { ...t, id }])
    setTimeout(() => setItems(x => x.filter(i => i.id !== id)), 5200)
  }, [])
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[360px] max-w-[calc(100vw-32px)]">
        {items.map(t => (
          <div key={t.id} className={cx('rounded-md px-4 py-3 shadow-pop text-white animate-fadeUp',
            t.tone === 'ok' && 'bg-emerald-700', t.tone === 'warn' && 'bg-amber-600', t.tone === 'error' && 'bg-brand-600')}>
            <div className="font-semibold text-[13px]">{t.title}</div>
            {t.body && <div className="text-[12px] opacity-90 mt-0.5">{t.body}</div>}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}
