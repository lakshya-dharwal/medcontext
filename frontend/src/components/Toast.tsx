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
          <div key={t.id} className="flex gap-3 rounded-xl px-4 py-3 shadow-pop bg-[#141417] text-[#E4E4E7] border border-white/[0.08] animate-fadeUp">
            <span className={cx('mt-1 w-2 h-2 rounded-full shrink-0', t.tone === 'ok' && 'bg-emerald-400', t.tone === 'warn' && 'bg-[#E5484D]', t.tone === 'error' && 'bg-[#E5484D]')} />
            <div className="min-w-0">
              <div className="font-medium text-[13px] text-white">{t.title}</div>
              {t.body && <div className="text-[12px] text-[#A1A1AA] mt-0.5">{t.body}</div>}
            </div>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}
