import { useEffect, useRef } from 'react';
import type React from 'react';

function isPointerOutsideRect(e: React.PointerEvent<HTMLDialogElement>, rect: DOMRect): boolean {
  return (
    e.clientX < rect.left ||
    e.clientX > rect.right ||
    e.clientY < rect.top ||
    e.clientY > rect.bottom
  );
}

/**
 * Shared native <dialog> modal hook handling showModal(), Escape cancellation guard,
 * and pointerdown+pointerup outside bounds dismissal fallback (modern-web-guidance: dialog).
 */
export function useModalDialog(
  isOpen: boolean,
  onClose: () => void,
  isBusy = false
) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (typeof dialog.showModal === 'function' && !dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open && typeof dialog.close === 'function') {
      dialog.close();
    }
  }, [isOpen]);

  const requestClose = () => {
    if (isBusy) return;
    const dialog = dialogRef.current;
    if (dialog?.open && typeof dialog.close === 'function') {
      dialog.close();
    }
    onClose();
  };

  const dialogProps = {
    ref: dialogRef,
    onCancel: (e: React.SyntheticEvent<HTMLDialogElement>) => {
      if (isBusy) {
        e.preventDefault();
        return;
      }
      onClose();
    },
    onClose: () => {
      if (!isBusy) onClose();
    },
    onPointerDown: (e: React.PointerEvent<HTMLDialogElement>) => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      pressedOutsideRef.current = isPointerOutsideRect(e, dialog.getBoundingClientRect());
    },
    onPointerUp: (e: React.PointerEvent<HTMLDialogElement>) => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const releasedOutside = isPointerOutsideRect(e, dialog.getBoundingClientRect());
      if (pressedOutsideRef.current && releasedOutside && !isBusy) {
        requestClose();
      }
      pressedOutsideRef.current = false;
    },
    closedby: isBusy ? 'none' : 'any',
  } as React.DialogHTMLAttributes<HTMLDialogElement> & { closedby?: string };

  return {
    dialogRef,
    dialogProps,
    requestClose,
  };
}
