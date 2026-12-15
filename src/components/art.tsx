/** Illustrations drawn in SVG (no images to load). Gradients and soft shadows give them a lit, 3D feel; motion is CSS and stops for reduced-motion users. */

/** A singer on stage holding a microphone: spotlight cone, sound rings, floating notes, equaliser bars. */
export function SingerArt({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 300" className={className} role="img" aria-label="A singer performing with a microphone">
      <defs>
        <linearGradient id="sg-beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <radialGradient id="sg-head" cx=".35" cy=".3" r=".9"><stop offset="0" stopColor="#ffe0c2" /><stop offset=".6" stopColor="#f4b183" /><stop offset="1" stopColor="#c97a4a" /></radialGradient>
        <linearGradient id="sg-body" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#a78bfa" /><stop offset=".55" stopColor="#7c3aed" /><stop offset="1" stopColor="#4c1d95" /></linearGradient>
        <linearGradient id="sg-arm" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#8b5cf6" /><stop offset="1" stopColor="#5b21b6" /></linearGradient>
        <radialGradient id="sg-mic" cx=".35" cy=".3" r=".85"><stop offset="0" stopColor="#f8fafc" /><stop offset=".45" stopColor="#94a3b8" /><stop offset="1" stopColor="#334155" /></radialGradient>
        <linearGradient id="sg-stick" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#1e293b" /><stop offset=".5" stopColor="#64748b" /><stop offset="1" stopColor="#0f172a" /></linearGradient>
        <radialGradient id="sg-floor" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#fda4af" stopOpacity=".7" /><stop offset="1" stopColor="#fda4af" stopOpacity="0" /></radialGradient>
        <filter id="sg-blur"><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      {/* spotlight and stage glow */}
      <path d="M150 0h60l70 262H80z" fill="url(#sg-beam)" className="art-beam" />
      <ellipse cx="180" cy="262" rx="130" ry="22" fill="url(#sg-floor)" />
      <ellipse cx="180" cy="262" rx="62" ry="9" fill="#000" opacity=".28" filter="url(#sg-blur)" />
      {/* sound rings from the microphone */}
      <g fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round">
        <circle cx="236" cy="96" r="16" className="art-ring" /><circle cx="236" cy="96" r="16" className="art-ring art-d1" /><circle cx="236" cy="96" r="16" className="art-ring art-d2" />
      </g>
      {/* body, 3D shading */}
      <path d="M118 262c-4-62 10-112 62-112s66 50 62 112z" fill="url(#sg-body)" />
      <path d="M180 150c34 6 52 50 48 112h14c4-62-10-112-62-112z" fill="#000" opacity=".16" />
      <path d="M142 168c8 14 30 14 38 0" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="3" strokeLinecap="round" />
      {/* resting arm */}
      <path d="M126 176c-16 24-20 48-8 66" fill="none" stroke="url(#sg-arm)" strokeWidth="17" strokeLinecap="round" />
      {/* raised arm to the mic */}
      <path d="M222 172c20-6 30-28 22-58" fill="none" stroke="url(#sg-arm)" strokeWidth="17" strokeLinecap="round" />
      <circle cx="243" cy="112" r="10" fill="url(#sg-head)" />
      {/* head */}
      <circle cx="176" cy="118" r="30" fill="url(#sg-head)" />
      <path d="M146 112c2-24 22-34 42-28 16 5 22 18 18 32-8-14-20-18-34-16-10 2-18 6-26 12z" fill="#2b1a3f" />
      <path d="M160 126c3 5 9 7 14 6" fill="none" stroke="#7c2d12" strokeOpacity=".6" strokeWidth="2.4" strokeLinecap="round" />
      <ellipse cx="168" cy="118" rx="2.4" ry="3" fill="#3b1d12" /><ellipse cx="186" cy="118" rx="2.4" ry="3" fill="#3b1d12" />
      <ellipse cx="176" cy="132" rx="6" ry="4" fill="#9f1239" opacity=".85" />
      {/* microphone */}
      <rect x="238" y="116" width="9" height="46" rx="4.5" fill="url(#sg-stick)" transform="rotate(14 242 116)" />
      <circle cx="233" cy="98" r="15" fill="url(#sg-mic)" />
      <path d="M221 94h24M222 101h22" stroke="#0f172a" strokeOpacity=".35" strokeWidth="1.6" />
      <circle cx="228" cy="92" r="4" fill="#fff" opacity=".7" />
      {/* floating notes */}
      <g fill="#fff" className="art-float"><path d="M290 70v38" stroke="#fff" strokeWidth="3" /><circle cx="283" cy="110" r="8" /><path d="M290 70c10 2 16 8 15 18" stroke="#fff" strokeWidth="3" fill="none" /></g>
      <g fill="#fde68a" className="art-float art-d1"><path d="M70 120v34" stroke="#fde68a" strokeWidth="3" /><circle cx="63" cy="156" r="7.5" /><path d="M70 120c9 2 14 7 13 16" stroke="#fde68a" strokeWidth="3" fill="none" /></g>
      <g fill="#a5f3fc" className="art-float art-d2"><circle cx="306" cy="160" r="6" /><path d="M312 160v-26l12 4" stroke="#a5f3fc" strokeWidth="3" fill="none" /></g>
      {/* equaliser */}
      <g fill="#fff" opacity=".9">{[0, 1, 2, 3, 4].map((i) => <rect key={i} x={30 + i * 11} y="240" width="7" height="22" rx="3.5" className={`art-eq art-e${i}`} />)}</g>
    </svg>
  )
}

