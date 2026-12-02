'use client'
import { useEffect, useRef, useState } from 'react'

const btn = 'inline-flex min-h-12 items-center justify-center rounded-xl px-5 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60'

/** Takes a live photo with the device camera. A staff member compares it with the identity document before approving. */
export default function SelfieCapture({ count, onUpload, busy, note = 'We compare it with your identity document before approving your account.' }: { count: number; onUpload: (file: File) => Promise<void>; busy: boolean; note?: string }) {
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null)
  const [live, setLive] = useState(false), [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null), [error, setError] = useState('')
  const stop = () => { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; setLive(false) }
  useEffect(() => () => { stream.current?.getTracks().forEach(t => t.stop()) }, [])
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])
  async function start() {
    setError('')
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('camera unavailable')
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false })
      setLive(true)
      requestAnimationFrame(() => { if (video.current && stream.current) { video.current.srcObject = stream.current; void video.current.play() } })
    } catch { setError('We could not open your camera. Allow camera access in your browser, or use the “Take a photo” button below on your phone.') }
  }
  function capture() {
    const v = video.current; if (!v || !v.videoWidth) return
    const canvas = document.createElement('canvas'); canvas.width = v.videoWidth; canvas.height = v.videoHeight
    const ctx = canvas.getContext('2d'); if (!ctx) return
    ctx.translate(canvas.width, 0); ctx.scale(-1, 1); ctx.drawImage(v, 0, 0)
    canvas.toBlob(blob => { if (blob) { setShot({ blob, url: URL.createObjectURL(blob) }); stop() } }, 'image/jpeg', 0.9)
  }
  async function send() { if (!shot) return; setError(''); try { await onUpload(new File([shot.blob], 'selfie.jpg', { type: 'image/jpeg' })); setShot(null) } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed.') } }
  return <div className={`rounded-2xl border p-5 ${count ? 'border-[#58b395] bg-[var(--mint)]' : 'border-[var(--line)] bg-[var(--surface)]'}`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Selfie</h3>{count > 0 && <span className="rounded-full bg-[#14C38E] px-3 py-1 text-xs font-semibold text-[#0B1F3A]">Received</span>}</div>
    <p className="mt-1 text-sm leading-6 text-[var(--muted)]">Take a clear photo of your face in good light, without a hat or sunglasses. {note}</p>
    <div className="mt-4 space-y-3">
      {live && <div className="space-y-3"><video ref={video} playsInline muted aria-label="Camera preview" className="aspect-[4/3] w-full max-w-[420px] -scale-x-100 rounded-2xl bg-black object-cover" /><div className="flex gap-3"><button type="button" onClick={capture} className={`${btn} bg-[#14C38E] text-[#0B1F3A]`}>Take photo</button><button type="button" onClick={stop} className={`${btn} border border-[var(--line)] bg-[var(--surface)]`}>Cancel</button></div></div>}
      {shot && <div className="space-y-3"><img src={shot.url} alt="Your selfie preview" className="aspect-[4/3] w-full max-w-[420px] rounded-2xl object-cover" /><div className="flex flex-wrap gap-3"><button type="button" disabled={busy} onClick={send} className={`${btn} bg-[#14C38E] text-[#0B1F3A]`}>{busy ? 'Uploading…' : 'Use this photo'}</button><button type="button" disabled={busy} onClick={() => { setShot(null); void start() }} className={`${btn} border border-[var(--line)] bg-[var(--surface)]`}>Retake</button></div></div>}
      {!live && !shot && <div className="flex flex-wrap gap-3">
        <button type="button" onClick={start} disabled={busy} className={`${btn} bg-[#14C38E] text-[#0B1F3A]`}>{count ? 'Retake selfie' : 'Open camera'}</button>
        <label className={`${btn} cursor-pointer border border-[var(--line)] bg-[var(--surface)]`}>Take a photo<input type="file" accept="image/jpeg,image/png" capture="user" className="sr-only" onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { try { await onUpload(f) } catch (er) { setError(er instanceof Error ? er.message : 'Upload failed.') } } }} /></label></div>}
      {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
    </div>
  </div>
}
