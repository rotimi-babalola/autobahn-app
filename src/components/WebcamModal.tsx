"use client";

import { memo, useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/i18n/provider";
import type { AutobahnItem } from "@/modules/autobahn-feed/types";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "[tabindex]:not([tabindex='-1'])",
  "[contenteditable='true']",
].join(", ");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      !element.hasAttribute("disabled") &&
      element.getAttribute("aria-hidden") !== "true" &&
      element.tabIndex >= 0 &&
      element.closest("[hidden], [inert]") === null,
  );
}

function sanitizeHttpUrl(rawUrl: string | undefined): string | null {
  if (typeof rawUrl !== "string") {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.hostname.length === 0 ||
      parsed.username !== "" ||
      parsed.password !== ""
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface WebcamModalProps {
  readonly webcam: AutobahnItem | null;
  readonly onClose: () => void;
}

export const WebcamModal = memo(function WebcamModal({ webcam, onClose }: WebcamModalProps) {
  if (webcam === null) {
    return null;
  }

  return <WebcamModalDialog webcam={webcam} onClose={onClose} />;
});

interface WebcamModalDialogProps {
  readonly webcam: AutobahnItem;
  readonly onClose: () => void;
}

function WebcamModalDialog({ webcam, onClose }: WebcamModalDialogProps) {
  const { t } = useI18n();
  const headingId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const pointerDownInsideDialogRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const roadId = webcam.roadId.trim();
  const title = webcam.title.trim() || t("webcamModal.dialogLabel");
  const subtitle = webcam.subtitle?.trim() ?? "";
  const safeImageUrl = sanitizeHttpUrl(webcam.imageUrl);
  const safeStreamUrl = sanitizeHttpUrl(webcam.streamUrl);
  const imageKey = `${webcam.id}\0${safeImageUrl ?? ""}`;

  const [failedImageKey, setFailedImageKey] = useState<string | null>(null);
  if (failedImageKey !== null && failedImageKey !== imageKey) {
    setFailedImageKey(null);
  }
  const showImage = safeImageUrl !== null && failedImageKey !== imageKey;

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const initialFocusTarget = closeButtonRef.current ?? dialogRef.current;
    initialFocusTarget?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }

      const dialog = dialogRef.current;
      if (!dialog) {
        return;
      }

      const focusable = getFocusableElements(dialog);
      event.preventDefault();

      if (focusable.length === 0) {
        dialog.focus();
        return;
      }

      const activeElement = document.activeElement;
      const currentIndex =
        activeElement instanceof HTMLElement ? focusable.indexOf(activeElement) : -1;

      const nextIndex = event.shiftKey
        ? currentIndex <= 0
          ? focusable.length - 1
          : currentIndex - 1
        : currentIndex < 0 || currentIndex >= focusable.length - 1
          ? 0
          : currentIndex + 1;

      focusable[nextIndex]?.focus();
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (
        previouslyFocused !== null &&
        previouslyFocused !== document.body &&
        previouslyFocused.isConnected
      ) {
        previouslyFocused.focus();
      }
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    const active = document.activeElement;
    if (!(active instanceof HTMLElement && dialog.contains(active))) {
      (closeButtonRef.current ?? dialog).focus();
    }
  }, [webcam.id, safeStreamUrl]);

  return (
    <div
      data-webcam-backdrop="true"
      onMouseDown={(event) => {
        pointerDownInsideDialogRef.current = event.target !== event.currentTarget;
      }}
      onClick={(event) => {
        const wasPointerDownInside = pointerDownInsideDialogRef.current;
        pointerDownInsideDialogRef.current = false;
        if (!wasPointerDownInside && event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-uber-black/60 p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        className="w-full max-w-2xl max-h-[calc(100dvh-2rem)] min-w-0 overflow-y-auto rounded-card border border-surface-pressed bg-canvas p-5 text-ink shadow-card sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span
              data-webcam-road-badge={roadId || undefined}
              className="inline-flex max-w-full items-center gap-1.5 rounded-pill bg-status-webcam-bg px-3 py-1 text-xs font-medium text-status-webcam-text"
            >
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-status-webcam" />
              <span className="truncate">
                {roadId.length > 0
                  ? `${t("webcamModal.roadLabel")} ${roadId}`
                  : t("webcamModal.roadLabel")}
              </span>
            </span>

            <h2
              id={headingId}
              className="font-display mt-2.5 break-words text-lg font-bold leading-6 text-ink"
            >
              {title}
            </h2>

            {subtitle.length > 0 ? (
              <p className="mt-1 break-words text-sm leading-5 text-ink-body">
                <span className="font-medium text-ink">{t("webcamModal.locationLabel")}: </span>
                {subtitle}
              </p>
            ) : null}
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-pill border border-surface-pressed bg-surface-soft px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-surface-pressed"
          >
            {t("webcamModal.close")}
          </button>
        </div>

        <div className="mt-4">
          {showImage ? (
            <div className="overflow-hidden rounded-card-sm border border-surface-pressed bg-surface-subtle">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={imageKey}
                src={safeImageUrl}
                alt={t("webcamModal.snapshotAlt", { title })}
                onError={() => setFailedImageKey(imageKey)}
                className="block max-h-[60dvh] w-full object-contain"
              />
            </div>
          ) : (
            <div
              data-webcam-fallback="true"
              className="flex min-h-[200px] items-center justify-center rounded-card-sm border border-surface-pressed bg-surface-soft px-6 py-10 text-center"
            >
              <p className="max-w-md break-words text-sm leading-5 text-ink-body">
                {t("webcamModal.imageUnavailable")}
              </p>
            </div>
          )}
        </div>
        {safeStreamUrl !== null ? (
          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
            <a
              href={safeStreamUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center justify-center rounded-pill bg-uber-black px-5 py-2.5 text-sm font-medium text-canvas transition-colors hover:bg-uber-black-elevated"
            >
              {t("webcamModal.openStream")}
            </a>
          </div>
        ) : null}
      </div>
    </div>
  );
}
