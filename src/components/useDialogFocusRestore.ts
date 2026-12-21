"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";

interface DialogFocusLifecycle {
  openKey: string | null;
  previousFocus: HTMLElement | null;
  restoreOnClose: boolean;
}

function isDisabledElement(element: HTMLElement): boolean {
  if (element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true") {
    return true;
  }
  try {
    if (typeof element.matches === "function" && element.matches(":disabled")) {
      return true;
    }
  } catch {
    // Ignore unsupported selector errors in non-standard DOM environments
  }
  const disabledFieldset = element.closest("fieldset[disabled]");
  if (disabledFieldset === null) {
    return false;
  }
  const firstLegend = disabledFieldset.querySelector(":scope > legend");
  return firstLegend === null || !firstLegend.contains(element);
}

function tryFocusElement(element: HTMLElement | null): boolean {
  if (
    element === null ||
    !element.isConnected ||
    element === document.body ||
    element === document.documentElement ||
    element.closest("[hidden], [inert]") !== null ||
    isDisabledElement(element)
  ) {
    return false;
  }

  if (typeof element.checkVisibility === "function" && !element.checkVisibility()) {
    return false;
  }

  element.focus();
  return document.activeElement === element;
}

export interface UseDialogFocusRestoreOptions {
  readonly selectionKey: string | null;
  readonly onClose: () => void;
  readonly fallbackFocusContainerRef?: RefObject<HTMLElement | null>;
}

/**
 * Moves keyboard focus into a non-modal details dialog on open/switch and restores focus
 * to the originating trigger (or a visible fallback control) when dismissed.
 */
export function useDialogFocusRestore({
  selectionKey,
  onClose,
  fallbackFocusContainerRef,
}: UseDialogFocusRestoreOptions) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const lifecycleRef = useRef<DialogFocusLifecycle>({
    openKey: null,
    previousFocus: null,
    restoreOnClose: false,
  });

  const dismissAndRestoreFocus = useCallback(() => {
    lifecycleRef.current.restoreOnClose = true;
    onClose();
  }, [onClose]);

  useEffect(() => {
    const lifecycle = lifecycleRef.current;

    if (selectionKey !== null) {
      const activeElement = document.activeElement;
      const externalTrigger =
        activeElement instanceof HTMLElement &&
        activeElement !== document.body &&
        activeElement !== document.documentElement &&
        !dialogRef.current?.contains(activeElement)
          ? activeElement
          : null;

      if (externalTrigger !== null) {
        lifecycle.previousFocus = externalTrigger;
      } else if (lifecycle.openKey === null) {
        lifecycle.previousFocus = null;
      }

      lifecycle.openKey = selectionKey;
      dialogRef.current?.focus();
      return;
    }

    if (lifecycle.openKey === null) {
      return;
    }

    lifecycle.openKey = null;
    const shouldRestoreFocus =
      lifecycle.restoreOnClose ||
      document.activeElement === document.body ||
      document.activeElement === null;
    lifecycle.restoreOnClose = false;

    const targetToRestore = lifecycle.previousFocus;
    lifecycle.previousFocus = null;

    if (shouldRestoreFocus && !tryFocusElement(targetToRestore)) {
      const fallbackElement =
        fallbackFocusContainerRef?.current?.querySelector<HTMLElement>("button") ?? null;
      tryFocusElement(fallbackElement);
    }
  }, [selectionKey, fallbackFocusContainerRef]);

  const isOpen = selectionKey !== null;

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      if (dialogRef.current?.closest("[inert]") !== null) {
        return;
      }
      dismissAndRestoreFocus();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, dismissAndRestoreFocus]);

  return {
    dialogRef,
    dismissAndRestoreFocus,
  };
}
