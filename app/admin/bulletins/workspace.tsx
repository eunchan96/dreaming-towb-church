"use client";
import {bulletinSections,initialBulletinItems,printOnlyItem,sectionFor,presentationItems,renderedItems,type BulletinSection} from '@/lib/bulletin-editor';
import { useViewHistory } from "../url-param";
import StatusMessage from '../status-message';
import SaveButton from '../save-button';
import polish from './editor.module.css';
import {DatePicker} from '../calendar';
import BulletinForm from './editor-form';
import PrintPreview from "./print-preview";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { confirmItem, createBulletin, copyBulletin, createItem, editItem, publicationIssues, type BulletinItem } from "@/lib/bulletins";
import { applyMonthlyRules, worshipNewsBody ,withCleaning,cleaningNames,defaultPrayerBody} from "@/lib/bulletin-defaults.mjs";
import { koreaWhen } from "@/lib/korean-date";
import ScheduleDialog from "./schedule-dialog";
import SpecialDetail, { specialStatus, specialStatusLabel } from "./special-detail";
import { loadSpecialPrograms, type SpecialRow } from "@/lib/special-programs-store";
import { specialSections } from "@/lib/special-programs";
import Select from "../select";
// 예약 공개 시각이 아직 오지 않은 게시 주보인지(공개 전).
const isScheduled=(row:{status:string;publishAt?:string|null})=>row.status==='published'&&!!row.publishAt&&new Date(row.publishAt).getTime()>Date.now();
import { errorMessage, loadBulletins, makeBrowserClient, saveDraft, type SavedBulletin } from "@/lib/bulletin-store";
import {PaperView} from "./paper";
import { bulletinThemes, themeOf } from "@/lib/bulletin-themes";
import {useConfirm} from '../confirm-dialog';
import {applyImport,importBulletinXml} from '@/lib/word-import';
import {findDocxImages,imageMime} from '@/lib/word-import-images';
import {uploadImage} from '@/lib/image-upload';
import WordPhotos,{type WordPhoto} from './word-photos';
import {PrintEditorProvider} from "./print-editor";
import {issueLabel,nextIssueNumber,previousBulletin} from '@/lib/special-issue';
import ChurchContentProvider from '@/app/church-content';
import CommunityLinks from "./community-links";
import { CoverImages } from "./image-picker";
import { useEditHistory } from "./use-edit-history";
import AdminLoading from "../admin-loading";
import styles from "./workspace.module.css";
import AdminShell from '../admin-shell';
import { forgetSignedIn } from '../admin-session';
import PasswordField from '../password-field';
import ui from '../management.module.css';
import view_ from './view.module.css';
import AdminIcon from '../admin-icons';
import ManagementHeading from '../management-heading';


const visibilityKey='church-bulletin-visibility-controls',connectionsKey='church-bulletin-connections';
function connectionsSnapshot(){try{return localStorage.getItem(connectionsKey)==='true';}catch{return false;}}
function setConnectionsOption(value:boolean){try{localStorage.setItem(connectionsKey,String(value));}catch{}dispatchEvent(new Event('bulletin-options'));}
function visibilitySnapshot(){try{return localStorage.getItem(visibilityKey)==='true';}catch{return false;}}
function subscribeOptions(listener:()=>void){addEventListener('storage',listener);addEventListener('bulletin-options',listener);return()=>{removeEventListener('storage',listener);removeEventListener('bulletin-options',listener);};}
function setVisibilityOption(value:boolean){try{localStorage.setItem(visibilityKey,String(value));}catch{}dispatchEvent(new Event('bulletin-options'));}
function nextSunday() {
  const date = new Date();
  const korea = new Date(date.toLocaleString("en-US", { timeZone: "Asia/Seoul" }));
  korea.setDate(korea.getDate() + ((7 - korea.getDay()) % 7));
  return `${korea.getFullYear()}-${String(korea.getMonth() + 1).padStart(2, "0")}-${String(korea.getDate()).padStart(2, "0")}`;
}

/** 특별 주보 다음에도 이어지는 항목: 가장 최근 주보에서 가져온다. */
const fromLatest=(item:BulletinItem)=>sectionFor(item)==='좋은 소식'||/섬기는 이들/.test(item.title);

