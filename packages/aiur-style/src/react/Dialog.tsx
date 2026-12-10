import { useEffect, useRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';

export type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  footer?: ReactNode;
} & Omit<ComponentPropsWithoutRef<'dialog'>, 'open' | 'title'>;

/** Native modal dialog: showModal() provides focus trapping, Escape and the backdrop. */
export function Dialog({ open, onClose, title, footer, className, children, ...props }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog {...props} ref={ref} className={['aiur-dialog', className].filter(Boolean).join(' ')}
    aria-labelledby={props.id ? `${props.id}-title` : undefined} onClose={onClose}>
    <header className="aiur-dialog__header">
      <h2 className="aiur-dialog__title" id={props.id ? `${props.id}-title` : undefined}>{title}</h2>
      <button type="button" className="aiur-button aiur-button--ghost aiur-button--icon aiur-button--sm" aria-label="Close" onClick={onClose}>×</button>
    </header>
    <div className="aiur-dialog__body">{children}</div>
    {footer && <footer className="aiur-dialog__footer">{footer}</footer>}
  </dialog>;
}
