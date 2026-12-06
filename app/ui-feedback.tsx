'use client';

import * as React from 'react';
import { Loader2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export const notify = {
  success(title: string, description?: string) {
    return toast.success(title, { description, duration: 3200 });
  },
  error(title: string, description?: string) {
    return toast.error(title, {
      description,
      duration: 6000,
    });
  },
  warning(title: string, description?: string) {
    return toast.warning(title, { description, duration: 4500 });
  },
  info(title: string, description?: string) {
    return toast.info(title, { description, duration: 3200 });
  },
};

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  requireKeyword?: string;
}

export interface PromptOptions {
  title: string;
  description?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  minLength?: number;
  initialValue?: string;
}

type ActiveModal =
  | { kind: 'confirm'; options: ConfirmOptions; resolve: (value: boolean) => void }
  | { kind: 'prompt'; options: PromptOptions; resolve: (value: string | null) => void };

type ModalListener = (modal: ActiveModal) => void;
let modalListener: ModalListener | null = null;

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (!modalListener) {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      return Promise.resolve(
        window.confirm(options.description ? `${options.title}\n${options.description}` : options.title),
      );
    }
    return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    modalListener?.({ kind: 'confirm', options, resolve });
  });
}

export function promptAction(options: PromptOptions): Promise<string | null> {
  if (!modalListener) {
    if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
      return Promise.resolve(window.prompt(options.title, options.initialValue || ''));
    }
    return Promise.resolve(null);
  }
  return new Promise<string | null>((resolve) => {
    modalListener?.({ kind: 'prompt', options, resolve });
  });
}

