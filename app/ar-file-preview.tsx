'use client';

import {useEffect, useState} from 'react';
import {Download, FileText, X} from 'lucide-react';
import {Button} from '@/components/ui/button';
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

export function LocalFilePickedCard({
  file,
  clearLabel,
  accept = '.pdf,.png,.jpg,.jpeg,image/png,image/jpeg,application/pdf',
  onReplace,
  onClear,
}: {
  file: File;
  clearLabel: string;
  accept?: string;
  onReplace?: (file: File) => void;
  onClear: () => void;
}) {
  const [objectUrl, setObjectUrl] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const isImage = isLocalImageFile(file);
  const isPdf = isLocalPdfFile(file);
  const canPreview = isImage || isPdf;

  useEffect(() => {
    if (!canPreview) {
      setObjectUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file, canPreview]);

  useEffect(() => {
    if (!previewOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPreviewOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewOpen]);

  return (
    <>
      <div className="ar-upload-picked">
        {isImage && objectUrl ? (
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPreviewOpen(true);
            }}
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
              onClick={() => {
                setZoom(1);
                setPreviewOpen(true);
              }}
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
            onClick={() => {
              setZoom(1);
              setPreviewOpen(true);
            }}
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
        <div className="doon-modal-backdrop" style={{zIndex: 1300}} onClick={() => setPreviewOpen(false)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-label={`预览 ${file.name}`}
            className="doon-modal"
            style={{width: 'min(920px, 94vw)', maxHeight: '90vh', display: 'flex', flexDirection: 'column'}}
            onClick={e => e.stopPropagation()}
          >
            <div className="doon-modal-head">
              <div className="doon-modal-title-group">
                <h2 style={{fontSize: 15}}>{file.name}</h2>
                <span className="ar-preview-muted" style={{fontSize: 12}}>
                  {fmtArFileSize(file.size)}
                </span>
              </div>
              <div style={{display: 'flex', alignItems: 'center', gap: 6}}>
                {isImage && (
                  <>
                    <Button type="button" size="sm" variant="outline" onClick={() => setZoom(z => Math.max(0.5, Number((z - 0.25).toFixed(2))))}>
                      -
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setZoom(1)}>
                      {Math.round(zoom * 100)}%
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setZoom(z => Math.min(3, Number((z + 0.25).toFixed(2))))}>
                      +
                    </Button>
                  </>
                )}
                <button type="button" className="doon-modal-close" aria-label="关闭预览" onClick={() => setPreviewOpen(false)}>
                  <X size={16} />
                </button>
              </div>
            </div>
            <div
              className="doon-modal-body"
              style={{flex: 1, overflow: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--subtle)', minHeight: 320, padding: 16}}
            >
              {isImage ? (
                <img
                  src={objectUrl}
                  alt={file.name}
                  style={{
                    maxWidth: zoom === 1 ? '100%' : 'none',
                    maxHeight: zoom === 1 ? '70vh' : 'none',
                    transform: zoom === 1 ? undefined : `scale(${zoom})`,
                    transformOrigin: 'center center',
                    borderRadius: 6,
                    boxShadow: '0 4px 18px rgba(0,0,0,.12)',
                  }}
                />
              ) : (
                <iframe src={objectUrl} title={file.name} style={{width: '100%', height: '72vh', border: 0, borderRadius: 6, background: '#fff'}} />
              )}
            </div>
          </section>
        </div>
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
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorText, setErrorText] = useState('');
  const [blobUrl, setBlobUrl] = useState('');
  const [mime, setMime] = useState('');
  const [size, setSize] = useState(0);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (!target) return;
    const abort = new AbortController();
    let createdUrl = '';
    setPhase('loading');
    setErrorText('');
    setBlobUrl('');
    setMime('');
    setSize(0);
    setZoom(1);

    void (async () => {
      try {
        const res = await businessTeamFetch(`/api/workspace/ar-order-pi-file?id=${encodeURIComponent(target.id)}&preview=1`, {
          cache: 'no-store',
          signal: abort.signal,
        });
        if (!res.ok) {
          let msg = '原件加载失败或权限已变更。';
          try {
            const j = (await res.json()) as any;
            if (j?.error) msg = j.error;
          } catch {
            // ignore
          }
          throw new Error(msg);
        }
        const blob = await res.blob();
        if (abort.signal.aborted) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
        setMime(blob.type || '');
        setSize(blob.size || 0);
        setPhase('ready');
      } catch (e) {
        if (abort.signal.aborted) return;
        setErrorText((e as Error).message || '原件读取失败');
        setPhase('error');
      }
    })();

    return () => {
      abort.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [target?.id, scopeKey]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  if (!target) return null;

  const isImg = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(target.filename);
  const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(target.filename);

  const handleDownload = () => {
    if (!blobUrl) return;
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = target.filename || 'attachment';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="doon-modal-backdrop" style={{zIndex: 1300}} onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`查看原件 ${target.filename}`}
        className="doon-modal"
        style={{width: 'min(920px, 94vw)', maxHeight: '90vh', display: 'flex', flexDirection: 'column'}}
        onClick={e => e.stopPropagation()}
      >
        <div className="doon-modal-head">
          <div className="doon-modal-title-group">
            <h2 style={{fontSize: 15}}>{target.filename}</h2>
            {target.label && <span className="ar-badge is-blue">{target.label}</span>}
            {size > 0 && (
              <span className="ar-preview-muted" style={{fontSize: 12}}>
                {fmtArFileSize(size)}
              </span>
            )}
          </div>
          <div style={{display: 'flex', alignItems: 'center', gap: 6}}>
            {phase === 'ready' && isImg && (
              <>
                <Button type="button" size="sm" variant="outline" onClick={() => setZoom(z => Math.max(0.5, Number((z - 0.25).toFixed(2))))}>
                  -
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setZoom(1)}>
                  {Math.round(zoom * 100)}%
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setZoom(z => Math.min(3, Number((z + 0.25).toFixed(2))))}>
                  +
                </Button>
              </>
            )}
            {phase === 'ready' && blobUrl && (
              <Button type="button" size="sm" variant="outline" onClick={handleDownload}>
                <Download size={13} />下载原件
              </Button>
            )}
            <button type="button" className="doon-modal-close" aria-label="关闭原件预览" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>
        <div
          className="doon-modal-body"
          style={{flex: 1, overflow: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--subtle)', minHeight: 320, padding: 16}}
        >
          {phase === 'loading' && (
            <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, color: 'var(--text-3)'}}>
              <span className="workspace-spinner" />
              <span style={{fontSize: 13}}>正在加载原件预览…</span>
            </div>
          )}
          {phase === 'error' && (
            <div style={{textAlign: 'center', color: 'var(--pmc-chart-late)', padding: 24}}>
              <b>原件无法预览</b>
              <p style={{marginTop: 6, fontSize: 13}}>{errorText}</p>
            </div>
          )}
          {phase === 'ready' && blobUrl && (
            isImg ? (
              <img
                src={blobUrl}
                alt={target.filename}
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
              <iframe src={blobUrl} title={target.filename} style={{width: '100%', height: '72vh', border: 0, borderRadius: 6, background: '#fff'}} />
            ) : (
              <div style={{textAlign: 'center', padding: 32}}>
                <p style={{marginBottom: 12, color: 'var(--text-2)'}}>该文件格式暂不支持页内渲染，请点击上方「下载原件」查看完整内容。</p>
                <Button type="button" size="sm" onClick={handleDownload}>
                  <Download size={14} />下载 {target.filename}
                </Button>
              </div>
            )
          )}
        </div>
      </section>
    </div>
  );
}
