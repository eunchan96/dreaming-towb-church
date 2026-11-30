import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSongPpt, cleanPptName, isUploadPath, looksLikePpt, pptContentType, pptExtension, purgeStaleUploads, SONG_PPT_MAX_BYTES } from '../lib/song-ppt.mjs';
import { addSongFile, removeSongFile, SongConflict, songUploadsEnabled } from '../lib/notion-songs.ts';

test('PPT 파일 검사: 확장자·빈 파일·5MB 초과를 막는다', () => {
  assert.equal(checkSongPpt({ name: '주님의 은혜.pptx', size: 2_000_000 }), null);
  assert.equal(checkSongPpt({ name: 'a.PPT', size: 1 }), null);
  assert.match(checkSongPpt({ name: '악보.pdf', size: 10 }), /PPT 파일/);
  assert.match(checkSongPpt({ name: 'a.pptx', size: 0 }), /빈 파일/);
  assert.equal(checkSongPpt({ name: 'a.pptx', size: SONG_PPT_MAX_BYTES }), null);
  assert.match(checkSongPpt({ name: 'a.pptx', size: SONG_PPT_MAX_BYTES + 1 }), /5MB 이하/);
  assert.equal(pptExtension('x.ppsx'), 'ppsx');
  assert.equal(pptContentType('x.pptx'), 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  assert.equal(pptContentType('x.zip'), '');
});

test('파일 이름 정리와 파일 앞부분 확인, 임시 경로 형식', () => {
  assert.equal(cleanPptName('../a/b\\c.pptx'), '.. a b c.pptx');
  const long = cleanPptName('가'.repeat(300) + '.pptx');
  assert.ok(long.length <= 100 && long.endsWith('.pptx'));
  assert.ok(looksLikePpt('a.pptx', Uint8Array.from([0x50, 0x4b, 3, 4])));
  assert.ok(!looksLikePpt('a.pptx', Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0])));
  assert.ok(looksLikePpt('a.ppt', Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0])));
  assert.ok(!looksLikePpt('a.pdf', Uint8Array.from([0x50, 0x4b, 3, 4])));
  assert.ok(isUploadPath('0b8f1c2e-1111-4222-8333-444455556666.pptx'));
  assert.ok(!isUploadPath('../0b8f1c2e-1111-4222-8333-444455556666.pptx'));
  assert.ok(!isUploadPath('0b8f1c2e-1111-4222-8333-444455556666.exe'));
});

// 노션을 흉내 내는 가짜 fetch: 호출 순서와 본문을 기록하고, PPT 속성은 PATCH로 통째로 바뀐다.
function fakeNotion(initial) {
  const state = { files: initial, calls: [], uploads: 0, drop: false };
  const parent = { type: 'database_id', database_id: '1ff61c11cd4d80d2ac4be164e34a5427' };
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace('https://api.notion.com/v1', ''), method = init.method ?? 'GET';
    state.calls.push({ method, path, token: init.headers.Authorization, contentType: init.headers['Content-Type'], body: init.body });
    const json = body => new Response(JSON.stringify(body), { status: 200 });
    if (method === 'GET' && path.startsWith('/pages/')) return json({ id: 'p', url: 'u', parent, properties: { PPT: { type: 'files', files: state.files } } });
    if (method === 'POST' && path === '/file_uploads') { state.uploads++; return json({ id: 'upload-1' }); }
    if (method === 'POST' && path === '/file_uploads/upload-1/send') { state.onSend?.(); return json({ status: 'uploaded' }); }
    if (method === 'PATCH' && path.startsWith('/pages/')) {
      const sent = JSON.parse(init.body).properties.PPT.files;
      state.files = state.drop ? sent.slice(1) : sent.map(f => f.type === 'file_upload' ? { name: f.name, type: 'file', file: { url: 'https://s3/new' } } : f);
      return json({ id: 'p' });
    }
    return new Response('{}', { status: 404 });
  };
  return state;
}
const PAGE = '0b8f1c2e-1111-4222-8333-444455556666';
const hosted = (name) => ({ name, type: 'file', file: { url: `https://s3/${name}`, expiry_time: '2026-11-30T10:00:00Z' } });

test('PPT 올리기: 쓰기 토큰으로 파일을 만들고 보낸 뒤 기존 파일과 함께 속성에 붙인다', async () => {
  process.env.NOTION_TOKEN = 'read-token'; process.env.NOTION_WRITE_TOKEN = 'write-token';
  assert.equal(songUploadsEnabled(), true);
  const state = fakeNotion([hosted('옛것.pptx')]);
  const names = await addSongFile(PAGE, '새것.pptx', Uint8Array.from([0x50, 0x4b, 3, 4]));
  assert.deepEqual(names, ['옛것.pptx', '새것.pptx']);
  const writes = state.calls.filter(c => c.method !== 'GET');
  assert.ok(writes.every(c => c.token === 'Bearer write-token'), '쓰기 호출은 모두 쓰기 토큰');
  assert.ok(state.calls.filter(c => c.method === 'GET').every(c => c.token === 'Bearer read-token'), '읽기는 읽기 토큰');
  assert.equal(writes[1].contentType, undefined, '파일 전송은 multipart라 Content-Type을 직접 정하지 않는다');
  assert.ok(writes[1].body instanceof FormData && writes[1].body.get('file').name === '새것.pptx');
  const patch = JSON.parse(writes[2].body).properties.PPT.files;
  assert.deepEqual(patch.map(f => [f.name, f.type]), [['옛것.pptx', 'file'], ['새것.pptx', 'file_upload']]);
  assert.deepEqual(patch[0].file, { url: 'https://s3/옛것.pptx', expiry_time: '2026-11-30T10:00:00Z' });
});