/** People linked together: avatars on a living network, a chat bubble at the centre. */
export function ConnectArt({ className = '' }: { className?: string }) {
  const pts = [[60, 70, '#f472b6', '#be185d'], [300, 60, '#fbbf24', '#b45309'], [330, 190, '#a78bfa', '#5b21b6'], [180, 250, '#34d399', '#047857'], [40, 200, '#60a5fa', '#1d4ed8'], [180, 40, '#fb923c', '#c2410c']] as const
  return (
    <svg viewBox="0 0 370 290" className={className} role="img" aria-label="People connected together">
      <defs>
        <radialGradient id="cn-core" cx=".35" cy=".3" r=".9"><stop offset="0" stopColor="#ecfeff" /><stop offset=".5" stopColor="#22d3ee" /><stop offset="1" stopColor="#0e7490" /></radialGradient>
        {pts.map(([, , a, b], i) => <radialGradient key={i} id={`cn-p${i}`} cx=".35" cy=".3" r=".9"><stop offset="0" stopColor="#fff" /><stop offset=".35" stopColor={a} /><stop offset="1" stopColor={b} /></radialGradient>)}
      </defs>
      <g stroke="#fff" strokeOpacity=".55" strokeWidth="2" strokeDasharray="5 7" fill="none" className="art-flow">
        {pts.map(([x, y], i) => <line key={i} x1="185" y1="145" x2={x} y2={y} />)}
        <path d="M60 70 180 40 300 60 330 190 180 250 40 200Z" strokeOpacity=".22" />
      </g>
      <circle cx="185" cy="145" r="46" fill="#22d3ee" opacity=".25" className="art-pulse" />
      <circle cx="185" cy="145" r="34" fill="url(#cn-core)" />
      <path d="M168 134h34v22h-16l-8 8v-8h-10z" fill="#fff" />
      <circle cx="177" cy="145" r="2.4" fill="#0e7490" /><circle cx="185" cy="145" r="2.4" fill="#0e7490" /><circle cx="193" cy="145" r="2.4" fill="#0e7490" />
      {pts.map(([x, y], i) => (
        <g key={i} className={`art-bob art-d${i % 3}`}>
          <circle cx={x} cy={y + 3} r="25" fill="#000" opacity=".18" />
          <circle cx={x} cy={y} r="24" fill={`url(#cn-p${i})`} />
          <circle cx={x} cy={y - 5} r="7.5" fill="#fff" opacity=".95" />
          <path d={`M${x - 13} ${y + 15}c1-9 7-12 13-12s12 3 13 12`} fill="#fff" opacity=".95" />
        </g>
      ))}
    </svg>
  )
}

