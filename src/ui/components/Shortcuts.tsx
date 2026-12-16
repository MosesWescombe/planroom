import { useEffect, useState } from 'react';
import { SHORTCUTS_KEY, shortcutGroups, typing } from '../keys';
import { useSendKey } from '../sendKey';
import { useSelector } from '../store';
import { dialogOpen, Modal } from './Modal';

/** Every shortcut that works on this kind of page, grouped by where it works: in the dialog and in Settings. */
export function ShortcutList({ headingLevel = 3 }: { headingLevel?: 2 | 3 }) {
    const kind = useSelector((view) => view.kind);
    const sendKey = useSendKey();
    const Heading = headingLevel === 2 ? 'h2' : 'h3';
    return (
        <div className="shortcut-list">
            {shortcutGroups(sendKey)
                .filter((group) => !group.kinds || group.kinds.includes(kind))
                .map((group) => (
                    <section key={group.title} aria-label={group.title}>
                        <Heading className="eyebrow">{group.title}</Heading>
                        <dl>
                            {group.shortcuts.map((shortcut) => (
                                <div key={shortcut.does} className="shortcut-row">
                                    <dt>
                                        {shortcut.keys.map((key) => (
                                            <kbd key={key}>{key}</kbd>
                                        ))}
                                    </dt>
                                    <dd>{shortcut.does}</dd>
                                </div>
                            ))}
                        </dl>
                    </section>
                ))}
        </div>
    );
}

/** The Keyboard shortcuts dialog, opened by `?` anywhere outside a field or another dialog. */
export function ShortcutsDialog() {
    const [open, setOpen] = useState(false);
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== SHORTCUTS_KEY || event.ctrlKey || event.metaKey || event.altKey) return;
            if (typing(event.target) || dialogOpen()) return;
            event.preventDefault();
            setOpen(true);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
    if (!open) return null;
    return (
        <Modal label="Keyboard shortcuts" onClose={() => setOpen(false)} className="dialog">
            <h2 className="dialog-title">Keyboard shortcuts</h2>
            <ShortcutList />
        </Modal>
    );
}
