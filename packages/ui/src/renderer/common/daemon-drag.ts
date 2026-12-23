import { PointerSensor, type PointerSensorProps } from '@dnd-kit/core';
import { refuseWhileDaemonDown } from './daemon-link.js';

/** Marks the window's root while a refused drag is still held; `theme.css` keys the not-allowed cursor on it. */
const DRAG_REFUSED_ATTR = 'data-drag-refused';

/**
 * The pointer sensor for every drag whose drop the daemon has to keep: a tab, a panel, a project, a category, a
 * sub-workspace. While the daemon cannot be reached the drag never starts, so no row, ghost or drop zone appears; the
 * daemon status says why, and the pointer is the not-allowed cursor until the button is let go. A press that does not
 * travel far enough to be a drag is an ordinary click, and refuses nothing.
 */
export class DaemonPointerSensor extends PointerSensor {
  constructor(props: PointerSensorProps) {
    const release = (): void => document.documentElement.removeAttribute(DRAG_REFUSED_ATTR);
    super({
      ...props,
      onStart: (coordinates) => {
        if (refuseWhileDaemonDown()) document.documentElement.setAttribute(DRAG_REFUSED_ATTR, '');
        else props.onStart(coordinates);
      },
      onEnd: () => {
        release();
        props.onEnd();
      },
      onCancel: () => {
        release();
        props.onCancel();
      },
    });
  }
}
