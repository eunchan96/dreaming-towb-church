/** 곡 PPT 올리기 규칙. 브라우저와 서버가 같은 기준을 쓴다. */
/** 노션 무료 워크스페이스는 파일 하나에 5MiB까지만 받는다. */
export const SONG_PPT_MAX_BYTES = 5 * 1024 * 1024;
/** 브라우저가 먼저 올려 두는 임시 보관소. 노션에 넘긴 뒤 바로 지운다. */
export const SONG_UPLOAD_BUCKET = 'song-uploads';
export const SONG_PPT_NAME_MAX = 100;

const CONTENT_TYPES = {
  ppt: 'application/vnd.ms-powerpoint',
  pps: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppsx: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
};

/** 소문자 확장자(ppt·pptx·pps·ppsx). 아니면 빈 문자열. */
export const pptExtension = name => String(name).toLowerCase().match(/\.(pptx?|ppsx?)$/)?.[1] ?? '';
export const pptContentType = name => CONTENT_TYPES[pptExtension(name)] ?? '';

/** 올리기 전에 사용자에게 보여 줄 문제. 괜찮으면 null. */
export function checkSongPpt(file) {
  if (!pptExtension(file.name)) return 'PPT 파일을 선택해 주세요.';
  if (!file.size) return '빈 파일입니다.';
  if (file.size > SONG_PPT_MAX_BYTES) return '5MB 이하 PPT만 올릴 수 있습니다.';
  return null;
}

/** 이름에서 경로·제어 문자를 걷어내고 길이를 맞춘다(확장자는 유지). */
export function cleanPptName(name) {
  const base = String(name).replace(/[\\/\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  const dot = base.lastIndexOf('.');
  if (base.length <= SONG_PPT_NAME_MAX || dot < 1) return base.slice(0, SONG_PPT_NAME_MAX);
  const extension = base.slice(dot);
  return base.slice(0, Math.max(1, SONG_PPT_NAME_MAX - extension.length)).trim() + extension;
}

/** 확장자와 파일 앞부분이 맞는지: pptx·ppsx는 zip(PK), ppt·pps는 옛 Office(D0 CF). */
export function looksLikePpt(name, bytes) {
  const extension = pptExtension(name);
  if (!extension || bytes.length < 4) return false;
  return extension.length === 4
    ? bytes[0] === 0x50 && bytes[1] === 0x4b
    : bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
}

/** 임시 보관소 안의 파일 경로: 무작위 uuid + 확장자. */
export const isUploadPath = path => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pptx?|ppsx?)$/.test(String(path));

/**
 * 올리다 끊겨 보관소에 남은 임시 파일 중 maxAgeMs(기본 하루)가 지난 것을 지운다. 한 번에 최대 100개까지만 보고, 실패해도 올리기는 계속한다.
 * storage는 Supabase 보관소 객체(list·remove)와 같은 모양이면 된다.
 */
export async function purgeStaleUploads(storage, now = Date.now(), maxAgeMs = 24 * 60 * 60 * 1000) {
  try {
    const { data } = await storage.list('', { limit: 100, sortBy: { column: 'created_at', order: 'asc' } });
    const stale = (data ?? []).filter(file => file.created_at && now - Date.parse(file.created_at) > maxAgeMs).map(file => file.name);
    if (stale.length) await storage.remove(stale);
    return stale.length;
  } catch { return 0; }
}
