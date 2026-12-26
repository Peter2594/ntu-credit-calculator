import { useCallback, useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'

const KEY = 'ntu-credit-calculator/theme'

/** 沒有系統偏好可問時用深色 —— 這個介面是為深色設計的。 */
function systemTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

/** 使用者明確選過的主題；沒選過回 null，表示跟著系統走。 */
export function storedTheme(): Theme | null {
  try {
    const v = window.localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

export function resolveTheme(): Theme {
  return storedTheme() ?? systemTheme()
}

export function useTheme(): [Theme, (next: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(resolveTheme)
  // 不能用 storedTheme() 判斷「有沒有選過」—— 私密視窗寫不進去，
  // 選完再讀還是 null，系統主題一變就把使用者的選擇蓋掉
  const [chosen, setChosen] = useState(() => storedTheme() !== null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  // 沒有明確選過就跟著系統變；選過之後系統怎麼變都不動
  useEffect(() => {
    if (chosen) return
    let mq: MediaQueryList
    try {
      mq = window.matchMedia('(prefers-color-scheme: light)')
    } catch {
      return
    }
    const onChange = () => setTheme(systemTheme())
    // 很舊的 Safari 在 MediaQueryList 上沒有 addEventListener
    if (typeof mq.addEventListener !== 'function') return
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [chosen])

  const choose = useCallback((next: Theme) => {
    try {
      window.localStorage.setItem(KEY, next)
    } catch {
      // 私密視窗寫不進去也沒關係，這次工作階段仍然會切換
    }
    setChosen(true)
    setTheme(next)
  }, [])

  return [theme, choose]
}
