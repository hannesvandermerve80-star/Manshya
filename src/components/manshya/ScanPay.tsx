'use client'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/** What a Manshya pay QR code contains. Only the account number: no balances, names or secrets. */
export const payPayload = (accountNumber: string) => `manshya:pay:${accountNumber}`
export const parsePayPayload = (text: string): string | null => {
  const m = /^manshya:pay:(\d{12})$/.exec(text.trim()) ?? /^(\d{12})$/.exec(text.trim())
  return m ? m[1] : null
}

/** QR code that lets another Manshya customer scan to pay this account. */
export function PayQr({ accountNumber }: { accountNumber: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let live = true
    void import('qrcode').then(q => q.toDataURL(payPayload(accountNumber), { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#0b1f3a', light: '#ffffff' } })).then(u => { if (live) setSrc(u) }).catch(() => setSrc(''))
    return () => { live = false }
  }, [accountNumber])
  if (!src) return null
  // eslint-disable-next-line @next/next/no-img-element
  return <figure className="pay-qr"><img src={src} alt={`QR code for account ${accountNumber}`} width={180} height={180} /><figcaption>Scan to pay this account</figcaption></figure>
}

/** Camera scanner. Reads a QR code and hands back whatever `parse` accepts: a pay code gives an account number, an ATM code gives the login code. */
export const parseAtmPayload = (text: string): string | null => { const m = /^manshya:atm:([a-f0-9]{32})$/.exec(text.trim()); return m ? m[1] : null }

export function QrScanner({ onResult, onClose, parse = parsePayPayload, hint = 'Point the camera at a Manshya payment QR code.' }: { onResult: (value: string) => void; onClose: () => void; parse?: (text: string) => string | null; hint?: string }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let stream: MediaStream | null = null, raf = 0, stopped = false
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) { setError('This browser cannot use the camera. Type the account number instead.'); return }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (stopped) { stream.getTracks().forEach(t => t.stop()); return }
        const v = video.current; if (!v) return
        v.srcObject = stream; await v.play()
        const { default: jsQR } = await import('jsqr')
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })
        const tick = () => {
          if (stopped || !ctx) return
          if (v.readyState >= 2 && v.videoWidth) {
            const scale = Math.min(1, 640 / v.videoWidth); canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale)
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
            const hit = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
            const acc = hit ? parse(hit.data) : null
            if (acc) { stopped = true; stream?.getTracks().forEach(t => t.stop()); onResult(acc); return }
          }
          raf = requestAnimationFrame(tick)
        }
        tick()
      } catch { setError('We could not open the camera. Allow camera access for this site, or type the account number instead.') }
    }
    void start()
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()) }
  }, [onResult, parse])
  if (typeof document === 'undefined') return null
  return createPortal(<div className="qr-scanner" role="dialog" aria-modal="true" aria-label="Scan a payment QR code">
    <div className="qr-view"><video ref={video} muted playsInline aria-hidden="true" /><div className="qr-frame" aria-hidden="true" /></div>
    <p>{error || hint}</p>
    <button type="button" className="app-button secondary" onClick={onClose}>Close</button>
  </div>, document.body)
}
