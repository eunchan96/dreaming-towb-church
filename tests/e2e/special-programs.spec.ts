import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument } from "pdf-lib";
import { randomUUID } from "node:crypto";

// 특별 순서지: 공개 화면에서는 다른 주보와 이어 보고(← →, 홈), 초안은 어디서도 보이지 않는다. (시험용 가짜 내용만 쓴다)
test("공개된 특별 순서지는 다른 주보처럼 이어 보이고, 초안은 보이지 않는다", async ({ page, request }) => {
  const admin = createClient("http://127.0.0.1:54321", process.env.LOCAL_SUPABASE_SERVICE_KEY!, { auth: { persistSession: false } });
  const stamp = randomUUID().slice(0, 8), open = `e2e-open-${stamp}`, hidden = `e2e-hidden-${stamp}`;
  const content = {
    cover: { kicker: "시험 교회 10주년", title: "시험 감사예배", date: "2099. 1. 3(주일)", time: "오후 1:00" },
    blocks: [
      { type: "title", text: "시험 감사 예배" },
      { type: "table", title: "대상", tone: "green", rows: [["추대", "가나다, 라마바"]] },
      { type: "band", title: "1부 예배", tone: "olive", lead: "시험 목사" },
      { type: "rows", rows: [{ name: "찬송", what: "595장", who: "다같이" }, { name: "설교", who: "시험 목사", org: "시험교회" }] },
      { type: "band", title: "2부 서약", tone: "gold" },
      { type: "note", parts: [{ heading: "서약자에게", list: ["첫째 서약입니까?", "둘째 서약입니까?"] }, { heading: "교우들에게", text: "**가나다** 씨를 받습니까?" }] },
      { type: "schedule", title: "시험예배 안내", tone: "olive", columns: [[["주일", "오전 10:45"]], [["금요", "저녁 8:45"]]] },
      { type: "boxes", boxes: [{ title: "1층 안내위원", tone: "green", text: "홍길동 집사" }, { title: "5층 안내위원", tone: "green", text: "김철수 집사" }] },
    ],
    notice: { title: "광고", tone: "orange", body: "감사합니다." },
  };
  const email = `${randomUUID()}@example.test`, password = randomUUID();
  const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (user.error) throw user.error;
  const pdf = await PDFDocument.create(); pdf.addPage([595, 842]);
  const bytes = await pdf.save();
  const bulletinIds: string[] = [];
  try {
    const member = await admin.from("church_editors").insert({ user_id: user.data.user.id });
    if (member.error) throw member.error;
    const inserted = await admin.from("special_programs").insert([
      { slug: open, title: "시험 감사예배", service_date: "2099-01-03", status: "published", content, pdf_path: `${open}.pdf` },
      { slug: hidden, title: "비공개 시험", service_date: "2099-01-10", status: "draft", content, pdf_path: `${hidden}.pdf` },
    ]);
    if (inserted.error) throw inserted.error;
    for (const name of [open, hidden]) {
      const uploaded = await admin.storage.from("special-programs").upload(`${name}.pdf`, bytes, { contentType: "application/pdf" });
      if (uploaded.error) throw uploaded.error;
    }

    // 공개 주보 화면: 특별 순서지는 따로 빼지 않고 다른 주보와 이어 본다. 같은 날이면 주일 주보가 먼저.
    const sunday = randomUUID(), before = randomUUID();
    bulletinIds.push(sunday, before);
    for (const [id, date, issue] of [[sunday, "2099-01-03", 902], [before, "2098-12-27", 901]] as const) {
      const created = await admin.from("bulletins").insert({ id, service_date: date, issue_number: issue });
      if (created.error) throw created.error;
      const item = await admin.from("bulletin_items").insert({ id: randomUUID(), bulletin_id: id, position: 0, title: "좋은 소식 · 광고", body: `${issue}호 소식입니다.`, kind: "text", content: {} });
      if (item.error) throw item.error;
      const published = await admin.from("bulletins").update({ status: "published" }).eq("id", id);
      if (published.error) throw published.error;
    }
    await page.goto("/bulletins");
    await expect(page.getByRole("navigation", { name: "특별 순서지" })).toHaveCount(0);
    await expect(page.getByText("902호 소식입니다.")).toBeVisible();
    await page.getByRole("button", { name: "이전 주보" }).click();
    const sheet = page.getByRole("article", { name: "시험 감사예배" });
    await expect(sheet.getByText("1부 예배")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/bulletins/special/${open}$`));
    await page.getByRole("button", { name: "이전 주보" }).click();
    await expect(page.getByText("901호 소식입니다.")).toBeVisible();
    await page.getByRole("button", { name: "다음 주보" }).click();
    await expect(sheet.getByText("1부 예배")).toBeVisible();
    await page.getByRole("button", { name: "다음 주보" }).click();
    await expect(page.getByText("902호 소식입니다.")).toBeVisible();

    // 순서지 주소로 바로 들어와도 다른 주보와 같은 화면: 웹·인쇄 전환 단추는 없고 PDF 내려받기만 있다.
    await page.goto(`/bulletins/special/${open}`);
    await expect(page.getByRole("heading", { level: 1, name: "주일 주보" })).toBeVisible();
    await expect(sheet.getByText("595장")).toBeVisible();
    await expect(sheet.getByText("시험교회")).toBeVisible();
    await expect(sheet.getByText("가나다", { exact: true })).toBeVisible();
    await expect(sheet.getByText("1층 안내위원")).toBeVisible();
    await expect(sheet.getByText("5층 안내위원")).toBeVisible();
    await expect(sheet.getByText("시험예배 안내")).toBeVisible();
    await expect(page.getByRole("button", { name: "인쇄 미리보기" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "웹 미리보기" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "PDF로 내려받기" })).toHaveAttribute("href", `/api/special-programs/pdf?slug=${open}&download=1`);
    expect(await page.locator("meta[name=robots]").getAttribute("content")).toContain("noindex");
    const shown = await request.get(`/api/special-programs/pdf?slug=${open}`);
    expect(shown.status()).toBe(200);
    expect(shown.headers()["content-type"]).toContain("application/pdf");
    expect(shown.headers()["content-disposition"]).toContain("inline");
    expect((await request.get(`/api/special-programs/pdf?slug=${open}&download=1`)).headers()["content-disposition"]).toContain("attachment");
    expect((await request.get(`/api/special-programs?slug=${hidden}`)).status()).toBe(404);

    // 홈의 '이번 주 주보'도 최신 호: 그날 주일 주보가 없으면 특별 순서지를 가리킨다.
    const card = page.getByRole("region", { name: "이번 주 주보" }).getByRole("link");
    await page.goto("/");
    await expect(card).toHaveAttribute("href", "/bulletins/2099-01-03");
    expect((await admin.from("bulletins").delete().eq("id", sunday)).error).toBeNull();
    await page.goto("/");
    await expect(card).toHaveAttribute("href", `/bulletins/special/${open}`);
    await expect(card).toContainText("시험 감사예배");
    await page.goto("/bulletins");
    await expect(sheet.getByText("1부 예배")).toBeVisible();

    // 초안은 페이지·PDF·목록 어디에도 없다.
    await page.goto(`/bulletins/special/${hidden}`);
    await expect(page.getByText("순서지를 찾을 수 없습니다")).toBeVisible();
    await expect(page.getByText("1부 예배")).toHaveCount(0);
    expect((await request.get(`/api/special-programs/pdf?slug=${hidden}`)).status()).toBe(404);
    const list = await (await request.get("/api/special-programs")).json();
    expect(list.programs.map((program: { slug: string }) => program.slug)).toContain(open);
    expect(list.programs.map((program: { slug: string }) => program.slug)).not.toContain(hidden);
    expect((await request.get("/bulletins/special/Not_A_Slug")).status()).toBe(404);

    // 편집자는 로그인한 상태에서 공개 전 순서지를 웹·인쇄로 미리 볼 수 있다.
    await page.goto("/admin/bulletins");
    await page.getByLabel("이메일", { exact: true }).fill(email);
    await page.getByLabel("비밀번호", { exact: true }).fill(password);
    await page.getByRole("button", { name: "로그인", exact: true }).click();
    await page.getByRole("button", { name: /새 주보 작성/ }).waitFor();
    await page.goto(`/bulletins/special/${hidden}`);
    await expect(page.getByText("공개 전 미리보기입니다")).toBeVisible();
    await expect(page.getByRole("article", { name: "비공개 시험" }).getByText("1부 예배")).toBeVisible();
    await page.getByRole("button", { name: "인쇄 미리보기" }).click();
    await expect(page.locator("iframe[title$='인쇄용 PDF']")).toHaveAttribute("src", /^blob:/);
  } finally {
    if (bulletinIds.length) await admin.from("bulletins").delete().in("id", bulletinIds);
    await admin.storage.from("special-programs").remove([`${open}.pdf`, `${hidden}.pdf`]);
    await admin.from("special_programs").delete().in("slug", [open, hidden]);
    await admin.auth.admin.deleteUser(user.data.user.id);
  }
});