test('PPT 빼기: 고른 것만 빠지고, 범위 밖이면 null', async () => {
  process.env.NOTION_WRITE_TOKEN = 'write-token';
  const state = fakeNotion([hosted('a.pptx'), { name: 'b.pptx', type: 'external', external: { url: 'https://x/b' } }, hosted('c.pptx')]);
  assert.equal(await removeSongFile(PAGE, 5), null);
  assert.equal(state.calls.filter(c => c.method === 'PATCH').length, 0);
  assert.deepEqual(await removeSongFile(PAGE, 1), ['a.pptx', 'c.pptx']);
  assert.deepEqual(JSON.parse(state.calls.find(c => c.method === 'PATCH').body).properties.PPT.files.map(f => f.name), ['a.pptx', 'c.pptx']);
});

test('저장 뒤 개수가 기대와 다르면 오류로 알린다', async () => {
  process.env.NOTION_WRITE_TOKEN = 'write-token';
  const state = fakeNotion([hosted('a.pptx'), hosted('b.pptx')]); state.drop = true;
  await assert.rejects(() => removeSongFile(PAGE, 0), /개수가 맞지 않/);
});

test('쓰기 토큰이 없으면 올리기 기능이 꺼져 있다', async () => {
  delete process.env.NOTION_WRITE_TOKEN; process.env.NOTION_TOKEN = 'read-token';
  assert.equal(songUploadsEnabled(), false);
  fakeNotion([]);
  await assert.rejects(() => addSongFile(PAGE, 'a.pptx', Uint8Array.from([0x50, 0x4b, 3, 4])), /NOTION_WRITE_TOKEN/);
});

test('다른 관리자가 먼저 바꿨으면 올리기 전에 멈추고 노션의 지금 목록을 알려 준다', async () => {
  process.env.NOTION_TOKEN = 'read-token'; process.env.NOTION_WRITE_TOKEN = 'write-token';
  const state = fakeNotion([hosted('a.pptx'), hosted('새로생김.pptx')]);
  await assert.rejects(() => addSongFile(PAGE, 'b.pptx', Uint8Array.from([0x50, 0x4b, 3, 4]), ['a.pptx']), error => {
    assert.ok(error instanceof SongConflict);
    assert.deepEqual(error.files, ['a.pptx', '새로생김.pptx']);
    return true;
  });
  assert.equal(state.uploads, 0, '충돌이면 노션에 파일을 만들지 않는다');
  assert.equal(state.calls.filter(c => c.method === 'PATCH').length, 0);
});

test('파일을 보내는 사이에 목록이 바뀌어도 붙이기 직전에 다시 확인해 덮어쓰지 않는다', async () => {
  process.env.NOTION_TOKEN = 'read-token'; process.env.NOTION_WRITE_TOKEN = 'write-token';
  const state = fakeNotion([hosted('a.pptx')]);
  state.onSend = () => { state.files = [hosted('a.pptx'), hosted('끼어든것.pptx')]; };
  await assert.rejects(() => addSongFile(PAGE, 'b.pptx', Uint8Array.from([0x50, 0x4b, 3, 4]), ['a.pptx']), SongConflict);
  assert.equal(state.calls.filter(c => c.method === 'PATCH').length, 0, '남의 변경을 덮어쓰는 저장은 하지 않는다');
  assert.deepEqual(state.files.map(f => f.name), ['a.pptx', '끼어든것.pptx']);
});

test('목록이 그대로면 known을 함께 보내도 올라간다', async () => {
  process.env.NOTION_TOKEN = 'read-token'; process.env.NOTION_WRITE_TOKEN = 'write-token';
  fakeNotion([hosted('a.pptx')]);
  assert.deepEqual(await addSongFile(PAGE, 'b.pptx', Uint8Array.from([0x50, 0x4b, 3, 4]), ['a.pptx']), ['a.pptx', 'b.pptx']);
});

test('빼기: 누른 자리에 다른 파일이 와 있으면 엉뚱한 파일을 빼지 않고 멈춘다', async () => {
  process.env.NOTION_TOKEN = 'read-token'; process.env.NOTION_WRITE_TOKEN = 'write-token';
  const state = fakeNotion([hosted('새것.pptx'), hosted('a.pptx')]);
  await assert.rejects(() => removeSongFile(PAGE, 0, 'a.pptx'), error => error instanceof SongConflict && error.files.join() === '새것.pptx,a.pptx');
  assert.equal(state.calls.filter(c => c.method === 'PATCH').length, 0);
  assert.deepEqual(await removeSongFile(PAGE, 1, 'a.pptx'), ['새것.pptx']);
});

test('임시 파일 정리: 하루 넘은 것만 지우고, 보관소 오류는 올리기를 막지 않는다', async () => {
  const now = Date.parse('2026-11-30T12:00:00Z'), removed = [];
  const storage = {
    list: async () => ({ data: [
      { name: 'old-1.pptx', created_at: '2026-11-28T12:00:00Z' },
      { name: 'fresh.pptx', created_at: '2026-11-30T11:00:00Z' },
      { name: 'old-2.pptx', created_at: '2026-11-29T11:59:00Z' },
      { name: 'no-date.pptx', created_at: null },
    ] }),
    remove: async names => { removed.push(...names); },
  };
  assert.equal(await purgeStaleUploads(storage, now), 2);
  assert.deepEqual(removed, ['old-1.pptx', 'old-2.pptx']);
  assert.equal(await purgeStaleUploads({ list: async () => { throw new Error('down'); }, remove: async () => {} }, now), 0);
});
