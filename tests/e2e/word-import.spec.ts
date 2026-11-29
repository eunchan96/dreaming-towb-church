import { test, expect, type Page } from "@playwright/test";
import JSZip from "jszip";
import sharp from "sharp";
import { sample } from "../word-import-fixture.mjs";
import { acceptConfirm } from "./confirm";

async function docx(xml: string, media: Record<string, Buffer> = {}) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file("word/document.xml", xml);
  const entries = Object.entries(media);
  zip.file("word/_rels/document.xml.rels", `<Relationships>${entries.map(([name], i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`).join("")}</Relationships>`);
  for (const [name, data] of entries) zip.file(`word/media/${name}`, data);
  return Buffer.from(await zip.generateAsync({ type: "uint8array" }));
}

/** 잡음 사진(PNG). 압축이 잘 안 돼 파일 크기가 충분히 커서 "아이콘"으로 걸러지지 않는다. */
const noisePng = () => sharp(Buffer.from(Uint8Array.from({ length: 300 * 300 * 3 }, (_, i) => (i * 2654435761) >>> 24)), { raw: { width: 300, height: 300, channels: 3 } }).png().toBuffer();
const emu = (px: number) => px * 9525;
const picture = (rId: string, w: number, h: number) => `<w:p><w:r><w:drawing><wp:anchor><wp:extent cx="${emu(w)}" cy="${emu(h)}"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${rId}"/></pic:blipFill><pic:spPr><a:xfrm><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;

async function openNewBulletin(page: Page) {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto("/admin/bulletins");
  // 로컬 시드의 미리보기 편집자 계정(supabase/seed). 운영 계정은 쓰지 않는다.
  await page.getByLabel("이메일", { exact: true }).fill("preview-editor@example.test");
  await page.getByLabel("비밀번호", { exact: true }).fill("local-preview-pass-2611");
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await page.getByRole("button", { name: /새 주보 작성/ }).click();
  await expect(page.getByRole("button", { name: "Word에서 불러오기" })).toBeVisible();
}

test("Word 파일을 올리면 주보 칸이 채워지고, 읽을 수 없는 파일은 안내만 한다", async ({ page }) => {
  test.setTimeout(120000);
  await openNewBulletin(page);
  const input = page.locator('input[type="file"][accept*=".docx"]');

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

test("Word 속 사진은 후보로 보여 주고, 고른 것만 표지 이미지로 올린다", async ({ page }) => {
  test.setTimeout(120000);
  await openNewBulletin(page);
  const png = await noisePng();
  // 큰 사진 하나와 아이콘 하나(작아서 후보에서 빠진다)
  const small = await sharp({ create: { width: 16, height: 16, channels: 3, background: "#c33" } }).png().toBuffer();
  const body = sample.replace("</w:body>", `${picture("rId1", 300, 300)}${picture("rId2", 16, 16)}</w:body>`);
  const file = { name: "사진주보.docx", mimeType: "application/octet-stream", buffer: await docx(body, { "photo.png": png, "icon.png": small }) };
  const input = page.locator('input[type="file"][accept*=".docx"]');

  await acceptConfirm(page);
  await input.setInputFiles(file);
  const chooser = page.getByRole("dialog", { name: /Word 파일의 사진/ });
  await expect(chooser).toBeVisible();
  await expect(chooser.getByRole("heading", { name: "Word 파일의 사진 1장" })).toBeVisible();
  await expect(chooser.getByRole("checkbox")).toHaveCount(1);
  await expect(chooser.getByRole("button", { name: /표지에 추가/ })).toBeDisabled();
  await page.screenshot({ path: process.env.SHOT_OUT ? `${process.env.SHOT_OUT}/word-photos.png` : undefined });

  await chooser.getByRole("checkbox").check();
  await chooser.getByRole("button", { name: "표지에 추가 (1장)" }).click();
  await expect(chooser).toBeHidden();
  await expect(page.getByText(/사진 1장을 표지 이미지로 추가했습니다/)).toBeVisible();
  await expect(page.getByRole("listitem", { name: /표지 이미지 \d{6} 주보/ })).toBeVisible();

  // 건너뛰기: 아무것도 올리지 않고 창만 닫는다
  await acceptConfirm(page);
  await input.setInputFiles(file);
  await expect(chooser).toBeVisible();
  await chooser.getByRole("button", { name: "건너뛰기" }).click();
  await expect(chooser).toBeHidden();
  await expect(page.getByRole("listitem", { name: /표지 이미지 / })).toHaveCount(1);
});
