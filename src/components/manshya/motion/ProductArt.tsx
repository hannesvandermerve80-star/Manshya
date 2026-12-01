import logo from '../assets/manshya-logo.png'
import type { ReactNode } from 'react'

const defs = (id: string) => <defs>
  <linearGradient id={`${id}-m`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#35d6a2" /><stop offset="1" stopColor="#079c70" /></linearGradient>
  <linearGradient id={`${id}-n`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#17406a" /><stop offset="1" stopColor="#0B1F3A" /></linearGradient>
  <linearGradient id={`${id}-s`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#14C38E" stopOpacity=".35" /><stop offset="1" stopColor="#14C38E" stopOpacity="0" /></linearGradient>
</defs>
const Wrap = ({ id, children }: { id: string; children: ReactNode }) => <svg viewBox="0 0 200 120" className="mx-art h-full w-full" aria-hidden="true" focusable="false">{defs(id)}{children}</svg>

function Everyday() { return <Wrap id="ev">
  <ellipse cx="100" cy="106" rx="62" ry="7" fill="#0B1F3A" opacity=".1" />
  <g className="mx-float" style={{ animationDelay: '.5s' }}><rect x="40" y="62" width="120" height="30" rx="9" fill="url(#ev-n)" /><rect x="50" y="74" width="40" height="5" rx="2.5" fill="#35d6a2" opacity=".8" /></g>
  <g className="mx-float" style={{ animationDelay: '.25s' }}><rect x="48" y="42" width="120" height="30" rx="9" fill="#e7f5ee" stroke="#9be3c6" /><rect x="58" y="54" width="52" height="5" rx="2.5" fill="#079c70" opacity=".7" /></g>
  <g className="mx-float"><rect x="34" y="22" width="120" height="30" rx="9" fill="url(#ev-m)" /><rect x="44" y="34" width="30" height="5" rx="2.5" fill="#fff" opacity=".9" /><circle cx="136" cy="37" r="9" fill="#fff" opacity=".9" /><text x="136" y="41" fontSize="11" fontWeight="700" textAnchor="middle" fill="#079c70">K</text></g>
</Wrap> }
function CardsArt() { return <Wrap id="cd">
  <ellipse cx="100" cy="106" rx="56" ry="6" fill="#0B1F3A" opacity=".1" />
  <g className="mx-card-spin" style={{ transformOrigin: '100px 60px' }}>
    <rect x="44" y="26" width="112" height="70" rx="10" fill="url(#cd-n)" /><rect x="44" y="26" width="112" height="70" rx="10" fill="url(#cd-s)" opacity=".6" />
    <rect x="56" y="44" width="22" height="16" rx="3" fill="#e9cf8f" /><rect x="54" y="22" width="56" height="18" rx="4" fill="#fff" /><image href={logo.src} x="58" y="25" width="48" height="11" />
    <text x="56" y="82" fontSize="7" fill="#c3d2de" letterSpacing="1.4">••••  ••••  ••••  4829</text><circle cx="140" cy="38" r="5" fill="#35d6a2" /><path className="mx-sheen" d="M44 70 156 40V26H44Z" fill="#fff" opacity=".12" />
  </g>
</Wrap> }
function BorrowArt() { return <Wrap id="bw">
  <rect x="30" y="86" width="140" height="6" rx="3" fill="#e1e6e5" /><rect x="30" y="86" width="84" height="6" rx="3" fill="url(#bw-m)" />
  <g className="mx-slide"><circle cx="114" cy="89" r="10" fill="#fff" stroke="#079c70" strokeWidth="3" /></g>
  {[0, 1, 2, 3, 4, 5].map(i => <rect key={i} className="mx-bar" style={{ animationDelay: `${i * .12}s` }} x={36 + i * 22} y={70 - (6 - i) * 7} width="14" height={(6 - i) * 7} rx="4" fill={i < 3 ? 'url(#bw-m)' : '#9be3c6'} />)}
</Wrap> }
function InvestArt() { return <Wrap id="iv">
  {[0, 1, 2, 3, 4, 5, 6].map(i => <rect key={i} className="mx-bar" style={{ animationDelay: `${i * .1}s` }} x={28 + i * 21} y={92 - (14 + i * 9)} width="13" height={14 + i * 9} rx="4" fill={i > 4 ? 'url(#iv-m)' : '#cfeee0'} />)}
  <path d="M30 80 62 68 92 72 124 46 154 38 176 22" fill="none" stroke="#0B1F3A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="mx-draw" />
  <circle className="mx-pulse" cx="176" cy="22" r="6" fill="#14C38E" />
</Wrap> }
function InsureArt() { return <Wrap id="in">
  <ellipse cx="100" cy="106" rx="42" ry="6" fill="#0B1F3A" opacity=".1" />
  <circle className="mx-ring" cx="100" cy="58" r="44" fill="none" stroke="#14C38E" strokeWidth="2" /><circle className="mx-ring" style={{ animationDelay: '1.2s' }} cx="100" cy="58" r="44" fill="none" stroke="#14C38E" strokeWidth="2" />
  <g className="mx-float"><path d="M100 20 142 34V62C142 84 122 98 100 106 78 98 58 84 58 62V34Z" fill="url(#in-m)" /><path d="M100 20 142 34V62C142 84 122 98 100 106Z" fill="#0B1F3A" opacity=".12" /><path d="m82 62 13 13 25-27" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" /></g>
</Wrap> }
function BusinessArt() { return <Wrap id="bz">
  <ellipse cx="100" cy="106" rx="64" ry="6" fill="#0B1F3A" opacity=".1" />
  <rect x="34" y="52" width="40" height="52" rx="4" fill="#e7f5ee" stroke="#9be3c6" /><rect x="80" y="26" width="46" height="78" rx="4" fill="url(#bz-n)" /><rect x="132" y="42" width="36" height="62" rx="4" fill="url(#bz-m)" />
  {[0, 1, 2, 3, 4].map(r => [0, 1, 2].map(c => <rect key={`${r}${c}`} className="mx-win" style={{ animationDelay: `${(r * 3 + c) * .23}s` }} x={86 + c * 13} y={34 + r * 14} width="8" height="8" rx="1.5" fill="#35d6a2" />))}
  {[0, 1, 2].map(r => <rect key={r} x={40} y={60 + r * 14} width="10" height="8" rx="1.5" fill="#079c70" opacity=".5" />)}
  <rect x="140" y="52" width="20" height="4" rx="2" fill="#fff" opacity=".8" /><rect x="140" y="62" width="14" height="4" rx="2" fill="#fff" opacity=".6" />
</Wrap> }
export const productArt: Record<string, () => ReactNode> = { 'Everyday banking': Everyday, Cards: CardsArt, Borrow: BorrowArt, Invest: InvestArt, Insure: InsureArt, Business: BusinessArt }
