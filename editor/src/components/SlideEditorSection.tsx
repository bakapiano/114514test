import * as React from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Music,
  Plus,
  Trash2,
  Type,
} from "lucide-react";
import {
  normalizeSlideBlocks,
  type SlideBgmMode,
  type SlideCardConfig,
  type SlideTextBlock,
} from "@shared-types";
import { BufferedTextarea } from "./ui/buffered-input";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Slider } from "./ui/slider";

const FONT_SIZE_PRESETS = [32, 48, 64, 84] as const;
const TEXT_COLOR_SWATCHES = [
  "#ffffff",
  "#fde047",
  "#38bdf8",
  "#f472b6",
  "#a3e635",
  "#0f172a",
] as const;
const STROKE_WIDTH_PRESETS = [0, 4, 8, 12] as const;

const SLIDE_BGM_OPTIONS: ReadonlyArray<{ value: SlideBgmMode; label: string }> = [
  { value: "auto", label: "自动" },
  { value: "opening", label: "开场" },
  { value: "ending", label: "结尾" },
  { value: "none", label: "静音" },
];

export interface SlideEditorSectionProps {
  slideId: string;
  slide: SlideCardConfig;
  autoResolvedBgm?: "opening" | "ending" | "none";
  onUpdateSlide: (slideId: string, updater: (prev: SlideCardConfig) => SlideCardConfig) => void;
  onDeleteSlide: (slideId: string) => void;
}