/** Notes, a stave and a score for the music pages. */
export function MusicArt({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 340 240" className={className} role="img" aria-label="Music notes on a stave">
      <defs>
        <linearGradient id="mu-n" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#e9d5ff" /></linearGradient>
        <radialGradient id="mu-disc" cx=".35" cy=".3" r=".9"><stop offset="0" stopColor="#ddd6fe" /><stop offset=".5" stopColor="#7c3aed" /><stop offset="1" stopColor="#2e1065" /></radialGradient>
      </defs>
      <g stroke="#fff" strokeOpacity=".4" strokeWidth="2">{[0, 1, 2, 3, 4].map((i) => <line key={i} x1="10" x2="330" y1={70 + i * 18} y2={70 + i * 18} />)}</g>
      <g className="art-bob"><circle cx="85" cy="150" r="13" fill="url(#mu-n)" /><path d="M97 150V66" stroke="url(#mu-n)" strokeWidth="4" strokeLinecap="round" /></g>
      <g className="art-bob art-d1"><circle cx="160" cy="124" r="13" fill="url(#mu-n)" /><path d="M172 124V50" stroke="url(#mu-n)" strokeWidth="4" strokeLinecap="round" /><path d="M172 50c14 4 22 14 20 30" stroke="url(#mu-n)" strokeWidth="4" fill="none" strokeLinecap="round" /></g>
      <g className="art-bob art-d2"><circle cx="240" cy="142" r="13" fill="url(#mu-n)" /><circle cx="285" cy="106" r="13" fill="url(#mu-n)" /><path d="M252 142V74l45-10v42" stroke="url(#mu-n)" strokeWidth="4" fill="none" strokeLinecap="round" /></g>
      <g className="art-spin" style={{ transformOrigin: '60px 38px' }}><circle cx="60" cy="38" r="28" fill="url(#mu-disc)" /><circle cx="60" cy="38" r="9" fill="#ede9fe" /><circle cx="60" cy="38" r="3" fill="#4c1d95" /><path d="M60 14a24 24 0 0 1 20 12" stroke="#fff" strokeOpacity=".5" strokeWidth="3" fill="none" strokeLinecap="round" /></g>
      <g fill="#fff" opacity=".9">{[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={200 + i * 11} y="196" width="7" height="26" rx="3.5" className={`art-eq art-e${i % 5}`} />)}</g>
    </svg>
  )
}

/** Welcome art for the home page: a rising sun-like orb over sound waves. */
export function WelcomeArt({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 220" className={className} role="img" aria-label="Sound waves rising over a glowing sphere">
      <defs>
        <radialGradient id="wl-orb" cx=".35" cy=".3" r=".9"><stop offset="0" stopColor="#fff7d6" /><stop offset=".45" stopColor="#f6c85f" /><stop offset="1" stopColor="#b7791f" /></radialGradient>
      </defs>
      <circle cx="160" cy="96" r="70" fill="#f6c85f" opacity=".18" className="art-pulse" />
      <circle cx="160" cy="96" r="46" fill="url(#wl-orb)" />
      <path d="M118 96a42 42 0 0 1 24-38" stroke="#fff" strokeOpacity=".7" strokeWidth="4" fill="none" strokeLinecap="round" />
      <g fill="none" stroke="#67e8f9" strokeWidth="3" strokeLinecap="round" opacity=".9">
        <path d="M10 170c20-24 40-24 60 0s40 24 60 0 40-24 60 0 40 24 60 0 40-24 60 0" className="art-flow" />
        <path d="M10 190c20-18 40-18 60 0s40 18 60 0 40-18 60 0 40 18 60 0 40-18 60 0" opacity=".5" className="art-flow" />
      </g>
    </svg>
  )
}
