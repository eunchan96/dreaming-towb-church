import { connection } from 'next/server';
import { imageWriter, noStore, requireEditor } from '@/lib/server-access';
import { addSongFile, removeSongFile, SongsUnavailable, songUploadsEnabled } from '@/lib/notion-songs';
import { checkSongPpt, cleanPptName, isUploadPath, looksLikePpt, SONG_PPT_MAX_BYTES, SONG_UPLOAD_BUCKET } from '@/lib/song-ppt.mjs';

const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply = (error: string, status: number) => Response.json({ error }, { status, headers: noStore });

async function authorize(request: Request, id: string) {
  if (!uuid.test(id)) return reply('올바른 곡이 아닙니다.', 400);
  try { if (!await requireEditor(request)) return reply('관리자 로그인이 필요합니다.', 401); }
  catch { return reply('관리자 확인을 하지 못했습니다.', 503); }
  if (!songUploadsEnabled()) return reply('PPT 올리기가 아직 설정되지 않았습니다. 관리자에게 문의해 주세요.', 503);
  return null;
}

/**
 * PPT 올리기(관리자 전용). 브라우저가 임시 보관소(song-uploads)에 올려 둔 파일을 { path, name }으로 알려 주면,
 * 서버가 그 파일을 노션에 올려 곡의 PPT 속성에 붙이고, 임시 파일은 결과와 상관없이 지운다.
 * 파일 자체는 이 요청에 싣지 않는다(서버리스 요청 크기 제한을 피하려고).
 */
export async function POST(request: Request, { params }: RouteContext<'/api/songs/[id]/ppt'>) {
  await connection();
  const { id } = await params;
  const denied = await authorize(request, id);
  if (denied) return denied;
  const body = await request.json().catch(() => null) as { path?: unknown; name?: unknown } | null;
  if (!body || typeof body.path !== 'string' || typeof body.name !== 'string' || !isUploadPath(body.path)) return reply('올려 둔 파일을 확인하지 못했습니다. 다시 선택해 주세요.', 400);
  const name = cleanPptName(body.name);
  const problem = checkSongPpt({ name, size: 1 });
  if (problem) return reply(problem, 400);

  const storage = imageWriter().storage.from(SONG_UPLOAD_BUCKET);
  try {
    const { data, error } = await storage.download(body.path);
    if (error || !data) return reply('올려 둔 파일을 찾지 못했습니다. 다시 시도해 주세요.', 404);
    if (data.size > SONG_PPT_MAX_BYTES) return reply('PPT가 5MB를 넘어 노션에 올릴 수 없습니다. 파일을 줄여서 다시 올려 주세요.', 413);
    const bytes = new Uint8Array(await data.arrayBuffer());
    if (!looksLikePpt(name, bytes)) return reply('PPT 파일이 아닌 것 같습니다. 파일을 확인해 주세요.', 400);
    return Response.json({ files: await addSongFile(id, name, bytes) }, { status: 201, headers: noStore });
  } catch (error) {
    return reply(error instanceof SongsUnavailable ? error.message : 'PPT를 올리지 못했습니다. 다시 시도해 주세요.', 503);
  } finally {
    await storage.remove([body.path]).catch(() => undefined);
  }
}

/** PPT 빼기(관리자 전용): `?index=0`처럼 몇 번째 파일인지 알려 준다. */
export async function DELETE(request: Request, { params }: RouteContext<'/api/songs/[id]/ppt'>) {
  await connection();
  const { id } = await params, index = new URL(request.url).searchParams.get('index');
  const denied = await authorize(request, id);
  if (denied) return denied;
  if (index === null || !/^\d{1,2}$/.test(index)) return reply('지울 PPT를 확인해 주세요.', 400);
  try {
    const files = await removeSongFile(id, Number(index));
    return files ? Response.json({ files }, { headers: noStore }) : reply('PPT 파일을 찾을 수 없습니다.', 404);
  } catch (error) { return reply(error instanceof SongsUnavailable ? error.message : 'PPT를 지우지 못했습니다. 다시 시도해 주세요.', 503); }
}
