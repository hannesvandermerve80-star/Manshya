'use client'
import { useEffect, useLayoutEffect } from 'react'

const REDUCED = '(prefers-reduced-motion: reduce)'

/**
 * Scroll storytelling for the homepage (GSAP + ScrollTrigger, loaded on demand).
 * Everything is visible by default. Elements are only hidden while the `mx-motion` class is on <html>,
 * which is removed again if motion is unavailable, reduced, or GSAP fails to load.
 */
export function useHomeMotion(active: boolean) {
  useLayoutEffect(() => {
    if (!active || matchMedia(REDUCED).matches) return
    document.documentElement.classList.add('mx-motion')
    const failsafe = setTimeout(() => { if (!document.documentElement.classList.contains('mx-ready')) document.documentElement.classList.remove('mx-motion') }, 4000)
    return () => { clearTimeout(failsafe); document.documentElement.classList.remove('mx-motion') }
  }, [active])

  useEffect(() => {
    if (!active || matchMedia(REDUCED).matches) return
    let revert = () => {}, cancelled = false
    const tiltMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const el = (e.target as Element | null)?.closest?.('[data-tilt]') as HTMLElement | null; if (!el) return
      const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
      el.style.setProperty('--ry', `${(x - 0.5) * 10}deg`); el.style.setProperty('--rx', `${(0.5 - y) * 8}deg`); el.style.setProperty('--mx', `${x * 100}%`); el.style.setProperty('--my', `${y * 100}%`)
    }
    const tiltLeave = (e: Event) => { const el = e.target as HTMLElement; if (el?.matches?.('[data-tilt]')) { el.style.setProperty('--ry', '0deg'); el.style.setProperty('--rx', '0deg') } }
    document.addEventListener('pointermove', tiltMove, { passive: true }); document.addEventListener('pointerout', tiltLeave, { passive: true })
    ;(async () => {
      const [{ gsap }, { ScrollTrigger }] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger')])
      if (cancelled) return
      gsap.registerPlugin(ScrollTrigger)
      const mm = gsap.matchMedia()
      mm.add({ desktop: '(min-width: 1024px)', all: '(min-width: 0px)' }, ctx => {
        const desktop = !!ctx.conditions?.desktop
        const q = (s: string) => gsap.utils.toArray<HTMLElement>(s)
        // 1. Hero entrance: masked headline lines, then supporting text, CTAs and the 3D stage.
        const intro = gsap.timeline({ defaults: { ease: 'power4.out' } })
        intro.fromTo('.mx-line-in', { y: 0, yPercent: 115 }, { y: 0, yPercent: 0, duration: 1.1, stagger: 0.14 }, 0.1)
          .fromTo('[data-hero-text]', { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.9, stagger: 0.1 }, 0.35)
          .fromTo('[data-hero-stage]', { opacity: 0, scale: 0.9, y: 30 }, { opacity: 1, scale: 1, y: 0, duration: 1.4 }, 0.2)
        // Parallax layers.
        q('[data-parallax]').forEach(el => gsap.to(el, { y: Number(el.dataset.parallax) || -30, ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: 0.6 } }))
        gsap.to('[data-hero-copy]', { y: -50, opacity: 0.35, ease: 'none', scrollTrigger: { trigger: '[data-hero]', start: 'top top', end: 'bottom top', scrub: true } })
        gsap.to('[data-hero-stage]', { y: 70, scale: 0.94, ease: 'none', scrollTrigger: { trigger: '[data-hero]', start: 'top top', end: 'bottom top', scrub: true } })
        // 2. Staggered reveals (batched so a row enters together).
        ScrollTrigger.batch('[data-reveal]', { start: 'top 88%', once: true, onEnter: els => gsap.fromTo(els, { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: 0.9, ease: 'power3.out', stagger: 0.09, overwrite: true, clearProps: 'transform' }) })
        q('[data-inview]').forEach(el => ScrollTrigger.create({ trigger: el, start: 'top 85%', once: true, onEnter: () => el.classList.add('is-in') }))
        // 3. Security shield turns as the section scrolls past.
        q('[data-shield]').forEach(el => gsap.fromTo(el, { rotateY: -42, rotateX: 8 }, { rotateY: 42, rotateX: -6, ease: 'none', scrollTrigger: { trigger: '[data-sec-scene]', start: 'top bottom', end: 'bottom top', scrub: 0.8 } }))
        // 4. Dashboard showcase: desktop pins and scrubs a laptop-to-phone story. Smaller screens reveal normally.
        const dash = document.querySelector<HTMLElement>('[data-dash-section]')
        if (dash) {
          const laptop = dash.querySelector('[data-dash=laptop]'), phone = dash.querySelector('[data-dash=phone]'), ta = dash.querySelector('[data-dash=toast-a]'), tb = dash.querySelector('[data-dash=toast-b]'), caps = dash.querySelectorAll('[data-caption]')
          if (desktop && laptop && phone) {
            const tl = gsap.timeline({ defaults: { ease: 'power2.inOut' }, scrollTrigger: { trigger: dash, start: 'top top+=72', end: '+=1500', pin: true, scrub: 0.7, anticipatePin: 1 } })
            tl.fromTo(laptop, { transformPerspective: 1400, rotateY: -32, rotateX: 14, scale: 0.84, opacity: 0.5 }, { rotateY: -4, rotateX: 2, scale: 1, opacity: 1, duration: 1.2 }, 0)
              .fromTo(phone, { x: 180, rotateY: 38, opacity: 0, scale: 0.9 }, { x: 0, rotateY: -6, opacity: 1, scale: 1, duration: 1.2 }, 1.1)
              .fromTo(ta, { y: 40, opacity: 0, scale: 0.9 }, { y: 0, opacity: 1, scale: 1, duration: 0.6 }, 2.1)
              .fromTo(tb, { y: 40, opacity: 0, scale: 0.9 }, { y: 0, opacity: 1, scale: 1, duration: 0.6 }, 2.7)
              .to('[data-dash-stage]', { scale: 1.06, duration: 1 }, 2.4)
            caps.forEach((c, i) => { if (i === 0) tl.set(c, { opacity: 1, y: 0 }, 0); else tl.fromTo(c, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.5 }, i * 1.1); if (i < caps.length - 1) tl.to(c, { opacity: 0, y: -20, duration: 0.5 }, i * 1.1 + 0.95) })
          }
        }
        // 5. Footer: wordmark letters rise, glow line draws.
        q('[data-footer-word] span').length && gsap.fromTo('[data-footer-word] span', { yPercent: 110, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 1, ease: 'power4.out', stagger: 0.06, scrollTrigger: { trigger: '[data-footer-word]', start: 'top 95%', once: true } })
      })
      const refresh = () => ScrollTrigger.refresh(); addEventListener('load', refresh); const t = setTimeout(refresh, 1200)
      document.documentElement.classList.add('mx-ready')
      revert = () => { clearTimeout(t); removeEventListener('load', refresh); mm.revert(); ScrollTrigger.getAll().forEach(s => s.kill()); document.documentElement.classList.remove('mx-ready') }
    })().catch(() => document.documentElement.classList.remove('mx-motion'))
    return () => { cancelled = true; document.removeEventListener('pointermove', tiltMove); document.removeEventListener('pointerout', tiltLeave); revert() }
  }, [active])
}
