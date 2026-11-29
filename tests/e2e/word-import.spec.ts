import { test, expect } from "@playwright/test";
import JSZip from "jszip";
import { sample } from "../word-import-fixture.mjs";
import { acceptConfirm } from "./confirm";

async function docx(xml: string) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file("word/document.xml", xml);
  return Buffer.from(await zip.generateAsync({ type: "uint8array" }));
}

test("Word 파일을 올리면 주보 칸이 채워지고, 읽을 수 없는 파일은 안내만 한다", async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto("/admin/bulletins");
  // 로컬 시드의 미리보기 편집자 계정(supabase/seed). 운영 계정은 쓰지 않는다.
  await page.getByLabel("이메일", { exact: true }).fill("preview-editor@example.test");
  await page.getByLabel("비밀번호", { exact: true }).fill("local-preview-pass-2611");
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await page.getByRole("button", { name: /새 주보 작성/ }).click();

  const input = page.locator('input[type="file"][accept*=".docx"]');
  await expect(page.getByRole("button", { name: "Word에서 불러오기" })).toBeVisible();

  // 읽을 수 없는 파일
  await input.setInputFiles({ name: "빈문서.docx", mimeType: "application/octet-stream", buffer: await docx('<w:document><w:body><w:p><w:r><w:t>그냥 글</w:t></w:r></w:p></w:body></w:document>') });
  await expect(page.getByText("주보 항목을 찾지 못했습니다")).toBeVisible();

  // 정상 파일: 확인 창 → 채움
  await acceptConfirm(page);
  await input.setInputFiles({ name: "주보.docx", mimeType: "application/octet-stream", buffer: await docx(sample) });
  await expect(page.getByText(/Word에서 \d+개 항목을 채웠습니다/)).toBeVisible();
  await expect(page.getByText(/새로 추가: .*절기/)).toBeVisible();
  await expect(page.getByText(/확인이 필요한 칸: 다음 주 봉사위원/)).toBeVisible();
  await expect(page.locator("textarea").filter({ hasText: "오늘은 대림절 첫 주입니다." }).first()).toBeVisible();
  await page.screenshot({ path: process.env.SHOT_OUT ? `${process.env.SHOT_OUT}/word-import-edit.png` : undefined, fullPage: false });
});
