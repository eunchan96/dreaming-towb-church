import { publicClient } from "@/lib/server-access";
import { parseProgramContent, validProgramSlug } from "@/lib/special-programs";

const headers = { "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff" };

/** 공개된 특별 순서지 목록(최신순), ?slug=이면 한 건의 내용. 익명 읽기 권한(RLS)으로만 조회한다. */
export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("slug");
  if (slug !== null) {
    const missing = () => Response.json({ error: "순서지를 찾을 수 없습니다." }, { status: 404, headers });
    if (!validProgramSlug(slug)) return missing();
    try {
      const { data, error } = await publicClient().from("special_programs").select("slug,title,service_date,content,pdf_path").eq("slug", slug).maybeSingle();
      if (error) throw error;
      const content = data ? parseProgramContent(data.content) : null;
      if (!data || !content) return missing();
      return Response.json({ program: { slug: data.slug, title: data.title, service_date: data.service_date, content, hasPdf: !!data.pdf_path } }, { headers });
    } catch {
      return Response.json({ error: "순서지를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." }, { status: 503, headers });
    }
  }
  try {
    const { data, error } = await publicClient().from("special_programs").select("slug,title,service_date").order("service_date", { ascending: false }).limit(50);
    if (error) throw error;
    return Response.json({ programs: data }, { headers });
  } catch {
    return Response.json({ error: "특별 순서지 목록을 불러오지 못했습니다." }, { status: 503, headers });
  }
}
