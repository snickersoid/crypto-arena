export const fmt = (n, d = 2) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const money = n => '$' + fmt(n, n >= 1000 ? 0 : 2);
export const hms = s => { s = Math.max(0, Math.floor(s)); return [Math.floor(s / 3600), Math.floor(s % 3600 / 60), s % 60].map(x => String(x).padStart(2, '0')).join(':'); };
export const COIN = { BTC: ['#f7931a', '₿', 'BITCOIN'], ETH: ['#627eea', 'Ξ', 'ETHEREUM'], SOL: ['#9945ff', '◎', 'SOLANA'] };
export const PAL = ['#2de6d0', '#8b5cff', '#b6ff3c', '#ff3d8b', '#ffb23d', '#4f9bff'];
export const dur = s => s >= 86400 ? s / 86400 + ' Day' : s >= 3600 ? s / 3600 + ' Hour' : s / 60 + ' Mins';
export const big = n => n >= 1e12 ? (n / 1e12).toFixed(2) + 'T' : n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n);
export const px = n => n >= 100 ? fmt(n, 2) : n >= 1 ? fmt(n, 3) : n >= 0.01 ? fmt(n, 4) : n.toFixed(7);
