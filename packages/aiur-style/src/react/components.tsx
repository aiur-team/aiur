import type { CSSProperties, ComponentPropsWithoutRef, ReactNode } from 'react';

export type Tone = 'accent' | 'good' | 'attention' | 'blocking' | 'super' | 'faint';
const cx = (...names: Array<string | false | undefined>) => names.filter(Boolean).join(' ');

export type ChipProps = { tone?: Tone; dot?: boolean; wrap?: boolean } & ComponentPropsWithoutRef<'span'>;
export function Chip({ tone, dot, wrap, className, children, ...props }: ChipProps) {
  return <span {...props} className={cx('aiur-chip', tone && `aiur-chip--${tone}`, wrap && 'aiur-chip--wrap', className)}>
    {dot && <span className="aiur-chip__dot" aria-hidden="true" />}{children}
  </span>;
}

export type CardProps = {
  tone?: 'accent' | 'good' | 'attention' | 'blocking';
  eyebrow?: ReactNode; title?: ReactNode; meta?: ReactNode; actions?: ReactNode;
} & Omit<ComponentPropsWithoutRef<'article'>, 'title'>;
export function Card({ tone, eyebrow, title, meta, actions, className, children, ...props }: CardProps) {
  return <article {...props} className={cx('aiur-card', tone && `aiur-card--${tone}`, className)}>
    {(eyebrow || title) && <header className="aiur-card__header">
      {eyebrow && <p className="aiur-card__eyebrow">{eyebrow}</p>}
      {title && <h3 className="aiur-card__title">{title}</h3>}
    </header>}
    {children}
    {meta && <div className="aiur-card__meta">{meta}</div>}
    {actions && <div className="aiur-card__actions">{actions}</div>}
  </article>;
}

export type ReviewOption = { id: string; label: ReactNode; detail?: ReactNode; recommended?: boolean };
export type ReviewCardProps = Omit<CardProps, 'children'> & { question: ReactNode; options: ReviewOption[] };
/** A Command/review card: the question and its options, the recommended one marked. */
export function ReviewCard({ question, options, ...props }: ReviewCardProps) {
  return <Card {...props}>
    <p className="aiur-card__body">{question}</p>
    <ul className="aiur-review__options">
      {options.map(option => <li key={option.id} className="aiur-review__option" data-recommended={option.recommended || undefined}>
        <span className="aiur-review__option-label">{option.label}{option.recommended && <> <Chip tone="super">Recommended</Chip></>}</span>
        {option.detail && <span className="aiur-review__option-detail">{option.detail}</span>}
      </li>)}
    </ul>
  </Card>;
}

export type MeterProps = {
  label: ReactNode;
  /** 0 to 1; null renders the unknown state instead of an empty bar. */
  value: number | null;
  valueText?: string;
  tone?: 'good' | 'attention' | 'blocking';
} & Omit<ComponentPropsWithoutRef<'div'>, 'children'>;
export function Meter({ label, value, valueText, tone, className, style, ...props }: MeterProps) {
  const known = value !== null && Number.isFinite(value);
  const text = valueText ?? (known ? `${Math.round(value * 100)}%` : 'Unknown');
  return <div {...props} className={cx('aiur-meter', tone && `aiur-meter--${tone}`, !known && 'aiur-meter--unknown', className)}
    style={{ ...style, ...(known ? { '--aiur-meter-value': value } : {}) } as CSSProperties}>
    <div className="aiur-meter__label"><span>{label}</span><span>{text}</span></div>
    <div className="aiur-meter__track" role="meter" aria-valuemin={0} aria-valuemax={1}
      aria-valuenow={known ? value : undefined} aria-valuetext={text}>
      <div className="aiur-meter__bar" />
    </div>
  </div>;
}

export type TimelineItem = { id: string; time?: ReactNode; title: ReactNode; body?: ReactNode; tone?: 'accent' | 'good' | 'attention' | 'blocking' };
export function Timeline({ items, className, ...props }: { items: TimelineItem[] } & ComponentPropsWithoutRef<'ol'>) {
  return <ol {...props} className={cx('aiur-timeline', className)}>
    {items.map(item => <li key={item.id} className={cx('aiur-timeline__item', item.tone && `aiur-timeline__item--${item.tone}`)}>
      {item.time && <span className="aiur-timeline__time">{item.time}</span>}
      <span className="aiur-timeline__title">{item.title}</span>
      {item.body && <span className="aiur-timeline__body">{item.body}</span>}
    </li>)}
  </ol>;
}

export type Stage = { id: string; label: ReactNode; state?: 'done' | 'current' | 'blocked' | 'pending' };
export function StageMap({ stages, className, ...props }: { stages: Stage[] } & ComponentPropsWithoutRef<'ol'>) {
  return <ol {...props} className={cx('aiur-stages', className)}>
    {stages.map(stage => <li key={stage.id} className="aiur-stages__stage" data-state={stage.state ?? 'pending'}
      aria-current={stage.state === 'current' ? 'step' : undefined}>{stage.label}</li>)}
  </ol>;
}

export type ChatMessageProps = { role?: 'agent' | 'operator' | 'system'; author?: ReactNode; time?: ReactNode } & ComponentPropsWithoutRef<'li'>;
export function ChatMessage({ role = 'agent', author, time, className, children, ...props }: ChatMessageProps) {
  return <li {...props} className={cx('aiur-chat__message', className)} data-role={role}>
    {(author || time) && <span><span className="aiur-chat__author">{author}</span> <span className="aiur-chat__time">{time}</span></span>}
    <p className="aiur-chat__text">{children}</p>
  </li>;
}

export type ComposerProps = { label: string; actions?: ReactNode } & ComponentPropsWithoutRef<'textarea'>;
export function Composer({ label, actions, className, ...props }: ComposerProps) {
  return <div className={cx('aiur-composer', className)}>
    <textarea {...props} className="aiur-composer__input" aria-label={label} rows={props.rows ?? 1} />
    {actions}
  </div>;
}

export type VoiceOrbProps = { state?: 'idle' | 'listening' | 'speaking' | 'thinking' | 'error'; label: string } & ComponentPropsWithoutRef<'button'>;
export function VoiceOrb({ state = 'idle', label, className, children, ...props }: VoiceOrbProps) {
  return <button type="button" {...props} className={cx('aiur-orb', className)} data-state={state} aria-label={label}
    aria-pressed={state === 'listening' || state === 'speaking'}>{children}</button>;
}

export type FormFieldProps = { label: ReactNode; hint?: ReactNode; error?: ReactNode; htmlFor: string; children: ReactNode } & Omit<ComponentPropsWithoutRef<'div'>, 'children'>;
/** Label, control, hint and error; pass an `aiur-input`, `aiur-select` or `aiur-textarea` control with the same id. */
export function FormField({ label, hint, error, htmlFor, className, children, ...props }: FormFieldProps) {
  return <div {...props} className={cx('aiur-form-field', className)}>
    <label className="aiur-label" htmlFor={htmlFor}>{label}</label>
    {children}
    {hint && <p className="aiur-hint" id={`${htmlFor}-hint`}>{hint}</p>}
    {error && <p className="aiur-error" id={`${htmlFor}-error`} role="alert">{error}</p>}
  </div>;
}

export function EmptyState({ title, children, className, ...props }: { title: ReactNode } & Omit<ComponentPropsWithoutRef<'div'>, 'title'>) {
  return <div {...props} className={cx('aiur-empty', className)}>
    <p className="aiur-empty__title">{title}</p>
    {children && <p className="aiur-empty__body">{children}</p>}
  </div>;
}
