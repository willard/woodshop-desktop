/**
 * A centred dialog over a dimmed backdrop; closes on backdrop click or Escape. It takes the
 * keyboard focus, keeps Tab inside, hands focus back on closing, and is named by its heading.
 */
import {
    useEffect,
    useId,
    useRef,
    useState,
    type KeyboardEvent as ReactKeyboardEvent,
    type ReactNode,
} from 'react';

const TABBABLE =
    'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function Modal({
    onClose,
    children,
    testId,
    className = 'max-w-sm',
}: {
    onClose: () => void;
    children: ReactNode;
    testId?: string;
    className?: string;
}) {
    const panel = useRef<HTMLDivElement>(null);
    const titleId = useId();
    // Read while first rendering: an autoFocus field inside has not taken the focus yet.
    const [opener] = useState(() => document.activeElement as HTMLElement | null);

    useEffect(() => {
        const box = panel.current;
        if (!box) return;
        const heading = box.querySelector('h1, h2, h3');
        if (heading) {
            heading.id ||= titleId;
            box.parentElement?.setAttribute('aria-labelledby', heading.id);
        }
        // A field if there is one, else the dialog itself: never a button that Enter would press.
        if (!box.contains(document.activeElement)) {
            const field = box.querySelector<HTMLElement>(
                'input:not([type="file"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)',
            );
            (field ?? box).focus();
        }
        return () => opener?.focus();
    }, [opener, titleId]);

    const keepTab = (e: ReactKeyboardEvent) => {
        const box = panel.current;
        if (e.key !== 'Tab' || !box) return;
        const stops = [...box.querySelectorAll<HTMLElement>(TABBABLE)];
        const first = stops[0];
        const last = stops[stops.length - 1];
        const at = document.activeElement;
        if (!first || !last) e.preventDefault();
        else if (e.shiftKey && (at === first || at === box)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && at === last) {
            e.preventDefault();
            first.focus();
        }
    };

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            data-testid={testId}
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.target === e.currentTarget && onClose()}
            onKeyDown={keepTab}
        >
            <div
                ref={panel}
                tabIndex={-1}
                className={`bg-surface-1 border-fg/10 max-h-full w-full overflow-y-auto rounded-2xl border p-4 shadow-2xl outline-none ${className}`}
            >
                {children}
            </div>
        </div>
    );
}
