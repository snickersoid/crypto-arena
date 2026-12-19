'use client';
import { useState } from 'react';
import { getLeaderboard } from '@/lib/api';
import { Skin, Countdown, usePoll, Loading } from '@/components/ui';
import { Lvl, Num, XpI, Ic, Empty, ErrorState, img } from '@/components/fx';
import { useS } from '@/lib/store';
import { PAL, fmt } from '@/lib/util';

const flag = c => /^[A-Za-z]{2}$/.test(c || '') ? String.fromCodePoint(...[...c.toUpperCase()].map(x => 127397 + x.charCodeAt(0))) : '';
export default function Leaderboard() {
  const [scope, setScope] = useState('season'); const [board, setBoard] = useState('xp'); const [bump, setBump] = useState(0);
  const [d, err] = usePoll(() => getLeaderboard(scope, board), 10000, [scope, board, bump]); const me = useS(s => s.me);
  const handle = me?.handle || 'you'; const rows = d?.items; const mr = d?.me; const pr = board === 'predict';
  const ends = scope === 'weekly' ? (() => { const n = new Date(); const t = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + ((8 - n.getUTCDay()) % 7 || 7))); return t.getTime(); })() : d?.season?.endsAt ? new Date(d.season.endsAt).getTime() : null;
  const medal = i => <span className={'rb rb' + (i + 1)} style={{ width: 28, height: 30 }}>{i + 1}</span>;
  const own = mr && !(rows || []).some(r => r.userId === mr.userId);
  const seg = (arr, val, set) => <div className="nfn" role="tablist">{arr.map(([k, n]) => <button key={k} role="tab" aria-selected={val === k} className={val === k ? 'on' : ''} onClick={() => set(k)}>{n}</button>)}</div>;
  return (
    <Skin k="s-vio">
      <div className="row sp wrap"><div className="row"><img src={img('logo-ca')} alt="" width="34" height="34" style={{ borderRadius: 10 }} /><b style={{ fontSize: 19 }}>Crypto Arena</b></div>
        {seg([['season', 'Season'], ['weekly', 'Weekly'], ['alltime', 'All time']], scope, setScope)}{seg([['xp', 'XP'], ['predict', 'Predictions']], board, setBoard)}</div>
      <div className="lbh"><div className="row"><img src={img('b-season')} alt="" width="64" height="64" className="lbimg" /><div><h1>Leaderboard</h1><div className="mu" style={{ marginTop: 6 }}>{pr ? 'Top predictors by points' : 'Top players by XP earned'} · {d?.season?.name || ''}</div></div></div>
        <div className="st"><div><small>Username</small><b>{handle}</b></div><div><small>Your rank</small><b className="cy">{mr ? '#' + mr.rank : '—'}</b></div><div><small>{scope === 'alltime' ? 'Season ends' : 'Ends'}</small><b>{ends ? <Countdown ts={ends} fmt="dhm" /> : '—'}</b></div></div></div>
      <div className="panel"><div className="tw">{err && !rows ? <ErrorState msg={err} retry={() => setBump(b => b + 1)} /> : !rows ? <div style={{ padding: 16 }}><Loading rows={8} /></div> : !rows.length ? <Empty icon="leaderboard" title="No players yet" hint="Make predictions and complete quests to appear here." /> :
        <table className="tbl lbt"><thead><tr><th>Rank</th><th>Player</th><th className="num">{pr ? 'Points' : 'XP'}</th>{pr && <th className="num">XP</th>}<th>Level</th>{pr && <th className="num">Win rate</th>}<th>Country</th></tr></thead>
          <tbody>{rows.map((l, i) => <tr key={l.userId} className={(l.userId === me?.id ? 'sel ' : '') + (i < 3 ? 'top3' : '')}><td>{i < 3 ? medal(i) : l.rank}</td><td><div className="tok"><div className="av" style={{ width: 28, height: 28, fontSize: 11, background: PAL[i % 6] }}>{(l.handle || '?')[0].toUpperCase()}</div><b>{l.handle}</b>{l.userId === me?.id && <span className="tag l">you</span>}</div></td><td className="num cy"><b><Num v={l.score} /></b></td>{pr && <td className="num">{fmt(l.xp, 0)}</td>}<td><Lvl lv={l.level} s={24} /></td>{pr && <td className="num">{l.rounds ? Math.round(l.wins / l.rounds * 100) + '%' : '—'}</td>}<td className="mu">{flag(l.country)} {l.country || '—'}</td></tr>)}
            {own && <><tr className="gap"><td colSpan={pr ? 7 : 5}>· · ·</td></tr><tr className="sel"><td>{mr.rank}</td><td><div className="tok"><div className="av" style={{ width: 28, height: 28, fontSize: 11, background: '#2de6d0' }}>{handle[0].toUpperCase()}</div><b>{handle}</b><span className="tag l">you</span></div></td><td className="num cy"><b>{fmt(mr.score, 0)}</b></td>{pr && <td className="num">{fmt(mr.xp, 0)}</td>}<td><Lvl lv={mr.level} s={24} /></td>{pr && <td />}<td /></tr></>}</tbody></table>}</div></div>
    </Skin>
  );
}
