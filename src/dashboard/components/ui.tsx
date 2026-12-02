import {
  cloneElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { navigate } from '../lib/router';
import { copyText } from '../lib/clipboard';
import { dismissToast, toast, useConfirmState, useToasts, confirmState } from '../lib/feedback';
import { useIsMobile } from '../lib/hooks';
import { AlertIcon, CheckIcon, CopyIcon, XIcon } from './glyphs';

// ---------- overlays share a stack, so Escape and focus go to the topmost one only

const stack: string[] = [];
let locks = 0;

function useOverlay(open: boolean, onClose: () => void, panel: React.RefObject<HTMLElement>, lockScroll = true) {
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    stack.push(id);
    const before = document.activeElement as HTMLElement | null;
    if (lockScroll && locks++ === 0) {
      const gap = window.innerWidth - document.documentElement.clientWidth;
      document.body.style.overflow = 'hidden';
      if (gap > 0) document.body.style.paddingRight = `${gap}px`;
    }
    // Focus the first autofocus field, else the panel itself.
    requestAnimationFrame(() => {
      const el = panel.current;
      if (!el || el.contains(document.activeElement)) return;
      (el.querySelector<HTMLElement>('[autofocus],[data-autofocus]') ?? el).focus({ preventScroll: true });
    });
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      } else if (e.key === 'Tab' && panel.current) {
        // Keep Tab inside the overlay.
        const f = [...panel.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(
          (x) => x.offsetParent !== null,
        );
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(id), 1);
      if (lockScroll && --locks === 0) {
        document.body.style.overflow = '';
        document.body.style.paddingRight = '';
      }
      before?.focus?.({ preventScroll: true });
    };
  }, [open, id, panel, lockScroll]);
}