function ConfirmDialogHost() {
  const [active, setActive] = React.useState<ActiveModal | null>(null);
  const [keyword, setKeyword] = React.useState('');
  const [promptText, setPromptText] = React.useState('');
  const [promptError, setPromptError] = React.useState('');

  React.useEffect(() => {
    const handler: ModalListener = (modal) => {
      setKeyword('');
      setPromptError('');
      setPromptText(modal.kind === 'prompt' ? modal.options.initialValue || '' : '');
      setActive(modal);
    };
    modalListener = handler;
    return () => {
      if (modalListener === handler) modalListener = null;
    };
  }, []);

  if (!active) return null;

  if (active.kind === 'confirm') {
    const { title, description, confirmLabel, cancelLabel, danger, requireKeyword } = active.options;
    const canConfirm = !requireKeyword || keyword.trim() === requireKeyword;
    const finish = (ok: boolean) => {
      const resolver = active.resolve;
      setActive(null);
      resolver(ok);
    };

    return (
      <AlertDialog
        open
        onOpenChange={(open) => {
          if (!open) finish(false);
        }}
      >
        <AlertDialogContent className="bg-[var(--surface)] border-[var(--border)] rounded-[var(--r-xl)] shadow-[var(--sh-lg)] sm:max-w-[440px]">
          <AlertDialogHeader>
            <div className="flex items-start gap-3.5 text-left">
              <span
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-full"
                style={{
                  background: danger ? 'var(--danger-bg)' : 'var(--warning-bg)',
                  color: danger ? 'var(--danger)' : 'var(--warning)',
                }}
              >
                <AlertTriangle className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <AlertDialogTitle className="text-[16px] font-semibold text-[var(--text)]">
                  {title}
                </AlertDialogTitle>
                {description && (
                  <AlertDialogDescription className="text-[13px] leading-relaxed text-[var(--text-2)] whitespace-pre-line">
                    {description}
                  </AlertDialogDescription>
                )}
              </div>
            </div>
          </AlertDialogHeader>

          {requireKeyword && (
            <div className="grid gap-1.5 pt-1">
              <label className="text-[12px] text-[var(--text-2)]">
                请输入 <strong className="text-[var(--text)]">{requireKeyword}</strong> 以确认操作
              </label>
              <input
                autoFocus
                className="w-full"
                value={keyword}
                placeholder={requireKeyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canConfirm) {
                    e.preventDefault();
                    finish(true);
                  }
                }}
              />
            </div>
          )}

          <AlertDialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => finish(false)}>
              {cancelLabel || '取消'}
            </Button>
            <Button
              type="button"
              variant={danger ? 'destructive' : 'default'}
              disabled={!canConfirm}
              onClick={() => finish(true)}
            >
              {confirmLabel || (danger ? '确认执行' : '确认')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  const { title, description, placeholder, confirmLabel, cancelLabel, minLength = 1 } = active.options;
  const finishPrompt = (value: string | null) => {
    const resolver = active.resolve;
    setActive(null);
    resolver(value);
  };

  const submitPrompt = () => {
    const trimmed = promptText.trim();
    if (trimmed.length < minLength) {
      setPromptError(minLength > 1 ? `请至少填写 ${minLength} 个字` : '请填写内容后再提交');
      return;
    }
    finishPrompt(trimmed);
  };

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) finishPrompt(null);
      }}
    >
      <AlertDialogContent className="bg-[var(--surface)] border-[var(--border)] rounded-[var(--r-xl)] shadow-[var(--sh-lg)] sm:max-w-[460px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[16px] font-semibold text-[var(--text)]">
            {title}
          </AlertDialogTitle>
          {description && (
            <AlertDialogDescription className="text-[13px] text-[var(--text-2)]">
              {description}
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <div className="grid gap-1.5">
          <textarea
            autoFocus
            rows={3}
            className="w-full resize-y"
            placeholder={placeholder || '请输入原因或说明…'}
            value={promptText}
            onChange={(e) => {
              setPromptText(e.target.value);
              if (promptError) setPromptError('');
            }}
          />
          {promptError && <span className="text-[12px] text-[var(--danger-fg)]">{promptError}</span>}
        </div>
        <AlertDialogFooter className="pt-2">
          <Button type="button" variant="outline" onClick={() => finishPrompt(null)}>
            {cancelLabel || '取消'}
          </Button>
          <Button type="button" onClick={submitPrompt}>
            {confirmLabel || '确认提交'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * 带三层反馈动效的保存按钮：
 * 1. 加载中保持宽度不抖动；
 * 2. 服务端返回成功后播放 SVG 对勾描边 + 短暂成功绿 + 可选顶部居中提醒；
 * 3. 失败时按钮轻微水平抖动 + 常驻错误提醒。
 */
export interface SaveButtonProps extends Omit<React.ComponentProps<typeof Button>, 'onClick'> {
  onSave: () => Promise<void> | void;
  savingLabel?: string;
  savedLabel?: string;
  successToast?: string;
  successDetail?: string;
  onSaved?: () => void;
}

export function SaveButton({
  onSave,
  savingLabel = '保存中…',
  savedLabel = '已保存',
  successToast,
  successDetail,
  onSaved,
  children,
  className = '',
  disabled,
  ...rest
}: SaveButtonProps) {
  const [phase, setPhase] = React.useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [minWidth, setMinWidth] = React.useState<number | undefined>(undefined);
  const btnRef = React.useRef<HTMLButtonElement>(null);

  const handleClick = async () => {
    if (phase === 'saving' || disabled) return;
    if (btnRef.current) setMinWidth(btnRef.current.offsetWidth);
    setPhase('saving');
    try {
      await onSave();
      setPhase('saved');
      if (successToast) notify.success(successToast, successDetail);
      onSaved?.();
      window.setTimeout(() => setPhase('idle'), 1300);
    } catch (err) {
      setPhase('error');
      const message = err instanceof Error ? err.message : '操作未完成，请稍后重试';
      notify.error('保存失败', message);
      window.setTimeout(() => setPhase('idle'), 380);
    }
  };

  return (
    <Button
      ref={btnRef}
      type="button"
      disabled={disabled || phase === 'saving'}
      style={minWidth ? { minWidth } : undefined}
      className={`${className} ${phase === 'saved' ? 'doon-save-ok' : ''} ${phase === 'error' ? 'doon-save-shake' : ''}`.trim()}
      onClick={() => void handleClick()}
      {...rest}
    >
      {phase === 'saving' ? (
        <>
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {savingLabel}
        </>
      ) : phase === 'saved' ? (
        <>
          <svg
            className="doon-save-check size-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 12l5 5 9-10" />
          </svg>
          {savedLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

/**
 * 监听各业务面板在用户操作后新渲染的 .success 提示条，自动在顶部居中同步弹出轻提示，
 * 无需逐个改写 100+ 处既有面板代码，同时完全保留原有内联提示。
 */
function LegacyNoticeToastBridge() {
  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof MutationObserver === 'undefined') return;
    let ready = false;
    const bootTimer = window.setTimeout(() => {
      ready = true;
    }, 1200);
    let lastText = '';
    let lastAt = 0;

    const inspect = (node: Node) => {
      if (!ready || !(node instanceof HTMLElement)) return;
      const targets: HTMLElement[] = [];
      if (node.matches('.success, .sw-save-toast')) targets.push(node);
      node.querySelectorAll?.('.success, .sw-save-toast').forEach((el) => {
        if (el instanceof HTMLElement) targets.push(el);
      });
      for (const el of targets) {
        if (el.tagName === 'ASIDE' || el.closest('.lan-review-banner') || el.querySelector('button, a')) continue;
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text || text.length > 140) continue;
        el.setAttribute('data-toast-bridged', '1');
        const now = Date.now();
        if (text === lastText && now - lastAt < 2500) continue;
        lastText = text;
        lastAt = now;
        notify.success(text);
      }
    };

    const observer = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach(inspect);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      window.clearTimeout(bootTimer);
      observer.disconnect();
    };
  }, []);

  return null;
}

/**
 * 全局滚动条自动隐藏：
 * 1. 滚动时显示滚动条，停止后 1200ms 自动隐藏；
 * 2. 鼠标移近任意可滚动容器（含整页）的右侧/底部滚动条区域（22px 内）时立即显示，
 *    鼠标停留或按住拖拽期间保持常显，移开后再延迟隐藏。
 */
function GlobalAutoHideScrollbars() {
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const HIDE_DELAY = 1200;
    const EDGE_PX = 22;
    const timers = new WeakMap<Element, number>();
    const edgeActive = new Set<Element>();
    let pointerDown = false;

    const scheduleHide = (el: Element, delay = HIDE_DELAY) => {
      const prev = timers.get(el);
      if (prev) window.clearTimeout(prev);
      timers.set(
        el,
        window.setTimeout(() => {
          if (edgeActive.has(el) || pointerDown) {
            scheduleHide(el, 400);
            return;
          }
          el.removeAttribute('data-scrolling');
          timers.delete(el);
        }, delay),
      );
    };

    const reveal = (el: Element, delay = HIDE_DELAY) => {
      el.setAttribute('data-scrolling', '1');
      scheduleHide(el, delay);
    };

    const isNearScrollbarEdge = (el: Element, x: number, y: number): boolean => {
      if (el === document.documentElement) {
        const hasV = el.scrollHeight > window.innerHeight + 2;
        const hasH = el.scrollWidth > window.innerWidth + 2;
        if (hasV && x >= window.innerWidth - EDGE_PX) return true;
        if (hasH && y >= window.innerHeight - EDGE_PX) return true;
        return false;
      }
      const hasV = el.scrollHeight > el.clientHeight + 2;
      const hasH = el.scrollWidth > el.clientWidth + 2;
      if (!hasV && !hasH) return false;
      const rect = el.getBoundingClientRect();
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return false;
      if (hasV && rect.right - x <= EDGE_PX) return true;
      if (hasH && rect.bottom - y <= EDGE_PX) return true;
      return false;
    };

    const onScroll = (event: Event) => {
      const target = event.target;
      const el =
        target === document || target === window
          ? document.documentElement
          : target instanceof Element
            ? target
            : null;
      if (!el) return;
      reveal(el);
    };

    let rafId = 0;
    let lastX = -1;
    let lastY = -1;
    let lastTarget: EventTarget | null = null;

    const checkHover = () => {
      rafId = 0;
      const nextActive = new Set<Element>();
      if (isNearScrollbarEdge(document.documentElement, lastX, lastY)) {
        nextActive.add(document.documentElement);
      }
      let node = lastTarget instanceof Element ? lastTarget : null;
      while (node && node !== document.documentElement) {
        if (isNearScrollbarEdge(node, lastX, lastY)) {
          nextActive.add(node);
        }
        node = node.parentElement;
      }
      for (const el of nextActive) {
        edgeActive.add(el);
        el.setAttribute('data-scrolling', '1');
        const prev = timers.get(el);
        if (prev) {
          window.clearTimeout(prev);
          timers.delete(el);
        }
      }
      for (const el of Array.from(edgeActive)) {
        if (!nextActive.has(el)) {
          edgeActive.delete(el);
          scheduleHide(el, 600);
        }
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      lastX = event.clientX;
      lastY = event.clientY;
      lastTarget = event.target;
      if (!rafId) rafId = window.requestAnimationFrame(checkHover);
    };

    const onPointerDown = () => {
      pointerDown = true;
    };

    const onPointerUp = () => {
      pointerDown = false;
    };

    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  return null;
}

export function AppFeedbackRoot() {
  return (
    <>
      <Toaster position="top-center" />
      <ConfirmDialogHost />
      <LegacyNoticeToastBridge />
      <GlobalAutoHideScrollbars />
    </>
  );
}
