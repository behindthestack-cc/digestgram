import React from 'react';
import { ChevronDown, Info, Loader2 } from 'lucide-react';
import { SectionTitle } from './SectionTitle';
import { formatNumber, formatUsd } from '../shared/format';
import type { Direction } from '../shared/textDirection';

export { SectionTitle };

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

/** Lets a model id wrap after a slash instead of breaking mid-word. */
export const breakableId = (id: string): string => id.replace(/\//g, '/\u200B');

// ---------------------------------------------------------------- formatting

export { formatNumber, formatUsd };

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

/** The day of a post, such as "Dec 7, 2026". `unix` is in seconds. */
export function formatDay(unix: number): string {
  return new Date(unix * 1000).toLocaleDateString('en-US', { dateStyle: 'medium' });
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const diff = Math.round((Date.now() - then) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (!ms) return '—';
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 100) / 10;
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

// ---------------------------------------------------------------- primitives

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  loading?: boolean;
  icon?: React.ReactNode;
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  icon,
  children,
  className,
  disabled,
  ...rest
}: ButtonProps) {
  const base =
    'inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer [&>svg]:shrink-0';
  const sizes = size === 'sm' ? 'px-2.5 py-1.5 text-[13px]' : 'px-3.5 py-2 text-sm';
  const variants: Record<string, string> = {
    primary: 'bg-accent text-white hover:bg-[#9d3923]',
    secondary: 'bg-card border border-rule text-ink hover:bg-[#f3f0e9]',
    ghost: 'text-muted hover:text-ink hover:bg-[#f3f0e9]',
    danger: 'bg-bad-soft text-bad border border-[#eccbc7] hover:bg-[#f4dad7]',
  };
  return (
    <button
      className={cx(base, sizes, variants[variant], className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cx('rounded-lg border border-rule bg-card', className)}>{children}</div>;
}

export function CardHeader({
  title,
  subtitle,
  action,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

/**
 * A small "i" that explains a setting. Opens on hover, on focus and on a tap; Escape, or going
 * elsewhere, closes it.
 */
export function InfoTip({ text, label }: { text: string; label?: string }) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  return (
    <span className="relative inline-flex align-middle">
      {/* A span: in a Field's label a <button> would be the control the label names, and the input would have no name. */}
      <span
        role="button"
        tabIndex={0}
        aria-label={label ? `About ${label}` : 'More information'}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault(); // The label would pass the click on to its input, and the text would close at once.
          setOpen(true);
        }}
        // Only of a mouse: a browser ends a tap by "leaving" too, which would close what the tap opened.
        onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(true)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
        className="cursor-pointer rounded-full p-0.5 text-muted transition-colors hover:text-accent focus:text-accent focus:outline-none"
      >
        <Info className="h-3.5 w-3.5" />
      </span>
      {open ? (
        <span
          role="tooltip"
          id={id}
          className="pointer-events-none absolute top-full left-0 z-30 mt-1.5 w-max max-w-[min(15rem,calc(100vw-2rem))] rounded-md bg-ink px-2.5 py-2 text-[12px] leading-relaxed font-normal text-white shadow-lg"
        >
          {text}
        </span>
      ) : null}
    </span>
  );
}

export function Field({
  label,
  hint,
  info,
  children,
  required,
}: {
  label: string;
  hint?: React.ReactNode;
  /** Short explanation shown behind an "i" next to the label. */
  info?: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink">
        {label}
        {required ? <span className="text-accent">*</span> : null}
        {info ? <InfoTip text={info} label={label} /> : null}
      </span>
      {children}
      {hint ? <span className="mt-1.5 block text-[12.5px] leading-relaxed text-muted">{hint}</span> : null}
    </label>
  );
}

const inputBase =
  'w-full rounded-md border border-rule bg-card px-3 py-2 text-sm text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent-soft disabled:bg-[#f5f3ee]';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cx(inputBase, className)} {...props} />,
);
Input.displayName = 'Input';

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(inputBase, 'min-h-[92px] resize-y leading-relaxed', className)} {...props} />;
}

/**
 * A text field that is as high as its text. A hidden copy of the text in the same grid cell gives
 * the height, so that no script measures anything.
 */