export default function BulletinWorkspace() {
  const [confirm,confirmDialog]=useConfirm();
  const [client] = useState(makeBrowserClient);
  const [session, setSession] = useState<"loading" | "login" | "editor" | "denied">("loading");
  // Signed out (or never signed in): drop the remembered sign-in hint so the menu and tabs hide with the login form.
  useEffect(() => { if (session === 'login') forgetSignedIn(); }, [session]);
  const [rows, setRows] = useState<SavedBulletin[]>([]);
  const [draft, setDraft] = useState<SavedBulletin | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState<string|null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const initialItems=useRef('');
  const [query,setQuery]=useState('');
  const [view,setView]=useState<'library'|'register'|'detail'|'edit'|'settings'|'special'>('library');
  // 특별 순서지(임직감사예배 등): 주보 목록에 함께 보이고, 내용은 읽기 전용이며 게시·예약만 한다.
  const [specials,setSpecials]=useState<SpecialRow[]>([]);const [special,setSpecial]=useState<SpecialRow|null>(null);
  const [visibilityDraft,setVisibilityDraft]=useState(false),[connectionsDraft,setConnectionsDraft]=useState(false);
  const showConnections=useSyncExternalStore(subscribeOptions,connectionsSnapshot,()=>false);
  const showVisibility=useSyncExternalStore(subscribeOptions,visibilitySnapshot,()=>false);
  const [groups,setGroups]=useState<Record<string,BulletinSection>>({});
  const [preview, setPreview] = useState(false);
  // "특별 예배"를 체크한 주보 (이름을 아직 안 쓴 동안에도 칸을 보여 준다).
  const [specialOn, setSpecialOn] = useState<string | null>(null);
  const [printPreview, setPrintPreview] = useState(false);
  const wordInput = useRef<HTMLInputElement>(null);
  const [wordPhotos, setWordPhotos] = useState<WordPhoto[] | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoScope, setPhotoScope] = useState<'cover' | 'all'>('cover');
  const [photoError, setPhotoError] = useState('');
  const photoFiles = useRef(new Map<string, File>());
  const printEdited = useRef(false);
  // Edits made in print preview from the detail view continue in the editor, where saving is expected.
  const closePrint = useCallback(() => { setPrintPreview(false); if (printEdited.current && view === 'detail') { setView('edit'); setPreview(false); } printEdited.current = false; }, [view]);

  const [saving, setSaving] = useState(false);
  const [savePaused, setSavePaused] = useState(false);
  const version = useRef(0);
  const inFlight = useRef(false);
  const editorId = useRef<string | null>(null);
  function markDirty() { version.current += 1; setDirty(true); }
  useEffect(()=>{if(session!=='editor'||!['초안을 저장했습니다. 다시 열어도 이 내용이 유지됩니다.','주보를 게시했습니다.','게시를 취소했습니다. 초안을 수정할 수 있습니다.'].includes(message))return;const timer=setTimeout(()=>setMessage(current=>current===message?'':current),3500);return()=>clearTimeout(timer);},[session,message]);

  useEffect(() => {
    if (!client) return;
    let active = true;
    async function restore() {
      try {
        const { data: { user } } = await client!.auth.getUser();
        if (!active) return;
        if (!user) { setSession("login"); return; }
        editorId.current = user.id;
        const { data, error } = await client!.from("church_editors").select("user_id").eq("user_id", user.id).maybeSingle();
        if (!active) return;
        if (error) throw error;
        if (!data) { setSession("denied"); return; }
        const bulletins = await loadBulletins(client!);
        const programs = await loadSpecialPrograms(client!);
        if (active) { setRows(bulletins); setSpecials(programs); setSession("editor"); }
      } catch (error) {
        if (active) { setMessage(errorMessage(error)); setSession("login"); }
      }
    }
    void restore();
    const { data: { subscription } } = client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT" && active) {
        setSession("login"); setRows([]); setSavePaused(true);
        setMessage("로그인이 만료되었습니다. 같은 계정으로 다시 로그인하면 현재 탭의 작성 내용을 이어갈 수 있습니다.");
      }
    });
    async function checkSession() {
      if (document.visibilityState !== "visible") return;
      const { data, error } = await client!.auth.getUser();
      if (!active) return;
      if (!data.user && (!error || error.status === 401 || error.status === 403 || error.name === "AuthSessionMissingError")) {
        setSession("login"); setRows([]); setSavePaused(true);
        setMessage("로그인이 만료되었습니다. 작성 내용은 현재 탭에 보관 중입니다. 같은 계정으로 다시 로그인해 주세요.");
      }
    }
    window.addEventListener("focus", checkSession);
    document.addEventListener("visibilitychange", checkSession);
    return () => { active = false; subscription.unsubscribe(); window.removeEventListener("focus", checkSession); document.removeEventListener("visibilitychange", checkSession); };
  }, [client]);

  useEffect(() => {
    if (!dirty) return;
    function guard(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = ""; }
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  function mayLeave() { return !(dirty||view==='settings'&&(visibilityDraft!==showVisibility||connectionsDraft!==showConnections)) || confirm({title:'저장하지 않은 변경 사항이 있습니다',message:'변경 내용을 버릴까요?',confirmLabel:'버리기',tone:'danger'}); }
  async function open(row: SavedBulletin) {
    if (!(await mayLeave())) return false;
    setGroups(Object.fromEntries(row.items.map(item=>[item.id,sectionFor(item)])));setView("detail"); setSpecial(null); setDraft(structuredClone(row)); setDirty(false); setSavePaused(false); setMessage(""); setPreview(false);
    return true;
  }
  function updateItem(id: string, changes: Partial<Pick<BulletinItem, "title" | "body" | "webVisible">>) {
    const item=draft?.items.find(item=>item.id===id);if(item)setGroups(current=>({...current,[id]:current[id]??sectionFor(item)}));
    setDraft((current) => current && ({ ...current, items: current.items.map((item) => item.id === id ? editItem(item, changes) : item) }));
    markDirty(); setMessage("");
  }

  /** Word(.docx)에서 읽은 내용을 지금 초안에 채운다. 바로 저장하지 않고, 확인이 필요한 칸은 표시한다. */
  async function importWordFile(file: File) {
    if (!draft || draft.status !== 'draft' || busy) return;
    let xml = '';
    let photos: WordPhoto[] = [];
    try {
      const { default: JSZip } = await import('jszip');
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      xml = (await zip.file('word/document.xml')?.async('string')) ?? '';
      photos = await readWordPhotos(zip, xml);
    } catch { xml = ''; }
    if (!xml) { setMessage('Word(.docx) 파일을 열지 못했습니다. .docx 파일인지 확인해 주세요.'); return; }
    const result = importBulletinXml(xml);
    if (!result.fills.length) { setMessage('이 Word 파일에서 주보 항목을 찾지 못했습니다. 주보 Word 파일(표 또는 글상자로 만든 것)만 읽을 수 있습니다.'); return; }
    const other = result.serviceDate && result.serviceDate !== draft.serviceDate ? `\n파일의 날짜(${longDate(result.serviceDate)})가 이 주보(${longDate(draft.serviceDate)})와 다릅니다.` : '';
    if (!await confirm({ title: `Word 내용을 ${issueLabel(draft.issueNumber,draft.specialName)} 주보에 채울까요?`, message: `${result.fills.length}개 항목을 읽었습니다. 같은 이름의 칸은 지금 내용을 덮어씁니다.${other}\n채운 뒤에도 저장하기 전에는 바뀌지 않습니다.`, confirmLabel: '채우기' })) return;
    const applied = applyImport(draft.items, result);
    setGroups(current => ({ ...current, ...Object.fromEntries(applied.items.filter(item => !(item.id in current)).map(item => [item.id, sectionFor(item)])) }));
    setDraft(current => current && ({ ...current, items: applied.items }));
    markDirty();
    const review = result.fills.filter(fill => fill.confidence === 'check').map(fill => fill.title);
    setMessage(`Word에서 ${applied.filled.length + applied.added.length}개 항목을 채웠습니다.${applied.added.length ? ` 새로 추가: ${applied.added.map(title => title.replace(/^좋은 소식 · /, '')).join(', ')}.` : ''}${review.length ? ` 확인이 필요한 칸: ${review.join(', ')}.` : ''} 내용을 살펴본 뒤 저장해 주세요.`);
    if (photos.length) { setPhotoError(''); setWordPhotos(photos); }
  }

  /** zip 안의 사진 후보를 읽어 미리보기 주소와 올릴 파일로 준비한다. */
  async function readWordPhotos(zip: import('jszip'), xml: string): Promise<WordPhoto[]> {
    const rels = (await zip.file('word/_rels/document.xml.rels')?.async('string')) ?? '';
    const bytes = new Map<string, Uint8Array>();
    for (const path of Object.keys(zip.files)) if (/^word\/media\//.test(path) && !zip.files[path].dir) bytes.set(path, await zip.file(path)!.async('uint8array'));
    const all = findDocxImages(xml, rels, path => bytes.get(path)?.length);
    // 1면(표지)에 놓인 사진만 보여 준다. 표지를 알아보지 못하면 모든 후보를 보여 준다.
    const cover = all.filter(image => image.onCover);
    setPhotoScope(cover.length ? 'cover' : 'all');
    const found = cover.length ? cover : all;
    photoFiles.current.clear();
    return found.flatMap(image => {
      const data = bytes.get(image.path); if (!data) return [];
      const name = image.path.replace(/^.*\//, ''), type = imageMime(image.path);
      photoFiles.current.set(image.path, new File([data as BlobPart], name, { type }));
      return [{ ...image, name, bytes: data.length, url: URL.createObjectURL(new Blob([data as BlobPart], { type })) }];
    });
  }

  function closeWordPhotos() { for (const photo of wordPhotos ?? []) URL.revokeObjectURL(photo.url); photoFiles.current.clear(); setWordPhotos(null); setPhotoError(''); }

  /** 고른 사진을 이미지 보관함에 올리고 표지 이미지로 붙인다. 하나가 실패해도 나머지는 계속한다. */
  async function addWordPhotos(paths: string[]) {
    if (!client || !draft || draft.status !== 'draft') return;
    setPhotoBusy(true); setPhotoError('');
    const added: BulletinItem[] = [], failed: string[] = [];
    for (const [index, path] of paths.entries()) {
      const file = photoFiles.current.get(path); if (!file) continue;
      try {
        // 주보 날짜로 '261129 주보'(여러 장이면 '261129 주보 2')
        const title = `${draft.serviceDate.slice(2).replace(/-/g, '')} 주보${paths.length > 1 ? ` ${index + 1}` : ''}`;
        const image = await uploadImage(client, file, { title });
        added.push({ id: crypto.randomUUID(), title: image.title, body: '', kind: 'image', content: { assetId: image.id, alt: image.alt }, webVisible: true, reviewOnCopy: false, needsReview: false });
      } catch (error) { failed.push(`${file.name}: ${(error as Error).message}`); }
    }
    setPhotoBusy(false);
    if (added.length) {
      setGroups(current => ({ ...current, ...Object.fromEntries(added.map(item => [item.id, '표지' as BulletinSection])) }));
      setDraft(current => current && ({ ...current, items: [...current.items, ...added] }));
      markDirty();
      setMessage(`사진 ${added.length}장을 표지 이미지로 추가했습니다. 이미지 설명은 이름과 같게 들어갔으니 필요하면 고쳐 주세요.${failed.length ? ` 올리지 못한 사진: ${failed.join(', ')}` : ''}`);
    }
    if (failed.length && !added.length) { setPhotoError(failed.join('\n')); return; }
    closeWordPhotos();
  }

  async function login(form: FormData) {
    if (!client) return;
    setBusy(true); setMessage("");
    try {
      const { data, error } = await client.auth.signInWithPassword({ email: String(form.get("email")), password: String(form.get("password")) });
      if (error || !data.user) { setMessage("이메일 또는 비밀번호를 확인해 주세요."); return; }
      const membership = await client.from("church_editors").select("user_id").eq("user_id", data.user.id).maybeSingle();
      if (membership.error) throw membership.error;
      if (!membership.data) { setSession("denied"); return; }
      if (editorId.current !== data.user.id) { setDraft(null); setDirty(false); }
      editorId.current = data.user.id;
      setRows(await loadBulletins(client)); setSpecials(await loadSpecialPrograms(client)); setSavePaused(false); setSession("editor");
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  const save = useCallback(async (returnToLibrary=false) => {
    if (!client || !draft || session !== "editor" || inFlight.current) return;
    inFlight.current = true;
    const savedVersion = version.current;
    setSaving(true); setMessage("");
    try {
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      if (!user || user.id !== editorId.current) { setSession("login"); throw new Error("로그인이 만료되었습니다. 다시 로그인해 주세요."); }
      const saved = await saveDraft(client, draft);
      setDraft((current) => current?.id === saved.id ? { ...current, revision: saved.revision } : current);
      setDirty(version.current !== savedVersion); setSavePaused(false);
      setRows((current) => [saved, ...current.filter((row) => row.id !== saved.id)].sort((a, b) => b.serviceDate.localeCompare(a.serviceDate)));
      setMessage("초안을 저장했습니다. 다시 열어도 이 내용이 유지됩니다.");
      if(returnToLibrary&&version.current===savedVersion){setView("library");setDraft(null);setPreview(false);}
    } catch (error) {
      setSavePaused(true); setMessage(`${errorMessage(error)} 작성 내용은 유지됩니다. 문제를 해결한 후 ‘저장 다시 시도’를 눌러 주세요.`);
      const code = (error as { code?: string; status?: number }).code;
      const status = (error as { status?: number }).status;
      if (status === 401 || code === "PGRST301" || code === "refresh_token_not_found" || code === "session_not_found") setSession("login");
      if (code === "42501") setSession("denied");
    }
    finally { inFlight.current = false; setSaving(false); }
  }, [client, draft, session]);

  useEffect(() => {
    if (!dirty || busy || saving || savePaused || session !== "editor" || !draft || draft.revision === 0 || view === 'detail') return;
    const timer = window.setTimeout(() => { void save(); }, 1200);
    return () => window.clearTimeout(timer);
  }, [dirty, busy, saving, savePaused, session, draft, save, view]);

  async function importPrevious(){
    if(!client||!draft||draft.revision!==0||busy||inFlight.current)return;
    if(JSON.stringify(draft.items)!==initialItems.current&&!await confirm({title:'작성 중인 내용을 지난 주 정보로 바꿀까요?',message:'날짜와 호수는 유지됩니다.',confirmLabel:'바꾸기'}))return;
    setBusy(true);setMessage('');
    try{const fresh=await loadBulletins(client);setRows(fresh);const source=previousBulletin(fresh,draft.serviceDate,fromLatest);
      if(!source){setMessage('가져올 지난 주 주보가 없습니다.');return;}
      const base=copyBulletin(source,{id:draft.id,serviceDate:draft.serviceDate,issueNumber:draft.issueNumber},()=>crypto.randomUUID());const copied={...base,specialName:draft.specialName,items:withCleaning(applyMonthlyRules(base.items.map(tidyOrder),draft.serviceDate),cleaningNames(source.items)).map(item=>item.title.trim()==='기도'&&!item.body.trim()?{...item,body:defaultPrayerBody}:item),revision:0};
      setDraft(copied);setGroups(Object.fromEntries(copied.items.map(item=>[item.id,sectionFor(item)])));initialItems.current=JSON.stringify(copied.items);markDirty();setSavePaused(false);setMessage('지난 주 정보를 가져왔습니다.');
    }catch(error){setMessage(errorMessage(error));}finally{setBusy(false);}
  }

  async function logout() {
    if (!client || !(await mayLeave())) return;
    setBusy(true);
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) setMessage("로그아웃하지 못했습니다. 다시 시도해 주세요.");
    else { setDraft(null); setRows([]); setDirty(false); editorId.current = null; setMessage(""); }
    setBusy(false);
  }

  // 확인 창이 떠 있는 동안 자동 저장이 revision을 올릴 수 있으므로, 확인 뒤에는 최신 값을 다시 읽는다.
  const live=useRef({draft,dirty});useEffect(()=>{live.current={draft,dirty};});
  async function changePublication(publish:boolean,scheduledIso?:string){
    if(!client||!draft||busy||inFlight.current)return;
    const prepared={...draft,items:draft.items.map(confirmItem)};
    if(publish&&publicationIssues(prepared).length){setMessage(publicationIssues(prepared).join(' '));return;}
    if(!scheduledIso&&!await confirm(publish?{title:'주보를 웹에 게시할까요?',message:'게시하면 공개 주보에 바로 나타납니다.',confirmLabel:'게시'}:{title:'게시를 취소하고 초안으로 돌릴까요?',message:'공개 주보에서 제외됩니다.',confirmLabel:'게시 취소',tone:'danger'}))return;
    // 확인 창이 떠 있던 사이 자동 저장이 돌았다면 끝나고 화면에 반영될 때까지 기다린다.
    await new Promise(resolve=>setTimeout(resolve,0));for(let n=0;inFlight.current&&n<100;n++)await new Promise(resolve=>setTimeout(resolve,50));await new Promise(resolve=>setTimeout(resolve,0));
    const fresh=live.current,base=fresh.draft;if(!base)return;
    setBusy(true);setMessage('');const savedVersion=version.current;
    try{
      const {data:{user},error:authError}=await client.auth.getUser();if(authError)throw authError;if(!user||user.id!==editorId.current){setSession('login');throw new Error('로그인이 만료되었습니다. 다시 로그인해 주세요.');}
      let current=base;
      if(publish&&(fresh.dirty||base.revision===0||base.items.some(item=>item.needsReview))){
        current=await saveDraft(client,{...base,items:base.items.map(confirmItem)});setDraft(existing=>existing?.id===current.id?{...existing,revision:current.revision,items:version.current===savedVersion?current.items:existing.items}:existing);
        setDirty(version.current!==savedVersion);setSavePaused(false);setRows(existing=>[current,...existing.filter(row=>row.id!==current.id)].sort((a,b)=>b.serviceDate.localeCompare(a.serviceDate)));
        if(version.current!==savedVersion){setMessage('추가 입력을 저장한 뒤 다시 게시해 주세요.');return;}
      }
      const {data,error}=await client.rpc('set_bulletin_publication',{p_id:current.id,p_revision:current.revision,p_publish:publish,...(scheduledIso?{p_publish_at:scheduledIso}:{})});if(error)throw error;
      const updated={...current,status:data.status,revision:data.revision,publishAt:data.publish_at} as SavedBulletin;setDraft(updated);setRows(existing=>existing.map(row=>row.id===updated.id?updated:row));
      setMessage(publish?(scheduledIso?`${koreaWhen(scheduledIso)} 공개로 예약했습니다.`:'주보를 게시했습니다.'):'게시를 취소했습니다. 초안을 수정할 수 있습니다.');if(publish){setView('library');setDraft(null);setPreview(false);setPrintPreview(false);}else{setView('edit');setPreview(false);}
    }catch(error){setMessage(errorMessage(error));}finally{setBusy(false);}
  }

  // 저장된 초안을 완전히 지운다(게시된 주보는 먼저 게시를 취소해야 한다). 되돌릴 수 없어 확인을 받는다.
  async function deleteDraft(){
    if(!client||!draft||draft.status!=='draft'||draft.revision===0||busy||inFlight.current)return;
    if(!await confirm({title:'이 주보 초안을 삭제할까요?',message:`${longDate(draft.serviceDate)} ${issueLabel(draft.issueNumber,draft.specialName)} 초안이 완전히 삭제되며 되돌릴 수 없습니다.`,confirmLabel:'삭제',tone:'danger'}))return;
    await new Promise(resolve=>setTimeout(resolve,0));for(let n=0;inFlight.current&&n<100;n++)await new Promise(resolve=>setTimeout(resolve,50));await new Promise(resolve=>setTimeout(resolve,0));
    const base=live.current.draft;if(!base||base.id!==draft.id)return;
    setBusy(true);setMessage('');
    try{
      const {data:{user},error:authError}=await client.auth.getUser();if(authError)throw authError;if(!user||user.id!==editorId.current){setSession('login');throw new Error('로그인이 만료되었습니다. 다시 로그인해 주세요.');}
      const {error}=await client.rpc('delete_bulletin_draft',{p_id:base.id,p_revision:base.revision});if(error)throw error;
      setRows(existing=>existing.filter(row=>row.id!==base.id));setDirty(false);setSavePaused(false);setDraft(null);setPreview(false);setPrintPreview(false);setView('library');
      setMessage('초안을 삭제했습니다.');
    }catch(error){setMessage(errorMessage(error));}finally{setBusy(false);}
  }

  function previousFor(date:string){return previousBulletin(rows,date,fromLatest);}
  function importItems(ids:string[],source:BulletinItem[]){
    if(!draft||draft.status!=='draft'||!source.length)return;
    if(draft.items.length-ids.length+source.length>100){setMessage('주보 항목은 100개까지 저장할 수 있습니다.');return;}
    setDraft(current=>{if(!current)return current;const at=current.items.findIndex(item=>ids.includes(item.id));if(at<0)return current;const old=current.items.filter(item=>ids.includes(item.id));const imported=source.map((item,i)=>({...structuredClone(item),id:old[i]?.id??crypto.randomUUID(),webVisible:(old[i]?.webVisible??old.every(entry=>entry.webVisible))&&item.webVisible,needsReview:false}));const rest=current.items.filter(item=>!ids.includes(item.id));rest.splice(at,0,...imported);return {...current,items:rest};});markDirty();setMessage('지난 주 내용을 가져왔습니다.');
  }
  function changeDate(value:string){
    if(!draft)return;const previous=previousFor(value),oldPrevious=previousFor(draft.serviceDate),wasPristine=JSON.stringify(draft.items)===initialItems.current;
    const oldDefaults=initialBulletinItems(draft.serviceDate,oldPrevious),nextDefaults=initialBulletinItems(value,previous);
    if(draft.revision===0&&wasPristine){const used=new Set<string>();const items=nextDefaults.map(item=>{const old=draft.items.find(entry=>entry.title===item.title&&entry.kind===item.kind&&!used.has(entry.id));if(old)used.add(old.id);return {...item,id:old?.id??item.id};});initialItems.current=JSON.stringify(items);setDraft({...draft,serviceDate:value,items});markDirty();return;}
    const items=draft.revision===0?draft.items.map(item=>{const old=oldDefaults.find(entry=>entry.title===item.title),next=nextDefaults.find(entry=>entry.title===item.title);if(!old||!next)return item;const copyingBody=item.body===old.body,updated={...item,body:copyingBody?next.body:/^좋은 소식\s*[·ㆍ･]\s*예배$/.test(item.title.trim())?worshipNewsBody(item.body,value):item.body,webVisible:copyingBody&&item.webVisible===old.webVisible?next.webVisible:item.webVisible};if(!item.content)return updated;const content={...item.content};
      if(content.rows&&old.content?.rows&&next.content?.rows)content.rows=content.rows.map((row,i)=>row.map((cell,j)=>cell===old.content!.rows?.[i]?.[j]?(next.content!.rows?.[i]?.[j]??cell):cell));
      if(content.month===old.content?.month&&next.content?.month)content.month=next.content.month;
      if(item.kind==='offering'&&content.disabled===old.content?.disabled)content.disabled=next.content?.disabled;
      return {...updated,content};
    }):draft.items;
    if(wasPristine)initialItems.current=JSON.stringify(items);setDraft({...draft,serviceDate:value,items});markDirty();
  }
  async function createNew() {
    if (!(await mayLeave())) return false;
    const issueNumber=nextIssueNumber(rows);
    const date=nextSunday(),items=initialBulletinItems(date,previousFor(date));initialItems.current=JSON.stringify(items);setDraft({...createBulletin({id:crypto.randomUUID(),serviceDate:date,issueNumber}),revision:0,items,theme:previousFor(date)?.theme});
    setGroups({});setView('register');markDirty();setSavePaused(false);setMessage('');setPreview(false);
    return true;
  }
  async function openSpecial(row:SpecialRow){
    if(!(await mayLeave()))return false;
    setDraft(null);setDirty(false);setSavePaused(false);setMessage('');setPreview(false);setPrintPreview(false);setSpecial(row);setView('special');
    return true;
  }
  async function library() {
    if(!(await mayLeave()))return false;
    setView('library');setDirty(false);setDraft(null);setSpecial(null);setSavePaused(false);setMessage('');
    return true;
  }
  // 보던 화면(주보 목록·상세·작성·설정)을 주소에 기록한다: 뒤로가기는 한 화면씩, 새로고침·링크 공유는 같은 주보로.
  // 아직 한 번도 저장하지 않은 새 주보는 새 작성 화면으로.
  useViewHistory<{view:typeof view;id:string|null}>({ready:session==='editor',defaultView:'library',current:{view,id:draft?.id??special?.slug??null},restore:async saved=>{
    if(saved.view==='library')return library();
    if(saved.view==='special'){const found=specials.find(entry=>entry.slug===saved.id);return found?openSpecial(found):false;}
    if(saved.view==='settings'){openSettings();return true;}
    // 설정 화면에서 돌아오는 경우: 작성 중인 초안은 그대로 두고 화면만 바꾼다.
    if(draft&&draft.id===saved.id&&view==='settings'){setView(saved.view as typeof view);return true;}
    const row=saved.id?rows.find(entry=>entry.id===saved.id):undefined;
    if(row){const ok=await open(row);if(ok&&(saved.view==='edit'||saved.view==='register')&&row.status==='draft')setView('edit');return ok;}
    if(saved.view==='register')return createNew();
    return false;
  }});
  const editing=view==='register'||view==='edit';
  const restore=useCallback((next:Pick<SavedBulletin,'serviceDate'|'issueNumber'|'specialName'|'items'>)=>{setDraft(current=>current&&current.status==='draft'?{...current,...next}:current);version.current+=1;setDirty(true);},[]);
  useEditHistory(draft,editing&&!preview&&!printPreview,restore);
  const previous=draft?previousFor(draft.serviceDate):undefined;
  const visibleItems=presentationItems(draft?.items??[]).filter(item=>!printOnlyItem(item));
  const webItems=visibleItems.filter(item=>item.webVisible);
  const locked=busy||saving;
  function openSettings(){if(view==='settings')return;setVisibilityDraft(showVisibility);setConnectionsDraft(showConnections);setView('settings');}
  const pages=[{id:'library',label:'주보 목록',active:view==='library',onSelect:library,sections:[{id:'bulletin-library',label:'주보 목록'}]},
    ...(view==='special'?[{id:'detail',label:'주보 상세',active:true,onSelect:()=>{},sections:special?specialSections(special.content,'detail-section'):[]}]:[]),
    ...(view==='detail'?[{id:'detail',label:'주보 상세',active:true,onSelect:()=>{},sections:bulletinSections.flatMap((label,index)=>label==='예배 안내'||renderedItems(webItems).some(item=>sectionFor(item)===label)?[{id:`detail-section-${index}`,label}]:[])}]:[]),
    ...(editing||view==='settings'&&draft?.status==='draft'?[{id:'register',label:'주보 등록',active:editing,onSelect:()=>{if(editing)return;if(view==='settings'&&draft&&draft.status==='draft'){setView(draft.revision===0?'register':'edit');return;}createNew();},sections:[...bulletinSections.map((label,index)=>({id:`bulletin-section-${index}`,label})), {id:"bulletin-publish",label:"저장·게시하기"}]}]:[]),
    {id:'settings',label:'주보 설정',active:view==='settings',onSelect:openSettings,sections:[{id:'bulletin-options',label:'입력 화면 설정'}]},
  ];
  const namedService = !!draft && (!!draft.specialName || specialOn === draft.id);
  const needle=query.trim();
  const filtered=rows.filter(row=>`${row.serviceDate} ${issueLabel(row.issueNumber,row.specialName)}`.includes(needle));
  const filteredSpecials=specials.filter(row=>`${row.serviceDate} ${row.title}`.includes(needle));
  // 주보와 특별 순서지를 날짜 순(최신 먼저)으로 한 목록에 섞어 보여 준다.
  const entries=[...filtered.map(row=>({kind:'bulletin' as const,date:row.serviceDate,row})),...filteredSpecials.map(row=>({kind:'special' as const,date:row.serviceDate,row}))].sort((a,b)=>b.date.localeCompare(a.date));
  const saveState=!draft?null:draft.status!=='draft'?{state:'saved',text:'게시됨 · 읽기 전용'}:saving?{state:'pending',text:'저장 중…'}:savePaused?{state:'error',text:'자동 저장 중지 · 다시 시도 필요'}:draft.revision===0?{state:'pending',text:'아직 저장하지 않은 새 주보'}:dirty?{state:'pending',text:'변경 사항 저장 대기'}:{state:'saved',text:'모든 변경 사항 저장됨'};
  const statusLabel=(row:SavedBulletin)=>row.status==='draft'?'초안':isScheduled(row)?`예약 · ${koreaWhen(row.publishAt as string)}`:'게시됨';
  const statusPill=(row:SavedBulletin)=><span className={view_.pill} data-status={isScheduled(row)?'scheduled':row.status}>{statusLabel(row)}</span>;
  const openSchedule=()=>setScheduleOpen(new Date(Date.now()+9*3600000+86400000).toISOString().slice(0,10));
  const deleteButton=draft?.status==='draft'&&draft.revision>0?<button type="button" className={`${view_.btn} ${view_.dangerGhost}`} disabled={locked} onClick={()=>void deleteDraft()}>삭제</button>:null;
  const scheduleButton=<button type="button" className={view_.btn} disabled={locked} onClick={openSchedule}>예약 공개</button>;
  const reader=draft?<>
    <section className={`${polish.reader} ${view_.reader}`} aria-label="주보 상세 내용">
      {webItems.some(item=>sectionFor(item)==='표지')?null:<header className={view_.readerHead}><span>꿈꾸는좋은교회 · 주일 주보</span><h3>{issueLabel(draft.issueNumber,draft.specialName)} 주보</h3><p>{longDate(draft.serviceDate)}</p></header>}
      {webItems.length?<ChurchContentProvider><PrintEditorProvider bulletinId={draft.id} editable={false} plain webFormats onReplace={()=>{}}><PaperView items={webItems} meta={draft} sectionIdPrefix="detail-section" addSchedule theme={draft.theme}/></PrintEditorProvider></ChurchContentProvider>:<p className={view_.empty}>웹에 공개할 내용이 아직 없습니다.</p>}
    </section></>:null;

  return <><AdminShell active="bulletins" intro={session==='editor'||session==='denied'?<ManagementHeading id="bulletin-heading" eyebrow="WEEKLY BULLETIN" title="주보 관리"/>:undefined} authenticated={session === 'editor'} canLeave={mayLeave} onLogout={session === 'editor' || session === 'denied' ? logout : undefined} busy={locked} pages={pages}><main id="admin-content" tabIndex={-1} aria-labelledby={session==='editor'||session==='denied'?'bulletin-heading':undefined} className={`${styles.page} ${session==='editor'||session==='denied'?`${ui.surface} ${polish.surface} ${view_.view}`:''}`}>
    {!client ? <section className={styles.card}>서비스 연결 설정이 필요합니다. 관리자에게 문의해 주세요.</section> : session === "loading" ? <AdminLoading heading/> : session === "login" ?
      <div className={styles.authLayout}><section className={styles.authStory}><span className={styles.eyebrow}>WELCOME TO CHURCH WORKSPACE</span><h1>함께 준비하는 예배,<br /><em>함께 나누는 소식.</em></h1><p>교회의 한 주를 차분히 준비하는 공간입니다.<br />주보와 소식, 교회 안내를 이곳에서 관리하세요.</p><a className={styles.authHome} href="/" target="_blank" rel="noreferrer">교회 홈페이지 보기<span aria-hidden="true">↗</span></a></section><form action={login} className={`${styles.card} ${styles.login}`}><h2>관리자 로그인</h2><p>등록된 편집 계정으로 로그인해 주세요.</p><label>이메일<input name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required disabled={locked} /></label><PasswordField label="비밀번호" name="password" autoComplete="current-password" required disabled={locked} /><p role="status" aria-live="polite" className={styles.message}>{message}</p><button className={styles.primary} disabled={locked}>{busy ? "확인 중…" : "로그인"}</button><p className={styles.loginHint}>초대받은 운영자만 사용할 수 있습니다.<br />비밀번호를 잊으셨다면 계정 관리 담당자에게 재설정 링크를 요청해 주세요.</p></form></div>
    : session === "denied" ? <><p role="status" aria-live="polite" className={view_.message}>{message}</p><section className={styles.card}><h2>편집 권한이 필요합니다</h2><p>로그인한 계정이 교회 편집자로 등록되지 않았습니다. 관리자에게 등록을 요청해 주세요.</p></section></>
    : <>
      <StatusMessage message={message} className={view_.message} attrs={{'aria-live':'polite'}} onDone={()=>setMessage('')}/>

      {view==='library'?<section aria-labelledby="bulletin-library-title" id="bulletin-library" tabIndex={-1}>
        <div className={view_.cardHead}><h2 id="bulletin-library-title">주보 목록</h2><div className={view_.headActions}><input type="search" className={view_.search} aria-label="주보 검색" placeholder="날짜 또는 호수로 검색" value={query} onChange={e=>setQuery(e.target.value)}/><button type="button" className={`${view_.btn} ${view_.primary}`} disabled={locked} onClick={createNew}>+ 새 주보 작성</button></div></div>
        {entries.length?<ul className={view_.list}>{entries.map(entry=>entry.kind==='special'?<li key={`special:${entry.row.slug}`}><button type="button" className={view_.row} aria-pressed={special?.slug===entry.row.slug} aria-label={`${longDate(entry.row.serviceDate)} (${entry.row.serviceDate}) · ${entry.row.title} · ${specialStatusLabel(entry.row)}`} disabled={locked} onClick={()=>openSpecial(entry.row)}><span>{longDate(entry.row.serviceDate)}</span><small>{entry.row.title}</small><span className={view_.pill} data-status={specialStatus(entry.row)}>{specialStatusLabel(entry.row)}</span><span className={view_.chev} aria-hidden="true"><AdminIcon name="forward" size={16}/></span></button></li>:(row=><li key={row.id}><button type="button" className={view_.row} aria-pressed={draft?.id===row.id} aria-label={`${longDate(row.serviceDate)} (${row.serviceDate}) · ${issueLabel(row.issueNumber,row.specialName)} · ${statusLabel(row)}`} disabled={locked} onClick={()=>open(row)}><span>{longDate(row.serviceDate)}</span><small>{issueLabel(row.issueNumber,row.specialName)}</small>{statusPill(row)}<span className={view_.chev} aria-hidden="true"><AdminIcon name="forward" size={16}/></span></button></li>)(entry.row))}</ul>
          :<div className={`${view_.list} ${view_.empty}`}>{rows.length||specials.length?'검색 결과가 없습니다.':'등록된 주보가 없습니다. 새 주보를 작성해 보세요.'}</div>}
      </section>:null}

      {view==='settings'?<section id="bulletin-options" aria-labelledby="bulletin-options-title"><div className={view_.cardHead}><h2 id="bulletin-options-title">주보 설정</h2><div className={view_.headActions}><SaveButton className={`${view_.btn} ${view_.primary}`} disabled={visibilityDraft===showVisibility&&connectionsDraft===showConnections} disabledHint="현재 최신 상태입니다." onClick={()=>{setVisibilityOption(visibilityDraft);setConnectionsOption(connectionsDraft);setMessage("주보 설정을 저장했습니다.");}}>저장</SaveButton></div></div><div className={view_.settings}><label className={styles.check}><input type="checkbox" checked={visibilityDraft} onChange={e=>setVisibilityDraft(e.target.checked)}/>웹 공개 설정 표시</label><label className={styles.check}><input type="checkbox" checked={connectionsDraft} onChange={e=>setConnectionsDraft(e.target.checked)}/>공지·일정 연결 표시</label></div></section>:null}

      {view==='special'&&special?<SpecialDetail key={special.slug} program={special} client={client} onBack={()=>void library()} onMessage={setMessage} onChanged={row=>{setSpecial(row);setSpecials(existing=>existing.map(entry=>entry.slug===row.slug?row:entry));}}/>:null}

      {view!=='library'&&view!=='settings'&&view!=='special'?(draft?<>
        {printPreview ? <PrintPreview onEdit={()=>void changePublication(false)} onReplace={item=>{if(draft.status!=="draft"||busy)return;printEdited.current=true;setDraft(current=>current&&({...current,items:current.items.map(original=>original.id===item.id?item:original)}));markDirty();}} onRestore={items=>{if(busy)return;printEdited.current=true;setDraft(current=>current&&({...current,items}));markDirty();}} draft={draft} dirty={dirty} onClose={closePrint} pages={Object.fromEntries(draft.items.filter(item => item.printPage != null).map(item => [item.id, item.printPage!]))} onPagesChange={pages => { if (draft.status !== "draft") return; printEdited.current = true; setDraft(current => current && ({ ...current, items: current.items.map(item => ({ ...item, printPage: pages[item.id] ?? null })) })); markDirty(); }} /> : null}

        <div id="editor-tools" tabIndex={-1} className={view_.bar}>
          <button type="button" className={`${view_.btn} ${view_.ghost} ${view_.back}`} aria-label="주보 목록 돌아가기" disabled={locked} onClick={library}><AdminIcon name="back" size={16}/>주보 목록</button>
          <div className={view_.titleRow}>
            <div><div className={view_.titleLine}><h2>{issueLabel(draft.issueNumber,draft.specialName)} 주보</h2>{editing&&draft.status==='draft'?<span className={view_.pill} data-status="draft">{draft.revision===0?'새 주보':'편집 중'}</span>:statusPill(draft)}</div><p>{longDate(draft.serviceDate)}</p></div>
            <div className={view_.actions}>
              <Select className={view_.themeSelect} aria-label="주보 테마" disabled={locked||draft.status!=='draft'} value={themeOf(draft.theme).key}
                options={bulletinThemes.map(theme=>({value:theme.key,label:<span className={view_.themeOption}>{theme.layout==='modern'?<i className={view_.themeDot} style={{background:theme.swatch[0]}} aria-hidden="true"/>:null}{theme.key==='classic'?'기본 테마':theme.name}</span>,hint:undefined}))}
                onChange={key=>{setDraft(current=>current&&({...current,theme:key}));markDirty();}}/>
              <button type="button" className={view_.btn} disabled={locked} onClick={() => setPrintPreview(true)}>인쇄 미리보기</button>
              {draft.status==='draft'?<><input ref={wordInput} type="file" hidden accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void importWordFile(file);}}/><button type="button" className={view_.btn} disabled={locked} title="주보 Word(.docx) 파일을 올리면 주보 칸에 채워 줍니다." onClick={()=>wordInput.current?.click()}>Word에서 불러오기</button></>:null}
              {view==='detail'?<>
                <button type="button" className={view_.btn} disabled={locked} title={draft.status==='published'?'게시를 취소하고 초안으로 돌린 뒤 수정합니다.':undefined} onClick={()=>{if(draft.status==='published'){void changePublication(false);return;}setView('edit');setPreview(false);}}>수정</button>
                {draft.status==='draft'?<>{deleteButton}{scheduleButton}<SaveButton className={`${view_.btn} ${view_.primary}`} disabled={locked} disabledHint="처리 중입니다." onClick={()=>void changePublication(true)}>게시하기</SaveButton></>:<button type="button" className={`${view_.btn} ${view_.ghost}`} disabled={locked} onClick={()=>void changePublication(false)}>게시 취소</button>}
              </>:null}
            </div>
          </div>
          {editing?<div className={view_.toolRow}>
            <div className={view_.segmented} role="group" aria-label="보기 전환"><button type="button" className={view_.seg} aria-pressed={!preview} disabled={locked} onClick={()=>setPreview(false)}>편집</button><button type="button" className={view_.seg} aria-pressed={preview} disabled={locked} onClick={()=>setPreview(true)}>웹 미리보기</button></div>
            {!preview?<div className={`${view_.meta} ${view_.meta}`}><div><label htmlFor="bulletin-service-date">예배 날짜</label><DatePicker id="bulletin-service-date" label="예배 날짜" disabled={busy||draft.status!=='draft'} value={draft.serviceDate} onChange={changeDate}/></div>{namedService?<label className={view_.specialLabel}>예배 이름<input aria-label="특별 예배 이름" className={view_.special} type="text" maxLength={30} placeholder="예: 성탄감사예배" disabled={busy||draft.status!=='draft'} value={draft.specialName??''} onChange={e=>{setDraft(current=>current&&({...current,specialName:e.target.value}));markDirty();}}/></label>:<label>호수<input className={view_.issue} type="number" min="1" step="1" disabled={busy||draft.status!=='draft'} value={draft.issueNumber} onChange={e=>{setDraft(current=>current&&({...current,issueNumber:Number(e.target.value)}));markDirty();}}/></label>}<label className={view_.specialToggle} title="호수 대신 예배 이름을 표지에 넣습니다. 평일 특별 예배에 씁니다."><input type="checkbox" disabled={busy||draft.status!=='draft'} checked={namedService} onChange={e=>{setSpecialOn(e.target.checked?draft.id:null);if(!e.target.checked&&draft.specialName){setDraft(current=>current&&({...current,specialName:''}));markDirty();}}}/>특별 예배</label>{draft.revision===0?<SaveButton className={`${view_.btn} ${view_.ghost}`} disabled={locked||!rows.some(row=>row.serviceDate<draft.serviceDate)} disabledHint={locked?'처리 중입니다.':'가져올 지난 주 주보가 없습니다.'} onClick={()=>void importPrevious()}>지난 주 가져오기</SaveButton>:null}</div>:null}
          </div>:null}
        </div>

        {preview||view==='detail'?reader:
        <fieldset id="bulletin-fields" tabIndex={-1} disabled={busy || draft.status !== "draft"} className={styles.fields}>
          <BulletinForm previous={previous} onImport={importItems} onRemove={ids=>{setDraft(current=>current&&({...current,items:current.items.filter(item=>!ids.includes(item.id))}));markDirty();}} onOrderNews={ids=>{setDraft(current=>{if(!current)return current;const lookup=new Map(current.items.map(item=>[item.id,item]));let at=0;return {...current,items:current.items.map(item=>ids.includes(item.id)?lookup.get(ids[at++])!:item)};});markDirty();}} onAddNews={()=>{setDraft(current=>current&&current.items.length<100?{...current,items:[...current.items,{...createItem({id:crypto.randomUUID(),title:'좋은 소식 · 새 소식 '+(current.items.filter(item=>/새 소식/.test(item.title)).length+1)}),printPage:4}]}:current);markDirty();}} items={visibleItems} groups={groups} showVisibility={showVisibility} onText={updateItem} onContent={(id,content,body)=>{setDraft(current=>current&&({...current,items:current.items.map(item=>item.id===id?{...item,content,...(body!==undefined?{body}:{}),needsReview:JSON.stringify(item.content)===JSON.stringify(content)?item.needsReview:false}:item)}));markDirty();}}
            coverImages={images=><CoverImages items={images} disabled={locked||draft.status!=='draft'} onAdd={added=>{setDraft(current=>current&&({...current,items:[...current.items,...added].slice(0,Math.max(current.items.length,100))}));markDirty();}} onRemove={id=>{setDraft(current=>current&&({...current,items:current.items.filter(item=>item.id!==id||item.kind!=="image")}));markDirty();}}/>}
            newsConnections={showConnections?<details className={`${ui.options} ${polish.options}`}><summary>공지·일정 연결</summary><CommunityLinks key={draft.id} draft={draft} locked={dirty||locked} onBusy={setBusy} onImported={updated=>{setDraft(updated);setDirty(false);setRows(current=>current.map(row=>row.id===updated.id?updated:row));}}/></details>:null}/>
        </fieldset>}

        {editing?<div id="bulletin-publish" tabIndex={-1} className={view_.footerBar}>
          {saveState?<span className={view_.saveState} data-state={saveState.state} role={savePaused?'alert':undefined}>{saveState.text}</span>:<span/>}
          <div className={view_.actions}>
            {draft.status!=='draft'?<button type="button" className={view_.btn} disabled={locked} onClick={()=>void changePublication(false)}>게시 취소</button>:<>{deleteButton}{scheduleButton}<SaveButton className={view_.btn} disabled={locked} disabledHint={saving?'저장 중입니다.':'현재 최신 상태입니다.'} title={!dirty&&draft.revision>0?"현재 최신 상태입니다.":undefined} onClick={() => { void save(true); }}>{saving ? "저장 중…" : savePaused ? "저장 다시 시도" : "초안 저장"}</SaveButton>
            <SaveButton className={`${view_.btn} ${view_.primary}`} disabled={locked} disabledHint="처리 중입니다." onClick={()=>void changePublication(true)}>게시하기</SaveButton></>}
          </div>
        </div>:null}
      </>:<section className={view_.empty}><p>주보를 선택하거나 새로 작성해 주세요.</p></section>):null}
    </>}
  </main></AdminShell>{confirmDialog}{wordPhotos?<WordPhotos photos={wordPhotos} scope={photoScope} busy={photoBusy} error={photoError} onCancel={closeWordPhotos} onConfirm={paths=>void addWordPhotos(paths)}/>:null}{scheduleOpen?<ScheduleDialog defaultDate={scheduleOpen} onCancel={()=>setScheduleOpen(null)} onSubmit={iso=>{setScheduleOpen(null);void changePublication(true,iso);}}/>:null}</>;
}

/** The offering line is a fixed phrase without a trailing period. */
function tidyOrder(item:BulletinItem):BulletinItem{
  if(item.kind!=='worship'||!item.content?.rows)return item;
  return {...item,content:{...item.content,rows:item.content.rows.map(row=>/헌금함에 하시면 됩니다\.$/.test(row[1]??'')?[row[0],row[1].replace(/\.$/,''),...row.slice(2)]:row)}};
}

const weekdays=['일','월','화','수','목','금','토'];
function longDate(value:string){
  const [year,month,day]=value.split('-').map(Number);
  if(!year||!month||!day)return value;
  const weekday=new Date(Date.UTC(year,month-1,day)).getUTCDay();
  return `${year}년 ${month}월 ${day}일 ${weekday===0?'주일':weekdays[weekday]+'요일'}`;
}
