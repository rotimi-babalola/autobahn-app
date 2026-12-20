export interface TabKeyDownEvent {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

/**
 * Computes the next WAI-ARIA tablist index for horizontal arrow/Home/End navigation.
 * Returns null when modifier keys are pressed or the key is unhandled.
 */
export function getNextTabIndex(
  event: TabKeyDownEvent,
  currentIndex: number,
  tabCount: number,
): number | null {
  if (tabCount <= 0 || event.altKey || event.ctrlKey || event.metaKey) {
    return null;
  }

  switch (event.key) {
    case "ArrowRight":
      return (currentIndex + 1) % tabCount;
    case "ArrowLeft":
      return (currentIndex - 1 + tabCount) % tabCount;
    case "Home":
      return 0;
    case "End":
      return tabCount - 1;
    default:
      return null;
  }
}