export function GrowingTextarea({ className, value, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  return (
    <span className="grid min-w-0 flex-1">
      <span aria-hidden className={cx(inputBase, 'invisible whitespace-pre-wrap [grid-area:1/1] [overflow-wrap:anywhere]')}>
        {value}{' '}
      </span>
      <textarea {...props} value={value} rows={1} className={cx(inputBase, 'resize-none overflow-hidden [grid-area:1/1]', className)} />
    </span>
  );
}

export function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  // The native arrow sits flush against the value and differs per platform; draw our own.
  return (
    <span className={cx('relative block', className)}>
      <select className={cx(inputBase, 'cursor-pointer appearance-none pr-9')} {...props}>
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-muted" />
    </span>
  );
}

type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'accent';

const toneClass: Record<Tone, string> = {
  neutral: 'bg-[#f3f0e9] text-muted',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  accent: 'bg-accent-soft text-accent',
};

export function Pill({
  tone = 'neutral',
  children,
  className,
  wrap,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
  /** Allow long text to wrap instead of pushing the layout wider. */
  wrap?: boolean;
}) {
  return (
    <span
      className={cx(
        'inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium',
        wrap ? 'break-words whitespace-normal' : 'whitespace-nowrap',
        toneClass[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * A run of short items joined by a styled separator, flowing as one paragraph. Long items
 * break like normal text instead of sitting in a pill that grows with the label.
 */
export function InlineList({
  items,
  dirOf,
  separator = '//',
  className,
}: {
  items: string[];
  /** The direction of an item that a model wrote. */
  dirOf?: (item: string) => Direction;
  separator?: string;
  className?: string;
}) {
  return (
    <p className={cx('text-[13px] leading-relaxed text-ink/90', className)}>
      {items.map((item, i) => (
        <React.Fragment key={`${item}-${i}`}>
          {i > 0 ? (
            <span aria-hidden className="mx-1.5 select-none font-mono text-[11.5px] tracking-tight text-accent/40">
              {separator}
            </span>
          ) : null}
          <bdi dir={dirOf?.(item)}>{item}</bdi>
        </React.Fragment>
      ))}
    </p>
  );
}

export function Callout({
  tone = 'neutral',
  title,
  children,
}: {
  tone?: Tone;
  title?: React.ReactNode;
  children: React.ReactNode;
}) {
  const border: Record<Tone, string> = {
    neutral: 'border-rule bg-[#f7f5ef]',
    ok: 'border-[#cfe3d8] bg-ok-soft',
    warn: 'border-[#ead9b8] bg-warn-soft',
    bad: 'border-[#eccbc7] bg-bad-soft',
    accent: 'border-[#edd3cb] bg-accent-soft',
  };
  return (
    <div className={cx('rounded-md border px-4 py-3 text-[13px] leading-relaxed', border[tone])}>
      {title ? <p className="mb-1 font-semibold text-ink">{title}</p> : null}
      <div className="text-ink/90">{children}</div>
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-4 w-4 animate-spin text-muted', className)} />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-rule px-6 py-14 text-center">
      {icon ? <div className="mb-3 text-muted">{icon}</div> : null}
      <p className="text-[15px] font-medium text-ink">{title}</p>
      {description ? <p className="mt-1 max-w-md text-[13px] text-muted">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-2 text-[13px]">
      {steps.map((step, i) => {
        const state = i < current ? 'done' : i === current ? 'active' : 'todo';
        return (
          <li key={step} className="flex items-center gap-2">
            <span
              className={cx(
                'flex h-6 w-6 items-center justify-center rounded-full border text-[11.5px] font-semibold',
                state === 'done' && 'border-ok bg-ok-soft text-ok',
                state === 'active' && 'border-accent bg-accent text-white',
                state === 'todo' && 'border-rule text-muted',
              )}
            >
              {i + 1}
            </span>
            <span className={cx(state === 'active' ? 'font-medium text-ink' : 'text-muted')}>{step}</span>
            {i < steps.length - 1 ? <span className="mx-1 h-px w-6 bg-rule" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11.5px] font-medium tracking-wide text-muted uppercase">{label}</p>
      <p className="mt-1 text-[19px] font-semibold text-ink tabular-nums">{value}</p>
      {hint ? <p className="mt-0.5 text-[12px] text-muted">{hint}</p> : null}
    </div>
  );
}
