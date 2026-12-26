import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Button } from "./ui/button";

type Placement = "top" | "bottom" | "left" | "right";

export type TourStepId = "playlist" | "stage" | "clip-track" | "inspector" | "export";

interface TourStep {
  id: TourStepId;
  selectors: string[];
  title: string;
  desktopDescription: string;
  mobileDescription: string;
  desktopPlacement: Placement;
  mobilePlacement: Placement;
  padPx: number;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: "playlist",
    selectors: ['[data-tour="timeline"]', '[data-tour="mobile-playlist"]'],
    title: "播放列表",
    desktopDescription:
      "左侧播放列表切换曲目、拖拽调整出场顺序，随时插入文字页（开场 / 过场 / 结尾）。",
    mobileDescription:
      "底部支持左右滑动切歌，点右侧「播放列表」可查看全曲目、拖拽排序或插入文字页。",
    desktopPlacement: "right",
    mobilePlacement: "top",
    padPx: 4,
  },
  {
    id: "stage",
    selectors: ['[data-tour="stage-preview"]'],
    title: "实时 16:9 画布预览",
    desktopDescription:
      "点击播放实时预览谱面与打击音效（支持空格暂停、方向键切歌），所见即最终导出画面。",
    mobileDescription:
      "点击播放即可在手机上秒开预览谱面与打击音效，所见即最终导出画面。",
    desktopPlacement: "bottom",
    mobilePlacement: "bottom",
    padPx: 4,
  },
  {
    id: "clip-track",
    selectors: ['[data-tour="clip-track"]'],
    title: "音轨裁剪区",
    desktopDescription:
      "拖动高亮音轨片段可直接定位高潮起点与时长，点击「自动裁剪」一键锁定高密段落。",
    mobileDescription:
      "拖动或点击高亮音轨区可直接截取高潮片段，下方也可通过 -5 / -1 / +1 / +5 按钮精确微调起点与时长。",
    desktopPlacement: "top",
    mobilePlacement: "bottom",
    padPx: 4,
  },
  {
    id: "inspector",
    selectors: ['[data-tour="inspector"]', '[data-tour="mobile-inspector"]'],
    title: "皮肤外观与评语编辑",
    desktopDescription:
      "右侧面板可切换 3 套官方风格皮肤、调整单曲参数，写下心得体会实时上屏。",
    mobileDescription:
      "下方设置面板可更换 3 套官方皮肤、调整参数，并编写实时上屏的心得评语。",
    desktopPlacement: "left",
    mobilePlacement: "top",
    padPx: 4,
  },
  {
    id: "export",
    selectors: ['[data-tour="export-btn"]'],
    title: "导出成品视频",
    desktopDescription:
      "全部调好后点这里导出，支持电脑本地硬编加速、云端渲染或 GitHub 渲染。",
    mobileDescription:
      "手机上直接点这里选「云端渲染」，免配置约 2 分钟即可下载成品 MP4。",
    desktopPlacement: "bottom",
    mobilePlacement: "bottom",
    padPx: 6,
  },
];

interface BoxRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function findVisibleTarget(selectors: string[]): HTMLElement | null {
  for (const sel of selectors) {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return el;
    }
  }
  return null;
}

