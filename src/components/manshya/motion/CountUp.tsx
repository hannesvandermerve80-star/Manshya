'use client'
import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from './scene-utils'

/** Smoothly animates between numbers. Shows the final value immediately without motion or before it scrolls into view. */
export default function CountUp({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null), [shown, setShown] = useState(value), from = useRef(value), seen = useRef(false), raf = useRef(0)
  useEffect(() => {
    const el = ref.current; if (!el) return
    const run = (start: number) => {
      cancelAnimationFrame(raf.current)
      if (prefersReducedMotion()) { setShown(value); from.current = value; return }
      const t0 = performance.now(), dur = 1300
      const step = (now: number) => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 4); const v = start + (value - start) * e; setShown(v); from.current = v; if (p < 1) raf.current = requestAnimationFrame(step) }
      raf.current = requestAnimationFrame(step)
    }
    if (seen.current) { run(from.current); return () => cancelAnimationFrame(raf.current) }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.current = true; io.disconnect(); setShown(0); from.current = 0; run(0) } }, { threshold: 0.4 })
    io.observe(el); return () => { io.disconnect(); cancelAnimationFrame(raf.current) }
  }, [value])
  return <span ref={ref} className={className}>{format(shown)}</span>
}
