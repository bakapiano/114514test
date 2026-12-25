import * as React from "react";
import { Input, Textarea } from "./input";

export interface BufferedInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> {
  value: string;
  /** Identity key of the item being edited (e.g. song key or slide id). Flushes pending edits on change. */
  syncKey: string;
  onCommit: (nextValue: string) => void;
  debounceMs?: number;
}

export const BufferedInput = React.memo(function BufferedInput({
  value,
  syncKey,
  onCommit,
  debounceMs = 120,
  onBlur,
  onCompositionStart,
  onCompositionEnd,
  ...rest
}: BufferedInputProps) {
  const [localValue, setLocalValue] = React.useState(value);
  const composingRef = React.useRef(false);
  const timerRef = React.useRef<number | null>(null);
  const dirtyRef = React.useRef(false);
  const latestValRef = React.useRef(value);
  const lastSyncKeyRef = React.useRef(syncKey);
  const onCommitRef = React.useRef(onCommit);
  onCommitRef.current = onCommit;

  const flush = React.useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (dirtyRef.current) {
      dirtyRef.current = false;
      onCommitRef.current(latestValRef.current);
    }
  }, []);

  // When switching to a different song/slide, flush previous item first, then sync to new item's value
  React.useEffect(() => {
    if (lastSyncKeyRef.current !== syncKey) {
      flush();
      lastSyncKeyRef.current = syncKey;
      latestValRef.current = value;
      setLocalValue(value);
    } else if (!dirtyRef.current && value !== latestValRef.current) {
      latestValRef.current = value;
      setLocalValue(value);
    }
  }, [syncKey, value, flush]);

  React.useEffect(() => flush, [flush]);

  const scheduleCommit = React.useCallback(
    (next: string) => {
      latestValRef.current = next;
      dirtyRef.current = true;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (dirtyRef.current) {
          dirtyRef.current = false;
          onCommitRef.current(latestValRef.current);
        }
      }, debounceMs);
    },
    [debounceMs],
  );

  return (
    <Input
      {...rest}
      value={localValue}
      onCompositionStart={(e) => {
        composingRef.current = true;
        onCompositionStart?.(e);
      }}
      onCompositionEnd={(e) => {
        composingRef.current = false;
        const next = e.currentTarget.value;
        setLocalValue(next);
        scheduleCommit(next);
        onCompositionEnd?.(e);
      }}
      onChange={(e) => {
        const next = e.target.value;
        setLocalValue(next);
        latestValRef.current = next;
        if (!composingRef.current) {
          scheduleCommit(next);
        }
      }}
      onBlur={(e) => {
        flush();
        onBlur?.(e);
      }}
    />
  );
});

export interface BufferedTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> {
  value: string;
  syncKey: string;
  onCommit: (nextValue: string) => void;
  onLocalLengthChange?: (len: number) => void;
  debounceMs?: number;
}

export const BufferedTextarea = React.memo(function BufferedTextarea({
  value,
  syncKey,
  onCommit,
  onLocalLengthChange,
  debounceMs = 120,
  onBlur,
  onCompositionStart,
  onCompositionEnd,
  ...rest
}: BufferedTextareaProps) {
  const [localValue, setLocalValue] = React.useState(value);
  const composingRef = React.useRef(false);
  const timerRef = React.useRef<number | null>(null);
  const dirtyRef = React.useRef(false);
  const latestValRef = React.useRef(value);
  const lastSyncKeyRef = React.useRef(syncKey);
  const onCommitRef = React.useRef(onCommit);
  onCommitRef.current = onCommit;

  const flush = React.useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (dirtyRef.current) {
      dirtyRef.current = false;
      onCommitRef.current(latestValRef.current);
    }
  }, []);

  React.useEffect(() => {
    if (lastSyncKeyRef.current !== syncKey) {
      flush();
      lastSyncKeyRef.current = syncKey;
      latestValRef.current = value;
      setLocalValue(value);
      onLocalLengthChange?.(value.length);
    } else if (!dirtyRef.current && value !== latestValRef.current) {
      latestValRef.current = value;
      setLocalValue(value);
      onLocalLengthChange?.(value.length);
    }
  }, [syncKey, value, flush, onLocalLengthChange]);

  React.useEffect(() => flush, [flush]);

  const scheduleCommit = React.useCallback(
    (next: string) => {
      latestValRef.current = next;
      dirtyRef.current = true;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (dirtyRef.current) {
          dirtyRef.current = false;
          onCommitRef.current(latestValRef.current);
        }
      }, debounceMs);
    },
    [debounceMs],
  );

  return (
    <Textarea
      {...rest}
      value={localValue}
      onCompositionStart={(e) => {
        composingRef.current = true;
        onCompositionStart?.(e);
      }}
      onCompositionEnd={(e) => {
        composingRef.current = false;
        const next = e.currentTarget.value;
        setLocalValue(next);
        onLocalLengthChange?.(next.length);
        scheduleCommit(next);
        onCompositionEnd?.(e);
      }}
      onChange={(e) => {
        const next = e.target.value;
        setLocalValue(next);
        latestValRef.current = next;
        onLocalLengthChange?.(next.length);
        if (!composingRef.current) {
          scheduleCommit(next);
        }
      }}
      onBlur={(e) => {
        flush();
        onBlur?.(e);
      }}
    />
  );
});

export const BufferedCommentField = React.memo(function BufferedCommentField({
  syncKey,
  value,
  onCommit,
}: {
  syncKey: string;
  value: string;
  onCommit: (nextValue: string) => void;
}) {
  const [charCount, setCharCount] = React.useState(value.length);

  React.useEffect(() => {
    setCharCount(value.length);
  }, [syncKey]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
        <span>文本框内容</span>
        <span className="font-mono">{charCount} 字</span>
      </div>
      <BufferedTextarea
        syncKey={syncKey}
        value={value}
        placeholder="请输入文本"
        onLocalLengthChange={setCharCount}
        onCommit={onCommit}
      />
    </div>
  );
});
