/** Security illustration. Only features that exist in the application portal are named; the visual itself is an illustration. */
const nodes = [
  { x: 60, y: 70, label: 'Email code' }, { x: 340, y: 70, label: 'Phone code' },
  { x: 34, y: 150, label: 'Password check' }, { x: 366, y: 150, label: 'Session control' },
]
export default function SecurityVisual() {
  return <div className="relative overflow-hidden rounded-3xl bg-[#0B1F3A] p-6 text-white md:p-8" data-sec-scene>
    <div className="mx-grid-bg pointer-events-none absolute inset-0 opacity-50" />
    <div className="relative mx-auto h-[330px] w-full max-w-[420px]" role="img" aria-label="Illustration of a shield protecting an account, connected to email and phone codes, a password check, a selfie check and session control.">
      <svg viewBox="0 0 400 330" className="absolute inset-0 h-full w-full" aria-hidden="true" focusable="false">
        {nodes.map((n, i) => <g key={n.label}><line x1={n.x} y1={n.y} x2="200" y2="150" stroke="#35d6a2" strokeOpacity=".35" strokeWidth="1.5" strokeDasharray="4 6" className="mx-dash" style={{ animationDelay: `${i * .4}s` }} />
          <circle cx={n.x} cy={n.y} r="6" fill="#35d6a2" className="mx-pulse" style={{ animationDelay: `${i * .5}s` }} /><text x={n.x} y={n.y - 14} textAnchor="middle" fontSize="11" fill="#c3d2de">{n.label}</text></g>)}
        <circle cx="200" cy="150" r="96" fill="none" stroke="#35d6a2" strokeOpacity=".25" className="mx-orbit" strokeDasharray="2 10" strokeWidth="2" />
        <circle cx="200" cy="150" r="124" fill="none" stroke="#35d6a2" strokeOpacity=".15" className="mx-orbit-rev" strokeDasharray="1 14" strokeWidth="2" />
      </svg>
      <div className="absolute left-1/2 top-[18px] h-[210px] w-[170px] -translate-x-1/2" style={{ perspective: 800 }}>
        <div data-shield className="mx-shield relative h-full w-full" style={{ transformStyle: 'preserve-3d' }}>
          {[-24, -12, 0, 12, 24].map((z, i) => <svg key={z} viewBox="0 0 120 148" className="absolute inset-0 h-full w-full" style={{ transform: `translateZ(${z}px)`, opacity: i === 4 ? 1 : 0.35 + i * 0.1 }} aria-hidden="true" focusable="false">
            <defs><linearGradient id={`sh${i}`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#5fe9bd" /><stop offset="1" stopColor="#0a8d68" /></linearGradient></defs>
            <path d="M60 4 112 22V74C112 108 90 130 60 144 30 130 8 108 8 74V22Z" fill={i === 4 ? 'url(#sh4)' : 'none'} stroke="#5fe9bd" strokeWidth={i === 4 ? 0 : 2} />
            {i === 4 && <><path d="M60 4 112 22V74C112 108 90 130 60 144Z" fill="#0B1F3A" opacity=".16" /><path d="m38 72 16 16 30-34" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" /></>}</svg>)}
        </div>
      </div>
      <div className="absolute bottom-0 left-0 w-[46%] rounded-2xl border border-[#2e4258] bg-[#12294a]/90 p-3 backdrop-blur"><div className="relative mx-auto h-[74px] w-[62px] overflow-hidden rounded-lg border border-[#35d6a2]/60"><svg viewBox="0 0 62 74" className="h-full w-full" aria-hidden="true" focusable="false"><circle cx="31" cy="30" r="14" fill="none" stroke="#c3d2de" strokeWidth="2" /><path d="M8 72c2-18 13-24 23-24s21 6 23 24" fill="none" stroke="#c3d2de" strokeWidth="2" /></svg><span className="mx-scan absolute inset-x-0 h-[3px] bg-[#35d6a2] shadow-[0_0_12px_#35d6a2]" /></div><p className="mt-2 text-center text-[11px] leading-4 text-[#c3d2de]">Selfie check<br /><span className="text-[#6ce0b9]">reviewed by our staff</span></p></div>
      <div className="absolute bottom-0 right-0 w-[46%] rounded-2xl border border-[#2e4258] bg-[#12294a]/90 p-3 backdrop-blur"><div className="mx-auto flex h-[74px] w-[42px] items-center justify-center rounded-xl border-2 border-[#c3d2de]/70"><span className="mx-pulse h-4 w-4 rounded-full bg-[#35d6a2]" /></div><p className="mt-2 text-center text-[11px] leading-4 text-[#c3d2de]">Your devices<br /><span className="text-[#6ce0b9]">see and end sessions</span></p></div>
    </div>
  </div>
}
