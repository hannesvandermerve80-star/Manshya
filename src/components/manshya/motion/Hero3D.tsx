'use client'
import { useEffect, useRef, useState } from 'react'
import logo from '../assets/manshya-logo.png'
import { hasWebGL, isSmallScreen, prefersReducedMotion, useOnScreen } from './scene-utils'

type Palette = { a: string; b: string; text: string; accent: string; label: string; number: string }
function cardTexture(THREE: typeof import('three'), p: Palette, maxAniso: number, logoImg: HTMLImageElement | null) {
  const W = 1024, H = 646, c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, W, H); grad.addColorStop(0, p.a); grad.addColorStop(1, p.b); g.fillStyle = grad; g.fillRect(0, 0, W, H)
  // soft flowing lines for depth
  for (let i = 0; i < 9; i++) { g.beginPath(); g.lineWidth = 2; g.strokeStyle = `rgba(255,255,255,${0.035 + i * 0.006})`; for (let x = 0; x <= W; x += 16) { const y = H * 0.45 + Math.sin(x / 150 + i * 0.7) * (40 + i * 8) + i * 22; x ? g.lineTo(x, y) : g.moveTo(x, y) } g.stroke() }
  const glow = g.createRadialGradient(W * 0.85, H * 0.1, 10, W * 0.85, H * 0.1, 460); glow.addColorStop(0, p.accent + '55'); glow.addColorStop(1, p.accent + '00'); g.fillStyle = glow; g.fillRect(0, 0, W, H)
  // the original Manshya logo on a white plate so it stays readable on the dark card
  if (logoImg) { g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(54, 62, 372, 112, 26); g.fill(); g.drawImage(logoImg, 76, 84, 328, 68) }
  else { g.fillStyle = p.text; g.font = '800 70px "Plus Jakarta Sans", Inter, system-ui, sans-serif'; g.fillText('MANSHYA', 70, 150) }
  // chip
  const chip = g.createLinearGradient(70, 230, 190, 320); chip.addColorStop(0, '#f1d9a0'); chip.addColorStop(1, '#b98d3c'); g.fillStyle = chip; g.beginPath(); g.roundRect(70, 230, 120, 90, 16); g.fill()
  g.strokeStyle = 'rgba(80,50,0,.45)'; g.lineWidth = 2; g.beginPath(); g.moveTo(70, 275); g.lineTo(190, 275); g.moveTo(130, 230); g.lineTo(130, 320); g.stroke()
  // contactless
  g.strokeStyle = p.text + 'cc'; g.lineWidth = 7; g.lineCap = 'round'
  for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(250, 275, 22 + i * 18, -0.9, 0.9); g.stroke() }
  g.fillStyle = p.text; g.font = '500 52px "Courier New", monospace'; g.fillText('••••  ••••  ••••  4829', 70, 440)
  g.fillStyle = p.label; g.font = '600 26px Inter, system-ui, sans-serif'; g.fillText('MANSHYA DEBIT', 70, 545)
  g.fillStyle = p.number; g.font = '500 26px Inter, system-ui, sans-serif'; g.fillText('Applications open · licence in progress', 70, 585)
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = maxAniso; return tex
}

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
      const logoImg = await new Promise<HTMLImageElement | null>(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = logo.src })
      const { RoundedBoxGeometry } = await import('three/examples/jsm/geometries/RoundedBoxGeometry.js')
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
      const edge = new THREE.MeshPhysicalMaterial({ color: 0x0b1f3a, metalness: 0.8, roughness: 0.3 })
      const mk = (p: Palette) => { const t = cardTexture(THREE, p, aniso, logoImg); return new THREE.MeshPhysicalMaterial({ map: t, metalness: 0.35, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.2 }) }
      const front = mk({ a: '#0b1f3a', b: '#0f5a55', text: '#ffffff', accent: '#14c38e', label: '#9fe8cd', number: '#c3d2de' })
      const back = mk({ a: '#e7f5ee', b: '#9be3c6', text: '#0b1f3a', accent: '#087453', label: '#0b5a43', number: '#27414a' })
      const geo = () => new RoundedBoxGeometry(3.4, 2.144, 0.07, 6, 0.16)
      const card = new THREE.Mesh(geo(), [edge, edge, edge, edge, front, edge]); const card2 = new THREE.Mesh(geo(), [edge, edge, edge, edge, back, edge])
      const group = new THREE.Group(); group.add(card); card2.position.set(1.15, -0.95, -1.5); card2.rotation.set(0.05, -0.35, -0.12); group.add(card2); scene.add(group)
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
      cleanup = () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', leave); [geo, ].forEach(() => {}); card.geometry.dispose(); card2.geometry.dispose(); [edge, front, back].forEach(m => { m.map?.dispose(); m.dispose() }); pg.dispose(); env.dispose(); pmrem.dispose(); renderer.dispose(); renderer.domElement.remove() }
    })().catch(() => { if (!disposed) onFail() })
    return () => { disposed = true; cleanup() }
  }, [onFail])
  return <div ref={box} data-3d-ready={ready ? 'true' : 'false'} className="absolute inset-0" />
}
