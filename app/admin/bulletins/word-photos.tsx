"use client";
import { useEffect, useRef, useState } from "react";
import css from "./word-photos.module.css";

export type WordPhoto = { path: string; url: string; name: string; bytes: number; widthPx?: number; heightPx?: number; behindText: boolean; pageSized: boolean; onCover: boolean };

const sizeText = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;

/** Word 파일에서 찾은 사진을 보여 주고, 표지에 넣을 사진을 사람이 고르게 한다(어느 것이 표지인지는 추정하지 않는다). */
export default function WordPhotos({ photos, scope, busy, error, onCancel, onConfirm }: { photos: WordPhoto[]; scope: "cover" | "all"; busy: boolean; error: string; onCancel: () => void; onConfirm: (paths: string[]) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  useEffect(() => { const node = dialog.current; if (node && !node.open) node.showModal(); }, []);
  const toggle = (path: string) => setChosen(current => current.includes(path) ? current.filter(p => p !== path) : [...current, path]);
  return <dialog ref={dialog} className={css.dialog} aria-labelledby="word-photos-title" onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
    <div className={css.body}>
      <h2 id="word-photos-title" className={css.title}>{scope === "cover" ? "Word 1면의 사진" : "Word 파일의 사진"} {photos.length}장</h2>
      <p className={css.lead}>{scope === "cover" ? "1면(표지)에 놓인 사진만 보여 드립니다." : "1면 사진을 가려내지 못해 모든 사진을 보여 드립니다."} 표지에 넣을 사진을 골라 주세요. 아이콘처럼 작은 그림은 뺐습니다. 고른 사진은 이미지 보관함에 올라가고, 설명은 이름과 같게 들어갑니다.</p>
      <ul className={css.grid}>
        {photos.map(photo => <li key={photo.path}>
          <label className={css.card} data-on={chosen.includes(photo.path) || undefined}>
            <input type="checkbox" checked={chosen.includes(photo.path)} disabled={busy} onChange={() => toggle(photo.path)} />
            {/* eslint-disable-next-line @next/next/no-img-element -- 브라우저 안 임시 주소(blob:)라 최적화 대상이 아니다. */}
            <img src={photo.url} alt="" />
            <span className={css.meta}>{photo.name}<small>{[photo.widthPx && photo.heightPx ? `${photo.widthPx}×${photo.heightPx}` : "", sizeText(photo.bytes), photo.pageSized ? "쪽 전체 그림" : photo.behindText ? "글 뒤 그림" : ""].filter(Boolean).join(" · ")}</small></span>
          </label>
        </li>)}
      </ul>
      <p role="status" aria-live="polite" className={css.error}>{error}</p>
      <div className={css.actions}>
        <button type="button" className={css.cancel} disabled={busy} onClick={onCancel}>건너뛰기</button>
        <button type="button" className={css.confirm} disabled={busy || !chosen.length} aria-busy={busy || undefined} onClick={() => onConfirm(chosen)}>{busy ? "올리는 중…" : `표지에 추가${chosen.length ? ` (${chosen.length}장)` : ""}`}</button>
      </div>
    </div>
  </dialog>;
}
