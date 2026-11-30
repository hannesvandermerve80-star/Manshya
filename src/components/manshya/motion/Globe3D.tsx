'use client'
import { useEffect, useRef } from 'react'
import { landCells } from './land-mask'
import { hasWebGL, isSmallScreen, prefersReducedMotion, useOnScreen } from './scene-utils'

const HOME = { name: 'Shiwa Ng’andu', lat: -11.2, lon: 31.8 }
/** Illustrative corridors only. International transfers are not available until our licence is granted. */
const ROUTES = [['Johannesburg', -26.2, 28.0], ['Nairobi', -1.3, 36.8], ['Lagos', 6.5, 3.4], ['Dubai', 25.2, 55.3], ['London', 51.5, -0.1], ['Mumbai', 19.1, 72.9], ['Shanghai', 31.2, 121.5], ['New York', 40.7, -74.0]] as const

/** Dotted 3D globe with glowing animated payment routes. Rotates with scroll and the pointer. */
export default function Globe3D({ onFail }: { onFail: () => void }) {
  const box = useRef<HTMLDivElement>(null), on = useOnScreen(box), onRef = useRef(false)
  useEffect(() => { onRef.current = on }, [on])
  useEffect(() => {
    const host = box.current; if (!host) return
    if (!hasWebGL()) { onFail(); return }
    let disposed = false, raf = 0, cleanup = () => {}
    ;(async () => {
      const THREE = await import('three'); if (disposed) return
      const small = isSmallScreen(), still = prefersReducedMotion()
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2))
      renderer.domElement.setAttribute('aria-hidden', 'true'); renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'; host.appendChild(renderer.domElement)
      const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50); camera.position.set(0, 0.3, 11); camera.lookAt(0, 0, 0)
      const R = 2, globe = new THREE.Group(); scene.add(globe)
      const ll = (lat: number, lon: number, r = R) => { const phi = (90 - lat) * Math.PI / 180, th = (lon + 180) * Math.PI / 180; return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th)) }
      // ocean sphere + atmosphere
      globe.add(new THREE.Mesh(new THREE.SphereGeometry(R * 0.995, 64, 64), new THREE.MeshBasicMaterial({ color: 0x0b1f3a })))
      const atmo = new THREE.Mesh(new THREE.SphereGeometry(R * 1.12, 64, 64), new THREE.ShaderMaterial({ transparent: true, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false, vertexShader: 'varying vec3 n;void main(){n=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 n;void main(){float i=pow(.72-dot(n,vec3(0.,0.,1.)),3.);gl_FragColor=vec4(.08,.76,.56,1.)*i*.55;}' })); scene.add(atmo)
      // land dots
      const cells = landCells(), dotPos = new Float32Array(cells.length * 3)
      cells.forEach(([lat, lon], i) => { const v = ll(lat, lon, R * 1.002); dotPos.set([v.x, v.y, v.z], i * 3) })
      const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dotPos, 3))
      const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.beginPath(); g.arc(16, 16, 12, 0, 7); g.fill()
      const dots = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0x5fe0b6, size: small ? 0.085 : 0.075, map: new THREE.CanvasTexture(c), transparent: true, alphaTest: 0.2, depthWrite: false })); globe.add(dots)
      // home marker + pulse
      const home = ll(HOME.lat, HOME.lon, R * 1.01), mk = (col: number, s: number) => { const m = new THREE.Mesh(new THREE.SphereGeometry(s, 16, 16), new THREE.MeshBasicMaterial({ color: col })); return m }
      const hm = mk(0xffffff, 0.055); hm.position.copy(home); globe.add(hm)
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.075, 40), new THREE.MeshBasicMaterial({ color: 0x14c38e, transparent: true, side: THREE.DoubleSide, depthWrite: false })); ring.position.copy(home); ring.lookAt(home.clone().multiplyScalar(2)); globe.add(ring)
      // routes: arcs with travelling pulses
      type Route = { curve: import('three').QuadraticBezierCurve3 | import('three').CubicBezierCurve3; pulse: import('three').Mesh; end: import('three').Mesh; speed: number; off: number }
      const routes: Route[] = ROUTES.map(([, lat, lon], i) => {
        const a = home.clone(), b = ll(lat, lon, R * 1.01), mid = a.clone().add(b).multiplyScalar(0.5); const lift = 1 + a.distanceTo(b) * 0.28; mid.setLength(R * lift)
        const curve = new THREE.QuadraticBezierCurve3(a, mid, b)
        globe.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(64)), new THREE.LineBasicMaterial({ color: 0x14c38e, transparent: true, opacity: 0.7 })))
        const pulse = mk(0xdffcf0, 0.026); globe.add(pulse); const end = mk(0x14c38e, 0.038); end.position.copy(b); globe.add(end)
        return { curve, pulse, end, speed: 0.16 + (i % 4) * 0.03, off: i / ROUTES.length }
      })
      globe.rotation.x = 0.28
      const baseLon = -(HOME.lon + 180) * Math.PI / 180 + Math.PI / 2 // face Zambia toward the camera
      const mouse = { x: 0, y: 0 }, cur = { x: 0, y: 0 }
      const move = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; const r = host.getBoundingClientRect(); mouse.x = ((e.clientX - r.left) / r.width - 0.5) * 2; mouse.y = ((e.clientY - r.top) / r.height - 0.5) * 2 }
      window.addEventListener('pointermove', move, { passive: true })
      const resize = () => { const w = host.clientWidth, h = host.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.position.z = w / h < 0.9 ? 14 : 11; camera.updateProjectionMatrix(); if (still) draw(0) }
      const ro = new ResizeObserver(resize); ro.observe(host)
      let t0 = performance.now()
      function draw(t: number) {
        const r = host!.getBoundingClientRect(), vh = innerHeight, prog = Math.max(0, Math.min(1, (vh - r.top) / (vh + r.height))) // 0..1 as it crosses the screen
        cur.x += (mouse.x - cur.x) * 0.05; cur.y += (mouse.y - cur.y) * 0.05
        globe.rotation.y = baseLon + (still ? 0 : (prog - 0.5) * 1.6 + t * 0.04) + cur.x * 0.25
        globe.rotation.x = 0.28 + cur.y * 0.12
        ring.scale.setScalar(1 + ((t * 0.9) % 1) * 3.2); (ring.material as import('three').MeshBasicMaterial).opacity = 1 - ((t * 0.9) % 1)
        routes.forEach(rt => { const u = still ? 0.5 : (t * rt.speed + rt.off) % 1; rt.pulse.position.copy(rt.curve.getPoint(u)); rt.pulse.scale.setScalar(0.8 + Math.sin(u * Math.PI) * 0.8); rt.end.scale.setScalar(1 + (u > 0.9 ? (u - 0.9) * 12 : 0)) })
        renderer.render(scene, camera)
      }
      const loop = () => { raf = requestAnimationFrame(loop); if (onRef.current) draw((performance.now() - t0) / 1000) }
      resize(); if (still) draw(0); else loop()
      cleanup = () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener('pointermove', move); scene.traverse(o => { const m = o as import('three').Mesh; m.geometry?.dispose?.(); const mat = m.material as import('three').Material | undefined; mat?.dispose?.() }); renderer.dispose(); renderer.domElement.remove() }
    })().catch(() => { if (!disposed) onFail() })
    return () => { disposed = true; cleanup() }
  }, [onFail])
  return <div ref={box} className="absolute inset-0" />
}
