"use client";
import { Skel } from "./skeleton";
import { longDate } from "@/lib/korean-date";
import { issueHref, mergeIssues } from "@/lib/public-issues";

import Link from "next/link";
import { useEffect, useState } from "react";
import styles from "./public-site.module.css";
import SiteIcon from './site-icon';

type Item = { id: string; title: string; body?: string; service_date?: string; starts_at?: string | null; ends_at?: string | null; href?: string; note?: string };
type Feed = "bulletins" | "notice" | "event";
const urls: Record<Feed, string> = { bulletins: "/api/bulletins", notice: "/api/community?kind=notice", event: "/api/community?kind=event" };
const eventDate = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit" });

const LOADING = "불러오고 있습니다…";
const skelSr: React.CSSProperties = { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" };
function FeedCard({ feed, title, href }: { feed: Feed; title: string; href: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [status, setStatus] = useState(LOADING);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let sequence = 0;
    async function refresh() {
      const current = ++sequence;
      try {
        const response = await fetch(urls[feed], { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("조회 실패");
        const data = await response.json();
        if (controller.signal.aborted || current !== sequence) return;
        let next: Item[];
        if (feed === "bulletins") {
          // 주일 주보와 특별 순서지 가운데 가장 최신 호. 순서지를 읽지 못하면 주보만으로 정한다.
          const programs = await fetch("/api/special-programs", { cache: "no-store", signal: controller.signal }).then(r => r.ok ? r.json() : null).catch(() => null);
          if (controller.signal.aborted || current !== sequence) return;
          next = mergeIssues(data.bulletins, programs?.programs ?? [], !!data.nextCursor).slice(0, 1).map(issue => ({ id: issue.key, service_date: issue.service_date, title: longDate(issue.service_date), href: issueHref(issue), note: issue.kind === "special" ? issue.title : issue.special_name ?? undefined }));
        } else {
          next = data.entries;
          if (feed === "event") next = next.filter(row => row.starts_at && Date.parse(row.ends_at ?? row.starts_at) >= Date.now());
        }
        setItems(next.slice(0, 3));
        setStatus(next.length ? "" : feed === "event" ? "다가오는 일정이 없습니다." : feed === "bulletins" ? "게시된 주보가 없습니다." : "현재 공개된 소식이 없습니다.");
        setFailed(false);
      } catch {
        if (controller.signal.aborted || current !== sequence) return;
        setItems([]); setStatus("소식을 불러오지 못했습니다."); setFailed(true);
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [feed, retry]);
  const first = items[0];
  const sub = !first ? null : feed === "bulletins" ? first.note ?? null : feed === "event" && first.starts_at ? eventDate.format(new Date(first.starts_at)) : items.length > 1 ? `외 ${items.length - 1}건의 소식` : null;
  const target = feed === "bulletins" && first?.href ? first.href : href;
  // Each feed is a tinted card: name on top, the latest item large, and the whole card as the link.
  const body = <><h3>{title}</h3><strong role={first ? undefined : "status"} data-empty={!first}>{first ? first.title : status === LOADING ? <><Skel w="70%" h={20} /><span style={skelSr}>불러오는 중</span></> : status}</strong><p aria-hidden={sub ? undefined : true}>{sub}</p></>;
  return <section aria-label={title}>
    {failed ? <div>{body}<button onClick={() => setRetry(value => value + 1)}>다시 불러오기</button></div> : <Link href={target}>{body}<SiteIcon /></Link>}
  </section>;
}

export default function HomeUpdates() {
  return <div className={styles.updates}><FeedCard feed="bulletins" title="이번 주 주보" href="/bulletins" /><FeedCard feed="notice" title="교회 소식" href="/notices" /><FeedCard feed="event" title="다가오는 일정" href="/events" /></div>;
}