export const SlideEditorSection = React.memo(function SlideEditorSection({
  slideId,
  slide,
  autoResolvedBgm,
  onUpdateSlide,
  onDeleteSlide,
}: SlideEditorSectionProps) {
  const blocks = React.useMemo(() => normalizeSlideBlocks(slide), [slide]);

  const updateBlock = React.useCallback(
    (blockIdx: number, patch: Partial<SlideTextBlock>) => {
      onUpdateSlide(slideId, (prev) => {
        const nextBlocks = normalizeSlideBlocks(prev).map((b, i) =>
          i === blockIdx ? { ...b, ...patch } : b,
        );
        const firstLine =
          nextBlocks
            .map((b) =>
              (b.text || "")
                .split(/\r?\n/)
                .map((s) => s.trim())
                .find((s) => s.length > 0),
            )
            .find(Boolean) || "文字卡片";
        return {
          ...prev,
          title: firstLine,
          blocks: nextBlocks,
        };
      });
    },
    [slideId, onUpdateSlide],
  );

  const moveBlock = React.useCallback(
    (blockIdx: number, delta: -1 | 1) => {
      onUpdateSlide(slideId, (prev) => {
        const list = [...normalizeSlideBlocks(prev)];
        const targetIdx = blockIdx + delta;
        if (targetIdx < 0 || targetIdx >= list.length) return prev;
        const [moved] = list.splice(blockIdx, 1);
        list.splice(targetIdx, 0, moved);
        return { ...prev, blocks: list };
      });
    },
    [slideId, onUpdateSlide],
  );

  const deleteBlock = React.useCallback(
    (blockIdx: number) => {
      onUpdateSlide(slideId, (prev) => {
        const list = normalizeSlideBlocks(prev).filter((_, i) => i !== blockIdx);
        return { ...prev, blocks: list };
      });
    },
    [slideId, onUpdateSlide],
  );

  const addBlock = React.useCallback(() => {
    const newId = `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    onUpdateSlide(slideId, (prev) => {
      const list = normalizeSlideBlocks(prev);
      const nextBlock: SlideTextBlock = {
        id: newId,
        text: "新文本框",
        fontSize: 48,
        color: "#ffffff",
        bold: true,
        align: "center",
        strokeColor: "#0f172a",
        strokeWidth: 6,
      };
      return {
        ...prev,
        blocks: [...list, nextBlock],
      };
    });
  }, [slideId, onUpdateSlide]);

  return (
    <div className="space-y-3" data-testid={`inspector-slide-${slideId}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Type className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          文字页设置
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-muted-foreground hover:text-destructive"
          data-testid="slide-delete-btn"
          onClick={() => onDeleteSlide(slideId)}
        >
          <Trash2 className="h-3.5 w-3.5" />
          删除
        </Button>
      </div>

      {/* Duration Control */}
      <div className="space-y-1.5 rounded-lg border border-border bg-secondary/60 px-3 py-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-muted-foreground">时长 (秒)</span>
          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              min={1}
              max={15}
              step={1}
              className="h-6 w-14 px-1.5 text-center font-mono text-[11px]"
              value={slide.durationSec}
              onChange={(e) => {
                const v = Math.max(1, Math.min(15, Number(e.target.value) || 1));
                onUpdateSlide(slideId, (prev) => ({ ...prev, durationSec: v }));
              }}
            />
            <span className="text-muted-foreground">s</span>
          </div>
        </div>
        <Slider
          min={1}
          max={15}
          step={1}
          value={[Math.max(1, Math.min(15, slide.durationSec || 5))]}
          onValueChange={([v]) =>
            onUpdateSlide(slideId, (prev) => ({ ...prev, durationSec: v }))
          }
        />
      </div>

      {/* Background Music Mode Selector */}
      <div
        className="space-y-1.5 rounded-lg border border-border bg-secondary/60 px-3 py-2"
        data-testid="slide-bgm-control"
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
            <Music className="h-3 w-3 shrink-0" />
            背景音乐
          </span>
          {(slide.bgm ?? "auto") === "auto" && autoResolvedBgm && (
            <span className="text-[10.5px] text-muted-foreground">
              当前：{autoResolvedBgm === "ending" ? "结尾" : autoResolvedBgm === "opening" ? "开场" : "静音"}
            </span>
          )}
        </div>
        <div className="grid grid-cols-4 gap-1 rounded-md border border-border bg-background/80 p-0.5">
          {SLIDE_BGM_OPTIONS.map((opt) => {
            const active = (slide.bgm ?? "auto") === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                data-testid={`slide-bgm-${opt.value}`}
                onClick={() =>
                  onUpdateSlide(slideId, (prev) => ({
                    ...prev,
                    bgm: opt.value,
                  }))
                }
                className={`h-7 rounded-[5px] text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Text Blocks List */}
      <div className="space-y-2.5">
        {blocks.map((block, idx) => {
          const isBold = block.bold !== false;
          const align = block.align ?? "center";
          const strokeWidth = block.strokeWidth ?? 0;
          const strokeColor = block.strokeColor || "#0f172a";

          return (
            <div
              key={block.id || idx}
              data-testid={`slide-block-${idx}`}
              className="space-y-2 rounded-lg border border-border bg-secondary/50 p-2.5"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  文本框 #{idx + 1}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveBlock(idx, -1)}
                    className="rounded-[4px] p-1 text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-30 cursor-pointer"
                    title="上移"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === blocks.length - 1}
                    onClick={() => moveBlock(idx, 1)}
                    className="rounded-[4px] p-1 text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-30 cursor-pointer"
                    title="下移"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteBlock(idx)}
                    className="rounded-[4px] p-1 text-muted-foreground hover:bg-background hover:text-destructive cursor-pointer"
                    title="删除文本框"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <BufferedTextarea
                syncKey={`${slideId}_${block.id || idx}`}
                value={block.text}
                className="min-h-[54px]"
                placeholder="输入多行文字..."
                data-testid={`slide-block-textarea-${idx}`}
                onCommit={(v) => updateBlock(idx, { text: v })}
              />

              {/* Font Size + Style Row */}
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1">
                  {FONT_SIZE_PRESETS.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => updateBlock(idx, { fontSize: sz })}
                      className={`rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
                        block.fontSize === sz
                          ? "border-foreground bg-accent text-foreground font-semibold"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                  <Input
                    type="number"
                    min={16}
                    max={160}
                    step={2}
                    className="h-6 w-12 px-1 text-center font-mono text-[10px]"
                    value={block.fontSize}
                    onChange={(e) => {
                      const v = Math.max(16, Math.min(160, Number(e.target.value) || 48));
                      updateBlock(idx, { fontSize: v });
                    }}
                  />
                </div>

                <div className="flex items-center gap-1">
                  {/* Bold Toggle */}
                  <button
                    type="button"
                    data-testid={`slide-block-bold-${idx}`}
                    onClick={() => updateBlock(idx, { bold: !isBold })}
                    className={`flex h-6 w-6 items-center justify-center rounded-[4px] border transition-colors cursor-pointer ${
                      isBold
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                    }`}
                    title="加粗"
                  >
                    <Bold className="h-3 w-3" />
                  </button>

                  {/* Alignment Segmented Toggle */}
                  <div className="inline-flex rounded-[4px] border border-border bg-background p-0.5">
                    {(
                      [
                        ["left", AlignLeft, "左对齐"],
                        ["center", AlignCenter, "居中"],
                        ["right", AlignRight, "右对齐"],
                      ] as const
                    ).map(([mode, Icon, title]) => (
                      <button
                        key={mode}
                        type="button"
                        data-testid={`slide-block-align-${mode}-${idx}`}
                        onClick={() => updateBlock(idx, { align: mode })}
                        className={`flex h-5 w-5 items-center justify-center rounded-[3px] transition-colors cursor-pointer ${
                          align === mode
                            ? "bg-accent text-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                        title={title}
                      >
                        <Icon className="h-3 w-3" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Color Swatches + Stroke Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-1">
                  <span className="text-[10px] text-muted-foreground">颜色</span>
                  {TEXT_COLOR_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => updateBlock(idx, { color: hex })}
                      className={`h-4 w-4 rounded-[3px] border cursor-pointer ${
                        block.color.toLowerCase() === hex
                          ? "ring-2 ring-sky-500 border-transparent"
                          : "border-border"
                      }`}
                      style={{ backgroundColor: hex }}
                      title={hex}
                    />
                  ))}
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(block.color) ? block.color : "#ffffff"}
                    onChange={(e) => updateBlock(idx, { color: e.target.value })}
                    className="h-4 w-5 cursor-pointer rounded-[3px] border border-border bg-transparent p-0"
                    title="自定义文字颜色"
                  />
                </div>

                <div className="flex items-center gap-1">
                  <span className="text-[10px] text-muted-foreground">描边</span>
                  {STROKE_WIDTH_PRESETS.map((sw) => (
                    <button
                      key={sw}
                      type="button"
                      data-testid={`slide-block-stroke-${sw}-${idx}`}
                      onClick={() =>
                        updateBlock(idx, {
                          strokeWidth: sw,
                          strokeColor: sw > 0 ? strokeColor : block.strokeColor,
                        })
                      }
                      className={`rounded-[4px] border px-1 py-0.5 font-mono text-[10px] leading-none transition-colors cursor-pointer ${
                        strokeWidth === sw
                          ? "border-foreground bg-accent text-foreground font-semibold"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {sw === 0 ? "无" : sw}
                    </button>
                  ))}
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(strokeColor) ? strokeColor : "#0f172a"}
                    onChange={(e) =>
                      updateBlock(idx, {
                        strokeColor: e.target.value,
                        strokeWidth: strokeWidth > 0 ? strokeWidth : 6,
                      })
                    }
                    className="h-4 w-5 cursor-pointer rounded-[3px] border border-border bg-transparent p-0"
                    title="描边颜色"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Button
        variant="outline"
        size="sm"
        className="w-full"
        data-testid="slide-add-block-btn"
        onClick={addBlock}
      >
        <Plus className="h-3.5 w-3.5" />
        添加文本框
      </Button>
    </div>
  );
});
