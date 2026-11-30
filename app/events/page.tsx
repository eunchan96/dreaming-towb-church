import Link from "next/link";
import PublicShell from "../public-shell";
import CommunityReader from "../community-reader";
import styles from "../public-content.module.css";
import { pageMeta } from '@/lib/site';
export const metadata = pageMeta('교회 일정', '꿈꾸는좋은교회의 다가오는 행사와 교회 일정을 달력으로 확인하세요.', '/events');

/** 일정은 브라우저에서 불러오므로, 일정이 없을 때도 서버가 보내는 첫 화면에 이 안내가 들어 있도록 고정 문구를 둔다(검색 엔진이 빈 페이지로 보지 않게). 예배 시간 같은 값은 바뀔 수 있어 적지 않고 해당 페이지로 안내한다. */
const guide = [
  { href: "/church/worship-times", name: "예배시간 안내", text: "주일예배와 정기 예배 시간" },
  { href: "/bulletins", name: "주보", text: "이번 주 예배 순서와 소식" },
  { href: "/notices", name: "교회 소식", text: "일정 밖의 알림과 공지" },
  { href: "/church/directions", name: "오시는 길", text: "교회 위치와 찾아오는 방법" },
];
export default function Page(){
  return <PublicShell><CommunityReader kind="event">
    <section className={styles.eventGuide} aria-labelledby="event-guide-title">
      <h2 id="event-guide-title">일정을 볼 때 함께 확인해 주세요</h2>
      <p>달력에서 날짜를 누르면 그날의 행사와 모임이 나옵니다. 새 일정은 정해지는 대로 올라옵니다.</p>
      <ul>{guide.map(item => <li key={item.href}><Link href={item.href}>{item.name}</Link>{item.text}</li>)}</ul>
    </section>
  </CommunityReader></PublicShell>;
}
