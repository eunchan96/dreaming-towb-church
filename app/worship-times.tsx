'use client';
import { Skel, SkelRegion } from "./skeleton";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { worshipTypes, additionalWorshipTimes, type WorshipType } from '@/lib/site-content';
import styles from './public-site.module.css';
import {useChurchContent} from './church-content';
import {formatWorshipTime} from '@/lib/church-page-settings';
export default function WorshipTimes({ weekly = false, additional = false }: { weekly?: boolean; additional?: boolean }) {
  const {settings,settingsStatus,retry:retrySettings}=useChurchContent();
  const [data, setData] = useState<{ serviceDate: string | null; readings: Partial<Record<WorshipType,string>> } | null>(null);
  const [failed, setFailed] = useState(false), [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!weekly) return;
    const controller = new AbortController(); let sequence = 0;
    async function load() { const current = ++sequence; try {
      const r = await fetch('/api/bulletin-sections?section=worship', { cache:'no-store', signal:controller.signal });
      if (!r.ok) throw new Error(); const result = await r.json();
      if (!controller.signal.aborted && current === sequence) { setData(result); setFailed(false); }
    } catch { if (!controller.signal.aborted && current === sequence) { setData(null); setFailed(true); } } }
    void load(); const timer = window.setInterval(load,15000); window.addEventListener('focus',load);
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener('focus',load); };
  }, [weekly,retry]);
  // 특별예배는 정해진 시간이 없어 시간 안내에서 뺀다.
  const regular = worshipTypes.filter(w => w.key !== 'special');
  const times = additional ? [...regular,...additionalWorshipTimes] : regular;
  if(settingsStatus!=='ready')return <section className={styles.worshipTimes} aria-labelledby="worship-times-title"><p className={styles.eyebrow}>GATHER IN WORSHIP</p><h2 id="worship-times-title">함께 예배하는 시간</h2>{settingsStatus==='loading'?<SkelRegion label="예배시간을 불러오는 중"><div className={styles.timeGrid}>{[0,1,2,3].map(i=><div key={i}><Skel w="50%" h={12} /><Skel w="70%" h={20} style={{marginTop:10}} /><Skel w="60%" h={14} style={{marginTop:10}} /></div>)}</div></SkelRegion>:<p role="status">예배시간을 불러오지 못했습니다.</p>}{settingsStatus==='error'?<button onClick={retrySettings}>예배시간 다시 불러오기</button>:null}</section>;
  return <section className={styles.worshipTimes} aria-labelledby="worship-times-title"><p className={styles.eyebrow}>GATHER IN WORSHIP</p><h2 id="worship-times-title">함께 예배하는 시간</h2><div className={styles.timeGrid}>{times.map(w => <div key={w.key}><span>{w.english}</span><h3>{w.name}</h3><p>{formatWorshipTime(settings.worship_times.find(row=>row.key===w.key)!)}</p>{weekly && data?.readings[w.key as WorshipType] ? <p className={styles.weeklyReading}><b>이번 주 말씀</b>{data.readings[w.key as WorshipType]}</p> : null}</div>)}</div>{weekly && failed ? <p role="status" className={styles.readingsNote}>이번 주 말씀을 불러오지 못했습니다. <button onClick={() => setRetry(x => x + 1)}>다시 불러오기</button></p> : weekly && data?.serviceDate && Object.keys(data.readings).length ? <p className={styles.readingsNote}>{data.serviceDate} 공개 주보 기준 · <Link href={`/bulletins/${data.serviceDate}`}>주보 보기</Link></p> : null}</section>;
}
