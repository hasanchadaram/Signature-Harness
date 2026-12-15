import {
  type DependencyList,
  type RefObject,
  type TouchEvent as ReactTouchEvent,
  type WheelEvent as ReactWheelEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

const REPIN_THRESHOLD_PX = 24;

export interface UseAutoScrollOptions {
  resetKey?: string | null;
  followDeps: DependencyList;
}

export interface UseAutoScrollResult {
  scrollRef: RefObject<HTMLDivElement | null>;
  isPinned: boolean;
  scrollToBottom: () => void;
  onScroll: () => void;
  onWheel: (event: ReactWheelEvent<HTMLDivElement>) => void;
  onTouchStart: (event: ReactTouchEvent<HTMLDivElement>) => void;
  onTouchMove: (event: ReactTouchEvent<HTMLDivElement>) => void;
}

function canScrollableAncestorConsumeUp(
  target: EventTarget | null,
  boundary: HTMLElement | null,
): boolean {
  if (!boundary) return false;
  let node: HTMLElement | null =
    target instanceof HTMLElement
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;

  while (node && node !== boundary) {
    const overflowY = window.getComputedStyle(node).overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      node.scrollHeight > node.clientHeight &&
      node.scrollTop > 0
    ) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * Manages chat thread bottom-pinning without fighting user upward scroll gestures.
 * Unpins immediately on upward wheel, touch drag, or upward scroll delta, and re-pins
 * only when scrolling back near the bottom or explicitly jumping to bottom.
 */
export function useAutoScroll({
  resetKey,
  followDeps,
}: UseAutoScrollOptions): UseAutoScrollResult {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isPinnedRef = useRef(true);
  const [isPinned, setIsPinnedState] = useState(true);
  const lastScrollTopRef = useRef(0);
  const programmaticScrollRef = useRef(false);
  const scrollRafRef = useRef<number | null>(null);
  const programmaticResetRafRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  const setPinned = useCallback((next: boolean) => {
    if (isPinnedRef.current !== next) {
      isPinnedRef.current = next;
      setIsPinnedState(next);
    }
  }, []);

  const cancelPendingScroll = useCallback(() => {
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  }, []);

  const performScrollToBottom = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    const targetTop = Math.max(0, container.scrollHeight - container.clientHeight);
    if (targetTop - container.scrollTop <= 1) {
      lastScrollTopRef.current = container.scrollTop;
      return;
    }
    programmaticScrollRef.current = true;
    container.scrollTop = container.scrollHeight;
    lastScrollTopRef.current = container.scrollTop;
    if (programmaticResetRafRef.current !== null) {
      cancelAnimationFrame(programmaticResetRafRef.current);
    }
    programmaticResetRafRef.current = requestAnimationFrame(() => {
      programmaticResetRafRef.current = null;
      programmaticScrollRef.current = false;
    });
  }, []);

  const onWheel = useCallback(
    (event: ReactWheelEvent<HTMLDivElement>) => {
      if (event.deltaY >= 0) return;
      const el = scrollRef.current;
      if (!el) return;
      if (canScrollableAncestorConsumeUp(event.target, el)) return;
      if (el.scrollTop > 0 || el.scrollHeight > el.clientHeight) {
        cancelPendingScroll();
        setPinned(false);
      }
    },
    [cancelPendingScroll, setPinned],
  );

  const onTouchStart = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = event.touches[0]?.clientY ?? null;
  }, []);

  const onTouchMove = useCallback(
    (event: ReactTouchEvent<HTMLDivElement>) => {
      if (touchStartYRef.current === null || !event.touches[0]) return;
      const currentY = event.touches[0].clientY;
      const dy = currentY - touchStartYRef.current;
      touchStartYRef.current = currentY;
      if (dy <= 4) return;
      const el = scrollRef.current;
      if (!el) return;
      if (canScrollableAncestorConsumeUp(event.target, el)) return;
      if (el.scrollTop > 0 || el.scrollHeight > el.clientHeight) {
        cancelPendingScroll();
        setPinned(false);
      }
    },
    [cancelPendingScroll, setPinned],
  );

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const currentTop = el.scrollTop;
    const distanceFromBottom = el.scrollHeight - currentTop - el.clientHeight;
    const movedUp = currentTop < lastScrollTopRef.current - 1;
    const movedDown = currentTop > lastScrollTopRef.current + 1;
    lastScrollTopRef.current = currentTop;

    // Detect upward user scroll before checking programmaticScrollRef so user
    // gestures win even if an rAF reset hasn't fired yet.
    if (movedUp && distanceFromBottom > 2) {
      programmaticScrollRef.current = false;
      cancelPendingScroll();
      setPinned(false);
      return;
    }

    if (programmaticScrollRef.current) {
      programmaticScrollRef.current = false;
      return;
    }

    if (
      !isPinnedRef.current &&
      ((movedDown && distanceFromBottom <= REPIN_THRESHOLD_PX) || distanceFromBottom <= 2)
    ) {
      setPinned(true);
    }
  }, [cancelPendingScroll, setPinned]);

  const scrollToBottom = useCallback(() => {
    cancelPendingScroll();
    setPinned(true);
    performScrollToBottom();
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (!isPinnedRef.current) return;
      performScrollToBottom();
    });
  }, [cancelPendingScroll, performScrollToBottom, setPinned]);

  useEffect(() => {
    cancelPendingScroll();
    if (programmaticResetRafRef.current !== null) {
      cancelAnimationFrame(programmaticResetRafRef.current);
      programmaticResetRafRef.current = null;
    }
    programmaticScrollRef.current = false;
    lastScrollTopRef.current = 0;
    setPinned(true);
  }, [resetKey, cancelPendingScroll, setPinned]);

  useEffect(() => {
    if (!isPinnedRef.current) return;
    cancelPendingScroll();
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (!isPinnedRef.current) return;
      performScrollToBottom();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, followDeps);

  useEffect(() => {
    return () => {
      cancelPendingScroll();
      if (programmaticResetRafRef.current !== null) {
        cancelAnimationFrame(programmaticResetRafRef.current);
      }
    };
  }, [cancelPendingScroll]);

  return {
    scrollRef,
    isPinned,
    scrollToBottom,
    onScroll,
    onWheel,
    onTouchStart,
    onTouchMove,
  };
}
