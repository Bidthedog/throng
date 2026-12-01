import { useEffect, useState, type ComponentType, type ReactElement } from 'react';
import { cogRect } from '../common/expand-from.js';
import { Modal } from '../common/modal.js';
import '../about/about.css';

/**
 * 082 FR-170 — About throng as the shared modal inside the main window, under native Wayland, where a separate window
 * cannot be kept above throng. It blocks the rest of the app while it is open; Esc, the ✕ or Close returns. The
 * content is the About window's own (`AboutContent`), so the two show the same. Elsewhere About keeps its app-modal window.
 *
 * 082 T365: the content's chunk loads when the host mounts, and the modal is drawn only once it has. Opened before it
 * arrived (the first time in a session, on a slow disk), the modal used to draw its frame with no body, a small empty box
 * in the middle of the window, until the chunk landed.
 */
type Content = ComponentType<{ onClose: () => void }>;
let loading: Promise<Content> | null = null;
const loadContent = (): Promise<Content> => (loading ??= import('./about-app.js').then((m) => m.AboutContent as Content));

export function AboutPanelHost(): ReactElement | null {
  const [open, setOpen] = useState(false);
  const [Content, setContent] = useState<Content | null>(null);
  // About expands from the cog, however it was opened (082 FR-176): captured when main asks, as the cog is then in place.
  const [origin, setOrigin] = useState<DOMRect | null>(null);
  useEffect(
    () =>
      window.throng?.onAboutPanel?.(() => {
        setOrigin(cogRect());
        setOpen(true);
      }),
    [],
  );
  useEffect(() => {
    let live = true;
    void loadContent().then((c) => {
      if (live) setContent(() => c);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!open || Content === null) return null;
  const close = (): void => setOpen(false);
  return (
    <Modal scope="app" origin={origin} title="About — throng" testId="about-modal" className="about-modal" onDismiss={close}>
      <div className="about-root about-root--modal" data-testid="about-window">
        <Content onClose={close} />
      </div>
    </Modal>
  );
}
