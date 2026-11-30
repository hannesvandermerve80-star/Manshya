'use client'
import { useEffect, useState, type RefObject } from 'react'

export const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
export function hasWebGL() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')) } catch { return false }
}
/** True while the element is on screen and the tab is visible. Render loops pause otherwise. */
export function useOnScreen(ref: RefObject<Element | null>, margin = '120px') {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const el = ref.current; if (!el) return
    let inView = false, tabVisible = !document.hidden
    const sync = () => setOn(inView && tabVisible)
    const io = new IntersectionObserver(([e]) => { inView = e.isIntersecting; sync() }, { rootMargin: margin })
    const vis = () => { tabVisible = !document.hidden; sync() }
    io.observe(el); document.addEventListener('visibilitychange', vis)
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', vis) }
  }, [ref, margin])
  return on
}
export const isSmallScreen = () => typeof matchMedia === 'function' && matchMedia('(max-width: 767px)').matches
