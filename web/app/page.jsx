'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
export default function Home() {
  const r = useRouter();
  useEffect(() => { r.replace('/app/leagues/'); }, [r]);
  return <div className="boot"><div className="logo">CA</div></div>;
}