function findScrollableAncestor(el: HTMLElement): HTMLElement | null {
  let cur = el.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = window.getComputedStyle(cur);
    const oy = style.overflowY;
    if ((oy === "auto" || oy === "scroll") && cur.scrollHeight > cur.clientHeight + 2) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

function computeSpotlightRect(el: HTMLElement, step: TourStep): BoxRect {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isMobile = vw < 1024;
  const raw = el.getBoundingClientRect();

  let top = raw.top;
  let left = raw.left;
  let right = raw.right;
  let bottom = raw.bottom;

  // Clip tall elements inside their scrollable ancestor so the ring never spills over headers or bottom dock
  const scrollParent = findScrollableAncestor(el);
  if (scrollParent) {
    const sr = scrollParent.getBoundingClientRect();
    top = Math.max(top, sr.top);
    bottom = Math.min(bottom, sr.bottom);
    left = Math.max(left, sr.left);
    right = Math.min(right, sr.right);
  }

  // Apply gentle padding while staying safely inside the viewport frame
  const pad = step.padPx;
  const edge = 4;
  top = Math.max(edge, top - pad);
  left = Math.max(edge, left - pad);
  right = Math.min(vw - edge, right + pad);
  bottom = Math.min(vh - edge, bottom + pad);

  // On mobile, cap very tall sections (like inspector waterfall) so the popover always has clean room
  if (isMobile && step.id === "inspector") {
    const maxMobileSpotH = Math.max(180, Math.round(vh * 0.42));
    if (bottom - top > maxMobileSpotH) {
      bottom = top + maxMobileSpotH;
    }
  }

  return {
    top: Math.round(top),
    left: Math.round(left),
    width: Math.max(32, Math.round(right - left)),
    height: Math.max(32, Math.round(bottom - top)),
  };
}

function computePopoverPosition(
  spot: BoxRect | null,
  popW: number,
  popH: number,
  step: TourStep,
): { left: number; top: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 12;
  const gap = 14;
  const isMobile = vw < 1024;

  const clampX = (x: number) => Math.max(margin, Math.min(vw - popW - margin, Math.round(x)));
  const clampY = (y: number) => Math.max(margin, Math.min(vh - popH - margin, Math.round(y)));

  if (!spot) {
    return {
      left: clampX((vw - popW) / 2),
      top: clampY((vh - popH) / 2),
    };
  }

  const preferred = isMobile ? step.mobilePlacement : step.desktopPlacement;
  const order: Placement[] = isMobile
    ? Array.from(new Set<Placement>([preferred, "bottom", "top"]))
    : Array.from(new Set<Placement>([preferred, "bottom", "top", "right", "left"]));

  const spotRight = spot.left + spot.width;
  const spotBottom = spot.top + spot.height;
  const spotCx = spot.left + spot.width / 2;
  const spotCy = spot.top + spot.height / 2;

  for (const dir of order) {
    let rawLeft = 0;
    let rawTop = 0;
    let fits = false;

    if (dir === "bottom") {
      rawLeft = clampX(spotCx - popW / 2);
      rawTop = spotBottom + gap;
      fits = rawTop + popH <= vh - margin;
    } else if (dir === "top") {
      rawLeft = clampX(spotCx - popW / 2);
      rawTop = spot.top - gap - popH;
      fits = rawTop >= margin;
    } else if (dir === "right") {
      rawLeft = spotRight + gap;
      rawTop = clampY(spotCy - popH / 2);
      fits = rawLeft + popW <= vw - margin;
    } else if (dir === "left") {
      rawLeft = spot.left - gap - popW;
      rawTop = clampY(spotCy - popH / 2);
      fits = rawLeft >= margin;
    }

    if (fits) {
      return { left: clampX(rawLeft), top: clampY(rawTop) };
    }
  }

  // Fallback: place in the side with more vertical room, strictly clamped inside the viewport
  const spaceAbove = spot.top - margin;
  const spaceBelow = vh - margin - spotBottom;
  if (spaceBelow >= spaceAbove) {
    return {
      left: clampX(spotCx - popW / 2),
      top: clampY(vh - margin - popH),
    };
  }
  return {
    left: clampX(spotCx - popW / 2),
    top: clampY(margin),
  };
}

export function OnboardingTour({
  open,
  onEnterStep,
  onClose,
}: {
  open: boolean;
  onEnterStep?: (stepId: TourStepId, stepIndex: number) => void;
  onClose: (reason: "completed" | "skipped") => void;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [spotRect, setSpotRect] = useState<BoxRect | null>(null);
  const [viewportW, setViewportW] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 1440,
  );
  const [popSize, setPopSize] = useState<{ width: number; height: number }>({
    width: 320,
    height: 196,
  });
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const onEnterStepRef = useRef(onEnterStep);
  onEnterStepRef.current = onEnterStep;

  const step = TOUR_STEPS[stepIndex] ?? TOUR_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;
  const isMobile = viewportW < 1024;
  const description = isMobile ? step.mobileDescription : step.desktopDescription;

  // Reset to step 0 each time the tour opens
  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open]);

  const measureCurrentStep = useCallback(() => {
    if (!open) return;
    setViewportW(window.innerWidth);
    const el = findVisibleTarget(step.selectors);
    if (!el) {
      setSpotRect(null);
      return;
    }
    setSpotRect(computeSpotlightRect(el, step));
  }, [open, step]);

  // Notify host (e.g. switch away from text slide so clip-track exists), scroll into view, and measure
  useEffect(() => {
    if (!open) return;
    onEnterStepRef.current?.(step.id, stepIndex);

    const scrollAndMeasure = () => {
      const el = findVisibleTarget(step.selectors);
      if (el) {
        const scrollParent = findScrollableAncestor(el);
        if (scrollParent) {
          const vw = window.innerWidth;
          if (vw < 1024 && step.id === "inspector") {
            el.scrollIntoView({ behavior: "smooth", block: "start" });
          } else if (vw < 1024 && (step.id === "stage" || step.id === "clip-track")) {
            scrollParent.scrollTo({ top: 0, behavior: "smooth" });
          } else {
            el.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        }
      }
      measureCurrentStep();
    };

    scrollAndMeasure();
    const rafId = window.requestAnimationFrame(scrollAndMeasure);
    const t1 = window.setTimeout(scrollAndMeasure, 160);
    const t2 = window.setTimeout(measureCurrentStep, 380);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [open, step, stepIndex, measureCurrentStep]);

  // Keep spotlight & popover aligned on window resize, scroll, or layout resize
  useEffect(() => {
    if (!open) return;
    const onUpdate = () => measureCurrentStep();
    window.addEventListener("resize", onUpdate);
    window.addEventListener("scroll", onUpdate, true);

    const el = findVisibleTarget(step.selectors);
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(onUpdate);
      ro.observe(el);
    }

    return () => {
      window.removeEventListener("resize", onUpdate);
      window.removeEventListener("scroll", onUpdate, true);
      ro?.disconnect();
    };
  }, [open, step, measureCurrentStep]);

  // Measure actual popover size for exact viewport clamping
  useLayoutEffect(() => {
    if (!open || !popoverRef.current) return;
    const rect = popoverRef.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setPopSize((prev) =>
        Math.abs(prev.width - rect.width) > 1 || Math.abs(prev.height - rect.height) > 1
          ? { width: Math.round(rect.width), height: Math.round(rect.height) }
          : prev,
      );
    }
  }, [open, stepIndex, spotRect, description]);

  const handleNext = useCallback(() => {
    if (isLast) {
      onClose("completed");
    } else {
      setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
    }
  }, [isLast, onClose]);

  const handlePrev = useCallback(() => {
    setStepIndex((i) => Math.max(0, i - 1));
  }, []);

  // Keyboard navigation: ArrowLeft, ArrowRight, Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose("skipped");
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (stepIndex > 0) handlePrev();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, stepIndex, handleNext, handlePrev, onClose]);

  if (!open) return null;

  const maxPopW = Math.min(340, Math.max(260, viewportW - 24));
  const effPopW = Math.min(maxPopW, popSize.width || maxPopW);
  const effPopH = popSize.height || 196;
  const pos = computePopoverPosition(spotRect, effPopW, effPopH, step);

  return (
    <div
      data-testid="onboarding-tour-overlay"
      className="fixed inset-0 z-[100] select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`功能引导 ${stepIndex + 1} / ${TOUR_STEPS.length}: ${step.title}`}
    >
      {/* Click-blocking transparent layer (backdrop darkening comes from spotlight box-shadow) */}
      <div
        className="fixed inset-0"
        onClick={(e) => e.stopPropagation()}
        style={spotRect ? undefined : { backgroundColor: "rgba(9, 9, 11, 0.62)" }}
      />

      {/* Animated Spotlight Cutout + Soft Ring */}
      {spotRect && (
        <div
          data-testid="onboarding-tour-spotlight"
          className="pointer-events-none fixed rounded-xl border-2 border-sky-400/90"
          style={{
            top: spotRect.top,
            left: spotRect.left,
            width: spotRect.width,
            height: spotRect.height,
            boxShadow:
              "0 0 0 9999px rgba(9, 9, 11, 0.62), 0 0 0 4px rgba(56, 189, 248, 0.22)",
            transition:
              "top 260ms cubic-bezier(0.22, 1, 0.36, 1), left 260ms cubic-bezier(0.22, 1, 0.36, 1), width 260ms cubic-bezier(0.22, 1, 0.36, 1), height 260ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />
      )}

      {/* Viewport-Clamped Popover Card */}
      <div
        ref={popoverRef}
        data-testid="onboarding-tour-popover"
        data-tour-step={step.id}
        className="fixed z-[101] rounded-xl border border-zinc-200 bg-white p-4 text-zinc-950 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
        style={{
          width: maxPopW,
          left: 0,
          top: 0,
          transform: `translate3d(${pos.left}px, ${pos.top}px, 0)`,
          transition: "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        {/* Header: Step Counter + Dots + Skip */}
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              data-testid="tour-step-counter"
              className="rounded-md border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
            >
              {stepIndex + 1} / {TOUR_STEPS.length}
            </span>
            <div className="flex items-center gap-1" aria-hidden="true">
              {TOUR_STEPS.map((s, idx) => (
                <span
                  key={s.id}
                  className={`h-1.5 rounded-full transition-all duration-200 ${
                    idx === stepIndex
                      ? "w-4 bg-zinc-900 dark:bg-zinc-100"
                      : idx < stepIndex
                        ? "w-1.5 bg-zinc-400 dark:bg-zinc-600"
                        : "w-1.5 bg-zinc-200 dark:bg-zinc-800"
                  }`}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            data-testid="tour-skip-btn"
            onClick={() => onClose("skipped")}
            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
          >
            <span>跳过</span>
            <X className="h-3 w-3" />
          </button>
        </div>

        {/* Body */}
        <h3 className="text-sm font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          {step.title}
        </h3>
        <p
          data-testid="tour-step-desc"
          className="mt-1.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400"
        >
          {description}
        </p>

        {/* Footer Actions */}
        <div className="mt-4 flex items-center justify-between gap-2">
          <div>
            {!isFirst && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="tour-prev-btn"
                onClick={handlePrev}
                className="h-8 px-2.5 text-xs"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>上一步</span>
              </Button>
            )}
          </div>

          <Button
            type="button"
            variant="default"
            size="sm"
            data-testid={isLast ? "tour-finish-btn" : "tour-next-btn"}
            onClick={handleNext}
            className="h-8 px-3 text-xs"
          >
            <span>{isLast ? "完成" : "下一步"}</span>
            {!isLast && <ChevronRight className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>
    </div>
  );
}
