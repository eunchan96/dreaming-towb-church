import { connection } from 'next/server';
import { imageWriter, noStore, requireEditor } from '@/lib/server-access';
import { addSongFile, removeSongFile, SongConflict, SongsUnavailable, songUploadsEnabled } from '@/lib/notion-songs';
import { checkSongPpt, cleanPptName, isUploadPath, looksLikePpt, purgeStaleUploads, SONG_PPT_MAX_BYTES, SONG_UPLOAD_BUCKET } from '@/lib/song-ppt.mjs';

const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply = (error: string, status: number) => Response.json({ error }, { status, headers: noStore });
/** 노션 쪽 오류를 응답으로. 다른 관리자와 겹친 경우는 409와 함께 노션의 지금 PPT 목록을 돌려줘 화면이 맞추게 한다. */
const failed = (error: unknown, fallback: string) => error instanceof SongConflict ? Response.json({ error: error.message, files: error.files }, { status: 409, headers: noStore })
  : reply(error instanceof SongsUnavailable ? error.message : fallback, 503);

const isNames = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 50 && value.every(item => typeof item === 'string' && item.length <= 1000);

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
  const body = await request.json().catch(() => null) as { path?: unknown; name?: unknown; known?: unknown } | null;
  if (!body || typeof body.path !== 'string' || typeof body.name !== 'string' || !isUploadPath(body.path) || !isNames(body.known)) return reply('올려 둔 파일을 확인하지 못했습니다. 다시 선택해 주세요.', 400);
  const name = cleanPptName(body.name);
  const problem = checkSongPpt({ name, size: 1 });
  if (problem) return reply(problem, 400);

  const storage = imageWriter().storage.from(SONG_UPLOAD_BUCKET);
  await purgeStaleUploads(storage);
  try {
    const { data, error } = await storage.download(body.path);
    if (error || !data) return reply('올려 둔 파일을 찾지 못했습니다. 다시 시도해 주세요.', 404);
    if (data.size > SONG_PPT_MAX_BYTES) return reply('5MB 이하 PPT만 올릴 수 있습니다.', 413);
    const bytes = new Uint8Array(await data.arrayBuffer());
    if (!looksLikePpt(name, bytes)) return reply('PPT 파일이 아닌 것 같습니다. 파일을 확인해 주세요.', 400);
    return Response.json({ files: await addSongFile(id, name, bytes, body.known) }, { status: 201, headers: noStore });
  } catch (error) {
    return failed(error, 'PPT를 올리지 못했습니다. 다시 시도해 주세요.');
  } finally {
    await storage.remove([body.path]).catch(() => undefined);
  }
}

/** PPT 빼기(관리자 전용): `?index=0`처럼 몇 번째 파일인지 알려 준다. */
export async function DELETE(request: Request, { params }: RouteContext<'/api/songs/[id]/ppt'>) {
  await connection();
  const { id } = await params, query = new URL(request.url).searchParams, index = query.get('index'), name = query.get('name');
  const denied = await authorize(request, id);
  if (denied) return denied;
  if (index === null || name === null || !/^\d{1,2}$/.test(index)) return reply('지울 PPT를 확인해 주세요.', 400);
  try {
    const files = await removeSongFile(id, Number(index), name);
    return files ? Response.json({ files }, { headers: noStore }) : reply('PPT 파일을 찾을 수 없습니다.', 404);
  } catch (error) { return failed(error, 'PPT를 지우지 못했습니다. 다시 시도해 주세요.'); }
}
