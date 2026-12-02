'use client'
import { useEffect, useRef, useState } from 'react'
import visaArt from '../assets/hero-visa.png'
import mastercardArt from '../assets/hero-mastercard.png'
import { hasWebGL, isSmallScreen, prefersReducedMotion, useOnScreen } from './scene-utils'

/** Cinematic 3D card with reflections, depth lighting, particles and mouse response. Loads three.js on demand. */
export default function Hero3D({ onFail }: { onFail: () => void }) {
  const box = useRef<HTMLDivElement>(null), on = useOnScreen(box), onRef = useRef(false), [ready, setReady] = useState(false)
  useEffect(() => { onRef.current = on }, [on])
  useEffect(() => {
    const host = box.current; if (!host) return
    if (!hasWebGL()) { onFail(); return }
    let disposed = false, raf = 0, cleanup = () => {}
    ;(async () => {
      const THREE = await import('three')
      const load = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('card image')); im.src = src })
      const [visaImg, mcImg] = await Promise.all([load(visaArt.src), load(mastercardArt.src)])
      const { RoomEnvironment } = await import('three/examples/jsm/environments/RoomEnvironment.js')
      if (disposed) return
      const small = isSmallScreen(), still = prefersReducedMotion()
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
      renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2)); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05
      renderer.domElement.setAttribute('aria-hidden', 'true'); renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
      host.appendChild(renderer.domElement)
      const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50); camera.position.set(0, 0, 9)
      const pmrem = new THREE.PMREMGenerator(renderer); const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; scene.environment = env
      const aniso = renderer.capabilities.getMaxAnisotropy()
      const rim = new THREE.PointLight(0x14c38e, 14, 18); rim.position.set(-3.5, 2.5, 3); scene.add(rim)
      const key = new THREE.PointLight(0xffffff, 18, 20); key.position.set(3, 3, 5); scene.add(key)
      // The supplied card artwork, with transparent backgrounds, drawn on flat planes so nothing is cropped or recoloured.
      const tex = (img: HTMLImageElement) => { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; return t }
      const plane = (img: HTMLImageElement, width: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(width, width * img.naturalHeight / img.naturalWidth), new THREE.MeshBasicMaterial({ map: tex(img), transparent: true, toneMapped: false, depthWrite: false })); return m }
      const card = plane(visaImg, 4.2), card2 = plane(mcImg, 2.1)
      card.position.set(-0.4, 0.75, 0); card.renderOrder = 1
      card2.position.set(1.45, -0.95, 0.5); card2.rotation.set(0, -0.1, -0.04); card2.renderOrder = 2
      const group = new THREE.Group(); group.add(card); group.add(card2); scene.add(group)
      // soft contact shadow
      const sc = document.createElement('canvas'); sc.width = sc.height = 128; const sg = sc.getContext('2d')!; const rg = sg.createRadialGradient(64, 64, 4, 64, 64, 62); rg.addColorStop(0, 'rgba(11,31,58,.38)'); rg.addColorStop(1, 'rgba(11,31,58,0)'); sg.fillStyle = rg; sg.fillRect(0, 0, 128, 128)
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = -2.1; scene.add(shadow)
      // particles
      const n = small ? 70 : 180, pos = new Float32Array(n * 3), spd = new Float32Array(n)
      for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 11; pos[i * 3 + 1] = (Math.random() - 0.5) * 7; pos[i * 3 + 2] = (Math.random() - 0.5) * 6 - 1; spd[i] = 0.1 + Math.random() * 0.25 }
      const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      const dot = document.createElement('canvas'); dot.width = dot.height = 32; const dg = dot.getContext('2d')!; const dr = dg.createRadialGradient(16, 16, 0, 16, 16, 16); dr.addColorStop(0, 'rgba(255,255,255,1)'); dr.addColorStop(0.4, 'rgba(20,195,142,.7)'); dr.addColorStop(1, 'rgba(20,195,142,0)'); dg.fillStyle = dr; dg.fillRect(0, 0, 32, 32)
      const points = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.16, map: new THREE.CanvasTexture(dot), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true })); scene.add(points)

      const mouse = { x: 0, y: 0 }, cur = { x: 0, y: 0 }
      const move = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; const r = host.getBoundingClientRect(); mouse.x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2)); mouse.y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2)) }
      const leave = () => { mouse.x = 0; mouse.y = 0 }
      window.addEventListener('pointermove', move, { passive: true }); host.addEventListener('pointerleave', leave)
      const resize = () => { const w = host.clientWidth, h = host.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.position.z = w / h < 0.9 ? 11 : 9; camera.updateProjectionMatrix(); if (still) frame(0) }
      const ro = new ResizeObserver(resize); ro.observe(host)
      const clock = new THREE.Clock()
      function frame(dt: number) {
        const t = clock.elapsedTime
        cur.x += (mouse.x - cur.x) * 0.06; cur.y += (mouse.y - cur.y) * 0.06
        group.position.y = still ? 0 : Math.sin(t * 0.9) * 0.14
        group.rotation.y = (still ? -0.28 : Math.sin(t * 0.45) * 0.32 - 0.12) + cur.x * 0.5
        group.rotation.x = (still ? 0.08 : Math.cos(t * 0.6) * 0.06) + cur.y * 0.3
        group.rotation.z = still ? 0 : Math.sin(t * 0.5) * 0.025
        shadow.scale.setScalar(1 - Math.sin(t * 0.9) * 0.05); rim.position.x = -3.5 + cur.x * 2; key.position.y = 3 - cur.y * 2
        if (!still) { const a = pg.attributes.position as import('three').BufferAttribute; for (let i = 0; i < n; i++) { let y = a.getY(i) + spd[i] * dt; if (y > 3.6) y = -3.6; a.setY(i, y); a.setX(i, a.getX(i) + Math.sin(t * 0.4 + i) * 0.0015) } a.needsUpdate = true; points.rotation.y = t * 0.02 }
        renderer.render(scene, camera)
      }
      const loop = () => { raf = requestAnimationFrame(loop); if (!onRef.current) return; const dt = Math.min(clock.getDelta(), 0.05); frame(dt) }
      resize(); setReady(true)
      if (still) frame(0); else { clock.start(); loop() }
      cleanup = () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', leave); [card, card2].forEach(c => { const m = c.material as import('three').MeshBasicMaterial; c.geometry.dispose(); m.map?.dispose(); m.dispose() }); pg.dispose(); env.dispose(); pmrem.dispose(); renderer.dispose(); renderer.domElement.remove() }
    })().catch(() => { if (!disposed) onFail() })
    return () => { disposed = true; cleanup() }
  }, [onFail])
  return <div ref={box} data-3d-ready={ready ? 'true' : 'false'} className="absolute inset-0" />
}