/** A dialog: centered on desktop, a bottom sheet on phones. */
export function Modal({
  open,
  onClose,
  children,
  width = 'sm:max-w-2xl',
  title,
  subtitle,
  actions,
  footer,
  padded = true,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  width?: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Buttons shown in the header next to Close. */
  actions?: ReactNode;
  footer?: ReactNode;
  padded?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useOverlay(open, onClose, panel);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-start sm:overflow-y-auto sm:p-6 sm:pt-[8vh]">
      <div className="fixed inset-0 animate-fade-in bg-black/40 backdrop-blur-[2px]" onMouseDown={onClose} aria-hidden="true" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={`relative flex max-h-[92dvh] w-full animate-sheet-up flex-col rounded-t-3xl border border-stone-200/80 bg-white shadow-pop outline-none sm:max-h-none sm:animate-pop-in sm:rounded-2xl ${width}`}
      >
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-stone-200 sm:hidden" aria-hidden="true" />
        {title !== undefined && (
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-stone-100 px-5 py-3.5 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <div className="truncate text-lg font-semibold">{title}</div>
              {subtitle && <div className="mt-0.5 text-sm text-stone-500">{subtitle}</div>}
            </div>
            <div className="-mr-2 flex shrink-0 items-center gap-1">
              {actions}
              <button className="icon-btn" onClick={onClose} aria-label="Close">
                <XIcon />
              </button>
            </div>
          </div>
        )}
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain sm:overflow-visible ${padded ? 'p-5 sm:p-6' : ''} ${footer ? '' : 'pb-safe sm:pb-6'}`}>
          {children}
        </div>
        {footer && <div className="pb-safe flex shrink-0 justify-end gap-2 border-t border-stone-100 px-5 pt-3 sm:px-6 sm:pb-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * A menu anchored to its button on desktop, a bottom sheet on phones.
 * `children` gets `close` so items can dismiss it.
 */
export function Dropdown({
  button,
  children,
  align = 'left',
  title,
  width = 'w-56',
}: {
  button: ReactElement;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  /** Heading of the bottom sheet on phones. */
  title?: string;
  width?: string;
}) {
  const [open, setOpen] = useState(false);
  const mobile = useIsMobile();
  const anchor = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number; maxH: number } | null>(null);
  const close = () => setOpen(false);
  useOverlay(open, close, panel, mobile);

  useLayoutEffect(() => {
    if (!open || mobile) return;
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const top = r.bottom + 6;
      setPos({
        top,
        maxH: window.innerHeight - top - 12,
        ...(align === 'right' ? { right: Math.max(8, window.innerWidth - r.right) } : { left: Math.max(8, Math.min(r.left, window.innerWidth - 240)) }),
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, mobile, align]);

  useEffect(() => {
    if (!open || mobile) return;
    const on = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !anchor.current?.contains(t)) close();
    };
    document.addEventListener('pointerdown', on);
    return () => document.removeEventListener('pointerdown', on);
  }, [open, mobile]);

  // Arrow keys move between items.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  };

  const trigger = cloneElement(button, {
    ref: (el: HTMLElement) => (anchor.current = el),
    onClick: (e: ReactMouseEvent) => {
      button.props.onClick?.(e);
      setOpen((o) => !o);
    },
    'aria-expanded': open,
    'aria-haspopup': 'menu',
  });

  return (
    <>
      {trigger}
      {open &&
        createPortal(
          mobile ? (
            <div className="fixed inset-0 z-50 flex items-end">
              <div className="fixed inset-0 animate-fade-in bg-black/40" onMouseDown={close} aria-hidden="true" />
              <div
                ref={panel}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                tabIndex={-1}
                onKeyDown={onKeyDown}
                className="pb-safe relative max-h-[85dvh] w-full animate-sheet-up overflow-y-auto overscroll-contain rounded-t-3xl bg-white px-2 pt-2 shadow-pop outline-none"
              >
                <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-stone-200" aria-hidden="true" />
                {title && <div className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wider text-stone-400">{title}</div>}
                {children(close)}
              </div>
            </div>
          ) : (
            <div
              ref={panel}
              role="menu"
              tabIndex={-1}
              onKeyDown={onKeyDown}
              style={pos ? { top: pos.top, left: pos.left, right: pos.right, maxHeight: pos.maxH } : { visibility: 'hidden' }}
              className={`card fixed z-50 animate-pop-in overflow-y-auto p-1 shadow-pop outline-none ${width}`}
            >
              {children(close)}
            </div>
          ),
          document.body,
        )}
    </>
  );
}

export function MenuItem({
  active,
  onClick,
  children,
  hint,
  danger,
  href,
}: {
  active?: boolean;
  onClick?: () => void;
  children: ReactNode;
  hint?: ReactNode;
  danger?: boolean;
  href?: string;
}) {
  const cls = `menu-item ${active ? 'menu-item-active' : ''} ${danger ? 'text-red-600 hover:text-red-700' : ''}`;
  const inner = (
    <>
      {children}
      <span className="ml-auto flex items-center gap-2 pl-3">
        {hint && <span className="hidden sm:inline">{hint}</span>}
        {active && <CheckIcon size={16} className="text-stone-500" />}
      </span>
    </>
  );
  if (href)
    return (
      <a
        role="menuitem"
        href={href}
        className={cls}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onClick?.();
          navigate(href);
        }}
      >
        {inner}
      </a>
    );
  return (
    <button role="menuitem" className={cls} onClick={onClick}>
      {inner}
    </button>
  );
}

export const MenuDivider = () => <div className="my-1 border-t border-stone-100" role="separator" />;

/** An in-app link: client-side navigation, but cmd-click still opens a new tab. */
export function Link({ to, className, children, title, ...rest }: { to: string; className?: string; children: ReactNode; title?: string; 'aria-label'?: string }) {
  return (
    <a
      href={to}
      className={className}
      title={title}
      {...rest}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Spinner({ size = 16, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`animate-spin ${className}`} aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".2" strokeWidth="3" fill="none" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function CopyButton({ text, label = 'Copy', className = 'btn', iconOnly = false, onCopied }: { text: string; label?: string; className?: string; iconOnly?: boolean; onCopied?: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      aria-label={iconOnly ? label : undefined}
      title={iconOnly ? label : undefined}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true);
          onCopied?.();
          setTimeout(() => setCopied(false), 1600);
        } else toast('Copy failed. Select the text and copy it by hand.', 'error');
      }}
    >
      {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
      {!iconOnly && (copied ? 'Copied' : label)}
    </button>
  );
}

/** A dark code block with a copy button. */
export function Code({ children, wrap = false }: { children: string; wrap?: boolean }) {
  return (
    <div className="relative">
      <code className={`code ${wrap ? 'whitespace-pre-wrap break-all' : ''}`}>{children}</code>
      <CopyButton
        text={children}
        className="absolute right-2 top-2 inline-flex items-center gap-1.5 rounded-lg bg-[#ffffff1a] px-2 py-1 text-xs font-medium text-[#fff] backdrop-blur transition hover:bg-[#ffffff33]"
      />
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, size = 'md' }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; size?: 'sm' | 'md' }) {
  return (
    <div className="tabs" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          title={o.title}
          className={`tab ${size === 'sm' ? 'px-2 py-0.5 text-xs' : ''} ${value === o.value ? 'tab-active' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      {icon && <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">{icon}</div>}
      <div className="font-medium">{title}</div>
      {children && <div className="mt-1 max-w-sm text-sm text-stone-500">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
      <span className="flex items-center gap-2">
        <AlertIcon size={16} /> {message}
      </span>
      {onRetry && (
        <button className="font-medium underline-offset-2 hover:underline" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Toaster() {
  const items = useToasts();
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`pointer-events-auto flex max-w-md animate-toast-in items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm shadow-pop ${
            t.kind === 'error' ? 'bg-red-600 text-[#fff]' : 'bg-ink text-white'
          }`}
          onClick={() => dismissToast(t.id)}
        >
          {t.kind === 'error' ? <AlertIcon size={16} /> : t.kind === 'success' ? <CheckIcon size={16} /> : null}
          {t.message}
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** Renders the dialog opened by confirmDialog(). Mounted once in App. */
export function ConfirmHost() {
  const s = useConfirmState();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setTyped('');
    setBusy(false);
  }, [s]);
  if (!s) return null;
  const done = (ok: boolean) => {
    s.resolve(ok);
    confirmState.set(null);
  };
  const blocked = !!s.typeToConfirm && typed.trim() !== s.typeToConfirm;
  return (
    <Modal
      open
      onClose={() => done(false)}
      title={s.title}
      width="sm:max-w-md"
      footer={
        <>
          <button className="btn" onClick={() => done(false)}>
            Cancel
          </button>
          <button
            className={s.danger ? 'btn-danger' : 'btn-dark'}
            disabled={blocked || busy}
            data-autofocus={s.typeToConfirm ? undefined : true}
            onClick={() => {
              setBusy(true);
              done(true);
            }}
          >
            {s.confirmLabel ?? 'Confirm'}
          </button>
        </>
      }
    >
      {s.body && <div className="text-sm text-stone-600">{s.body}</div>}
      {s.typeToConfirm && (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!blocked) done(true);
          }}
        >
          <label className="label" htmlFor="confirm-type">
            Type <span className="font-mono text-ink">{s.typeToConfirm}</span> to confirm
          </label>
          <input id="confirm-type" className="input font-mono" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} />
        </form>
      )}
    </Modal>
  );
}
