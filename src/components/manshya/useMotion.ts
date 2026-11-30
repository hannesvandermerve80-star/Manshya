import { useEffect } from 'react';

/** Progressive enhancement: content is always visible without motion support. */
export function useMotion(page: string) {
  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    if (preference.matches || page === 'Home') return; // the homepage has its own GSAP storytelling (motion/useHomeMotion)
    const animations = new Set<Animation>();
    const animate = (el: Element, frames: Keyframe[], options: KeyframeAnimationOptions) => {
      const animation = el.animate(frames, options);
      animations.add(animation);
      animation.finished.then(() => animations.delete(animation)).catch(() => {});
    };
    document.querySelectorAll('main > section:first-child h1, main > section:first-child h1 ~ p, main > section:first-child h1 ~ div').forEach((el, i) => {
      animate(el, [{ opacity: 0, transform: 'translateY(22px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 750, delay: i * 100, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
    });
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        observer.unobserve(el);
        // Do not move content already in the initial viewport.
        if (el.getBoundingClientRect().top < 100) return;
        animate(el, [{ opacity: .3, transform: 'translateY(24px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 650, easing: 'cubic-bezier(.16,1,.3,1)' });
      });
    }, { threshold: .08, rootMargin: '0px 0px -24px 0px' });
    document.querySelectorAll('main > section:not(:first-child) > div, main .grid > .rounded-2xl, main .grid > button.group').forEach(el => observer.observe(el));
    const stop = () => { if (preference.matches) animations.forEach(a => a.cancel()); };
    preference.addEventListener('change', stop);
    return () => { observer.disconnect(); animations.forEach(a => a.cancel()); preference.removeEventListener('change', stop); };
  }, [page]);
}
