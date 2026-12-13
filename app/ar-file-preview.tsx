'use client';

import {useEffect, useState} from 'react';
import {Download, FileText, Upload, X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {clientId} from '@/lib/client-id';
import {request} from './ui';
import {businessTeamFetch} from './business-team-client';

export function fmtArFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isLocalImageFile(file: File): boolean {
  return file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
}

export function isLocalPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

export function renameFileToDocNumber(file: File, docNumber?: string): File {
  const base = String(docNumber || '').trim().replace(/[\\/:*?"<>|\s]+/g, '-');
  if (!base) return file;
  const origExt = file.name.match(/(\.[a-z0-9]{1,8})$/i)?.[1]?.toLowerCase() || '';
  const dotExt = file.type === 'application/pdf' || origExt === '.pdf'
    ? '.pdf'
    : file.type === 'image/jpeg' || origExt === '.jpg' || origExt === '.jpeg'
      ? '.jpg'
      : file.type === 'image/png' || origExt === '.png'
        ? '.png'
        : origExt || '.png';
  const nextName = `${base}${dotExt}`;
  if (file.name === nextName) return file;
  return new File([file], nextName, {
    type: file.type || (dotExt === '.pdf' ? 'application/pdf' : dotExt === '.jpg' ? 'image/jpeg' : 'image/png'),
    lastModified: file.lastModified || Date.now(),
  });
}

export function clipboardFile(data: DataTransfer | null) {
  if (!data) return null;
  if (data.files[0]) return data.files[0];
  for (const item of Array.from(data.items)) {
    const file = item.kind === 'file' && item.getAsFile();
    if (file) return file;
  }
  return null;
}

function uploadArFile(action: string, file: File, fields: Record<string, string>, token = clientId()) {
  const form = new FormData();
  form.set('token', token);
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  form.set('file', file);
  return request(action, form);
}

export function uploadBankProof(file: File, fields: {note: string} | {receivingEntity: string}, token?: string) {
  return uploadArFile('ar-order-pi-bank-proof', file, fields, token);
}

export function uploadPiAttachment(pi: Record<string, any>, file: File, category: 'support' | 'customer_proof', note: string, options?: {action?: string; token?: string}) {
  return uploadArFile(options?.action ?? 'ar-order-pi-attachment', file, {
    piId: pi.id,
    piVersion: String(pi.version || 1),
    category,
    note,
  }, options?.token);
}

export const piFileTypes = '.pdf,.xlsx,.xls,image/*';
const slipFileTypes = '.pdf,.png,.jpg,.jpeg,image/png,image/jpeg,application/pdf';

const pickerLabels = {
  supplement: ['移除文件', '点击或拖拽上传补充资料', '支持 PDF、Excel（XLSX/XLS）、PNG、JPG，10 MB 以内；追加归档不覆盖原件'],
  bank: ['移除水单', '点击、拖拽或 Ctrl+V 粘贴银行水单', 'PDF / PNG / JPG，10 MB 以内（自动按单号命名）'],
  customer: ['移除水单', '点击、拖拽或 Ctrl+V 粘贴客户汇款水单', 'PDF / PNG / JPG，10 MB 以内；暂缺可在下方填说明'],
  statement: ['移除客户水单', '点击、拖拽或 Ctrl+V 粘贴客户水单（选传）', 'PDF / PNG / JPG，10 MB 以内；也可不传水单直接提交审核'],
};

export function AttachmentPicker({kind, file, docNumber, onChange}: {
  kind: keyof typeof pickerLabels;
  file: File | null;
  docNumber?: string;
  onChange: (file: File | null) => void;
}) {
  const [dragOver, setDragOver] = useState(false);
  const [clearLabel, title, hint] = pickerLabels[kind];
  const supplement = kind === 'supplement';
  const accept = supplement ? piFileTypes : slipFileTypes;
  function pick(next?: File) {
    if (next) onChange(supplement ? next : renameFileToDocNumber(next, docNumber));
  }
  if (file) return (
    <LocalFilePickedCard
      file={file}
      accept={accept}
      clearLabel={clearLabel}
      onReplace={supplement ? undefined : pick}
      onClear={() => onChange(null)}
    />
  );
  return (
    <label
      className={`ar-upload-dropzone${dragOver ? ' is-drag-over' : ''}`}
      onDragOver={e => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={e => {
        e.preventDefault();
        setDragOver(false);
        pick(e.dataTransfer.files[0]);
      }}
    >
      <Upload size={18} />
      <div>
        <b>{title}</b>
        <span>{hint}</span>
      </div>
      <input type="file" accept={accept} style={{display: 'none'}} onChange={e => {
        pick(e.target.files?.[0]);
        e.target.value = '';
      }} />
    </label>
  );
}

export function useArFileUrl(file: File | null) {
  const [active, setActive] = useState<{file: File; url: string}>();
  useEffect(() => {
    if (!file) {
      setActive(undefined);
      return;
    }
    const url = URL.createObjectURL(file);
    setActive({file, url});
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return active?.file === file ? active.url : '';
}

function LocalFilePickedCard({
  file,
  clearLabel,
  accept,
  onReplace,
  onClear,
}: {
  file: File;
  clearLabel: string;
  accept: string;
  onReplace?: (file: File) => void;
  onClear: () => void;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const showPreview = () => setPreviewOpen(true);
  const isImage = isLocalImageFile(file);
  const isPdf = isLocalPdfFile(file);
  const canPreview = isImage || isPdf;
  const objectUrl = useArFileUrl(canPreview ? file : null);
  return (
    <>
      <div className="ar-upload-picked">
        {isImage && objectUrl ? (
          <button
            type="button"
            onClick={showPreview}
            title="点击放大预览原图"
            style={{padding: 0, border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden', width: 46, height: 46, flex: 'none', background: '#fff', cursor: 'pointer'}}
          >
            <img src={objectUrl} alt={file.name} style={{width: '100%', height: '100%', objectFit: 'cover', display: 'block'}} />
          </button>
        ) : (
          <FileText size={16} />
        )}
        <div className="ar-upload-picked-info">
          {canPreview && objectUrl ? (
            <button
              type="button"
              onClick={showPreview}
              style={{padding: 0, border: 0, background: 'transparent', textAlign: 'left', cursor: 'pointer', color: 'inherit', font: 'inherit'}}
              title={`点击预览 ${file.name}`}
            >
              <b title={file.name}>{file.name}</b>
            </button>
          ) : (
            <b title={file.name}>{file.name}</b>
          )}
          <span>{fmtArFileSize(file.size)}</span>
        </div>
        {canPreview && objectUrl && (
          <button
            type="button"
            className="ar-upload-replace"
            onClick={showPreview}
          >
            预览
          </button>
        )}
        {onReplace && (
          <label className="ar-upload-replace">
            更换
            <input
              type="file"
              accept={accept}
              style={{display: 'none'}}
              onChange={e => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) onReplace(f);
              }}
            />
          </label>
        )}
        <button type="button" className="ar-upload-clear" aria-label={clearLabel} onClick={onClear}>
          <X size={14} />
        </button>
      </div>
      {previewOpen && objectUrl && (
        <ArFileDialog filename={file.name} size={file.size} url={objectUrl} isImg={isImage} isPdf={isPdf} onClose={() => setPreviewOpen(false)} />
      )}
    </>
  );
}

export type RemoteArAttachmentRef = {
  id: string;
  filename: string;
  label?: string;
};

export function RemoteArFilePreviewDialog({
  target,
  scopeKey,
  onClose,
}: {
  target: RemoteArAttachmentRef | null;
  scopeKey: string;
  onClose: () => void;
}) {
  return target && <RemoteFile key={JSON.stringify([scopeKey, target.id])} target={target} onClose={onClose} />;
}

function RemoteFile({target, onClose}: {target: RemoteArAttachmentRef; onClose: () => void}) {
  const [file, setFile] = useState<{url: string; blob: Blob}>();
  const [error, setError] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    let url = '';
    async function load() {
      const res = await businessTeamFetch(`/api/workspace/ar-order-pi-file?id=${encodeURIComponent(target.id)}&preview=1`, {
        cache: 'no-store',
        signal: abort.signal,
      });
      if (!res.ok) {
        const message = await res.json().catch(() => null) as {error?: string} | null;
        throw new Error(message?.error || '原件加载失败或权限已变更。');
      }
      const blob = await res.blob();
      if (abort.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setFile({blob, url});
    }
    void load().catch(e => {
      if (!abort.signal.aborted) setError(e.message || '原件读取失败');
    });
    return () => {
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [target.id]);

  const {filename, label} = target;
  const mime = file?.blob.type || '';
  return (
    <ArFileDialog
      remote filename={filename} label={label} size={file?.blob.size} url={file?.url} error={error} onClose={onClose}
      isImg={mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(filename)}
      isPdf={mime === 'application/pdf' || /\.pdf$/i.test(filename)}
    />
  );
}

function ArFileDialog({remote, filename, label, size = 0, url, error, isImg, isPdf, onClose}: {
  remote?: boolean;
  filename: string;
  label?: string;
  size?: number;
  url?: string;
  error?: string;
  isImg: boolean;
  isPdf: boolean;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const handleDownload = () => {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'attachment';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="doon-modal-backdrop" style={{zIndex: 1300}} onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`${remote ? '查看原件' : '预览'} ${filename}`}
        className="doon-modal"
        style={{width: 'min(920px, 94vw)', maxHeight: '90vh', display: 'flex', flexDirection: 'column'}}
        onClick={e => e.stopPropagation()}
      >
        <div className="doon-modal-head">
          <div className="doon-modal-title-group">
            <h2 style={{fontSize: 15}}>{filename}</h2>
            {label && <span className="ar-badge is-blue">{label}</span>}
            {(!remote || size > 0) && (
              <span className="ar-preview-muted" style={{fontSize: 12}}>
                {fmtArFileSize(size)}
              </span>
            )}
          </div>
          <div style={{display: 'flex', alignItems: 'center', gap: 6}}>
            {url && isImg && (
              <>
                <Button type="button" size="sm" variant="outline" onClick={() => setZoom(z => Math.max(0.5, z - 0.25))}>
                  -
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setZoom(1)}>
                  {Math.round(zoom * 100)}%
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setZoom(z => Math.min(3, z + 0.25))}>
                  +
                </Button>
              </>
            )}
            {remote && url && (
              <Button type="button" size="sm" variant="outline" onClick={handleDownload}>
                <Download size={13} />下载原件
              </Button>
            )}
            <button type="button" className="doon-modal-close" aria-label={remote ? '关闭原件预览' : '关闭预览'} onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>
        <div
          className="doon-modal-body"
          style={{flex: 1, overflow: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--subtle)', minHeight: 320, padding: 16}}
        >
          {!url && !error && (
            <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, color: 'var(--text-3)'}}>
              <span className="workspace-spinner" />
              <span style={{fontSize: 13}}>正在加载原件预览…</span>
            </div>
          )}
          {error && (
            <div style={{textAlign: 'center', color: 'var(--pmc-chart-late)', padding: 24}}>
              <b>原件无法预览</b>
              <p style={{marginTop: 6, fontSize: 13}}>{error}</p>
            </div>
          )}
          {url && (
            isImg ? (
              <img
                src={url}
                alt={filename}
                style={{
                  maxWidth: zoom === 1 ? '100%' : 'none',
                  maxHeight: zoom === 1 ? '70vh' : 'none',
                  transform: zoom === 1 ? undefined : `scale(${zoom})`,
                  transformOrigin: 'center center',
                  borderRadius: 6,
                  boxShadow: '0 4px 18px rgba(0,0,0,.12)',
                }}
              />
            ) : isPdf ? (
              <iframe src={url} title={filename} style={{width: '100%', height: '72vh', border: 0, borderRadius: 6, background: '#fff'}} />
            ) : (
              <div style={{textAlign: 'center', padding: 32}}>
                <p style={{marginBottom: 12, color: 'var(--text-2)'}}>该文件格式暂不支持页内渲染，请点击上方「下载原件」查看完整内容。</p>
                <Button type="button" size="sm" onClick={handleDownload}>
                  <Download size={14} />下载 {filename}
                </Button>
              </div>
            )
          )}
        </div>
      </section>
    </div>
  );
}
