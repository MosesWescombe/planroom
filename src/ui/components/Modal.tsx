import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './icons';

const FOCUSABLE =
    'button:not([disabled]), [href], input:not([disabled]), select, textarea, [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/** Open dialogs, innermost last: only it handles Escape and Tab, so a block's full screen closes alone. */
const openDialogs: object[] = [];

/** Whether any dialog is open, so a page-level key handler (a drawer's Escape) leaves the key to it. */
export function dialogOpen(): boolean {
    return openDialogs.length > 0;
}

/**
 * A dialog over the page: Escape, the backdrop and the close button close it, Tab stays inside it, and focus returns
 * to where it was when it closes. Dialogs nest; keys go to the innermost. It renders into the body, so no stacking
 * context it is opened from (a slide's view transition, say) can put the side panel over it.
 *
 * Focus starts on the first element marked `data-autofocus`, else the first focusable one (the close button).
 * `confirmClose` guards every way out but the dialog's own buttons: return false to keep it open, as when it holds
 * unsent text the user chose to keep.
 */
export function Modal({
    label,
    onClose,
    confirmClose,
    children,
    className = ''
}: {
    label: string;
    onClose: () => void;
    confirmClose?: () => boolean;
    children: ReactNode;
    className?: string;
}) {
    const dialog = useRef<HTMLDivElement>(null);
    // The latest callbacks, so a parent passing new functions each render does not re-run the focus setup.
    const close = useRef(onClose);
    close.current = onClose;
    const guard = useRef(confirmClose);
    guard.current = confirmClose;
    const dismiss = useRef(() => {
        if (guard.current?.() ?? true) close.current();
    });
    // A layout effect, so a closed dialog leaves the stack in the same commit: React defers passive cleanups.
    useLayoutEffect(() => {
        const token = {};
        openDialogs.push(token);
        const previous = document.activeElement as HTMLElement | null;
        const first =
            dialog.current?.querySelector<HTMLElement>('[data-autofocus]') ??
            dialog.current?.querySelector<HTMLElement>(FOCUSABLE);
        (first ?? dialog.current)?.focus();
        const onKey = (event: KeyboardEvent) => {
            if (openDialogs[openDialogs.length - 1] !== token) return;
            if (event.key === 'Escape') {
                event.stopPropagation();
                dismiss.current();
            }
            if (event.key !== 'Tab' || !dialog.current) return;
            const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
            if (items.length === 0) return;
            const [head, tail] = [items[0]!, items[items.length - 1]!];
            if (event.shiftKey && document.activeElement === head) {
                event.preventDefault();
                tail.focus();
            } else if (!event.shiftKey && document.activeElement === tail) {
                event.preventDefault();
                head.focus();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('keydown', onKey);
            openDialogs.splice(openDialogs.indexOf(token), 1);
            previous?.focus?.();
        };
    }, []);
    return createPortal(
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && dismiss.current()}>
            <div ref={dialog} className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
                <button type="button" className="icon-button modal-close" aria-label="Close" onClick={() => dismiss.current()}>
                    <CloseIcon />
                </button>
                {children}
            </div>
        </div>,
        document.body
    );
}
