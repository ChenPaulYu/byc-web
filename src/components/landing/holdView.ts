/**
 * Pressing something that can be dragged must hold the view still, from the first touch until the
 * finger is gone. A gesture only starts a few pixels later, and never reports its end when the
 * browser cancels it, so the press itself is watched. Used by WindowBlind.tsx and RoomToys.tsx.
 */
import type { ThreeEvent } from '@react-three/fiber';

interface Grip {
  onDragChange: (dragging: boolean) => void;
  /** Someone's hand arrives. */
  reach?: () => void;
  /** The hand is gone, however it went. */
  letGo: () => void;
}

export function holdView(handlers: { onPointerDown?: (event: unknown) => void }, { onDragChange, reach, letGo }: Grip) {
  return {
    ...handlers,
    onPointerDown: (event: ThreeEvent<PointerEvent>) => {
      reach?.();
      if (event.button === 0) {
        onDragChange(true);
        const { pointerId } = event;
        const release = (up: PointerEvent) => {
          if (up.pointerId !== pointerId) return;
          window.removeEventListener('pointerup', release);
          window.removeEventListener('pointercancel', release);
          onDragChange(false);
          letGo();
        };
        window.addEventListener('pointerup', release);
        window.addEventListener('pointercancel', release);
      }
      handlers.onPointerDown?.(event);
    },
  };
}
