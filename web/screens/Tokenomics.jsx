'use client';
import { Skin } from '@/components/ui';
export default function Tokenomics() {
  return (
    <Skin k="s-black" style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,.07) 1px,transparent 1px)', backgroundSize: '14px 14px' }}>
      <h1 style={{ fontSize: 24, marginBottom: 4 }}>Tokenomics</h1><div className="sub">How platform rewards flow from vesting to traders</div>
      <svg viewBox="0 0 1068 800" width="100%" style={{ maxWidth: 900, display: 'block', margin: '0 auto' }} id="tkS">
        <defs><marker id="ar" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10Z" fill="#7d8299" /></marker></defs>
        <g fill="none" stroke="#7d8299" strokeWidth="2.5"><path d="M332 162 H735" markerEnd="url(#ar)" /><path d="M858 240 V248 Q858 258 845 258 H550 Q535 258 535 273 V370" markerEnd="url(#ar)" /><path d="M315 420 H225 Q211 420 211 434 V600" markerEnd="url(#ar)" /><path d="M535 465 V600" markerEnd="url(#ar)" /><path d="M757 420 H842 Q857 420 857 434 V600" markerEnd="url(#ar)" /></g>
        <g fontFamily="Inter,system-ui,sans-serif" fontWeight="600">
          <rect x="92" y="88" width="238" height="150" rx="8" fill="#353749" /><text x="211" y="152" textAnchor="middle">Vesting</text><text x="211" y="194" textAnchor="middle">Contract</text>
          <rect x="738" y="88" width="238" height="150" rx="8" fill="#353749" /><text x="857" y="152" textAnchor="middle">Rewards</text><text x="857" y="194" textAnchor="middle">Treasury <tspan>(T)</tspan></text>
          <rect x="455" y="138" width="160" height="48" rx="5" fill="#1e2030" /><text x="535" y="170" textAnchor="middle" className="sm" fontWeight="500">Fixed Emission</text>
          <rect x="414" y="282" width="242" height="48" rx="5" fill="#1e2030" /><text x="535" y="314" textAnchor="middle" className="sm" fontWeight="500">Rewards Distributed <tspan>(A)</tspan></text>
          <rect x="315" y="376" width="440" height="88" rx="44" fill="#6666ff" /><text x="535" y="430" textAnchor="middle">Total Rewards Distributed</text>
          <g><rect x="102" y="508" width="217" height="52" rx="5" fill="#1e2030" /><text className="sm" x="211" y="541" textAnchor="middle">Proportional to Score</text><rect x="426" y="508" width="217" height="52" rx="5" fill="#1e2030" /><text className="sm" x="535" y="541" textAnchor="middle">Proportional to Score</text><rect x="748" y="508" width="217" height="52" rx="5" fill="#1e2030" /><text className="sm" x="857" y="541" textAnchor="middle">Proportional to Score</text></g>
          <g fill="#eab11a"><polygon points="90,666 211,602 332,666 211,730" /><polygon points="412,666 535,602 658,666 535,730" /><polygon points="735,666 857,602 980,666 857,730" /></g>
          <g className="trd"><text x="211" y="676">Trader I</text><text x="535" y="676">Trader II</text><text x="857" y="676">Trader III</text></g>
        </g></svg>
      <div className="grid g3" style={{ marginTop: 14 }}>
        <div className="card"><b className="cy">Fixed emission</b><p className="mu" style={{ marginTop: 6, fontSize: 12.5 }}>Vesting contract releases a fixed amount per period into the Rewards Treasury.</p></div>
        <div className="card"><b className="li">Score-based</b><p className="mu" style={{ marginTop: 6, fontSize: 12.5 }}>Each epoch the pool is shared proportionally to trader score (volume, PnL, activity).</p></div>
        <div className="card"><b style={{ color: 'var(--ye)' }}>Transparent</b><p className="mu" style={{ marginTop: 6, fontSize: 12.5 }}>Every distribution is verifiable and shown in Rewards.</p></div>
      </div>
    </Skin>
  );
}
