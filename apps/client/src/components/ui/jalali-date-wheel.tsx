'use client';

import { useEffect, useMemo, useRef } from 'react';
import { cn } from '@/lib/cn';
import {
  clampJalaliDate,
  getBirthYearRange,
  getDaysInJalaliMonth,
  JALALI_MONTH_NAMES,
  type JalaliDate,
} from '@/lib/jalali';

const ITEM_HEIGHT_PX = 40;
const VISIBLE_PADDING_ROWS = 2;

interface WheelColumnProps<T extends number> {
  label: string;
  options: Array<{ value: T; text: string }>;
  selectedValue: T;
  onSelect: (value: T) => void;
}

function WheelColumn<T extends number>({
  label,
  options,
  selectedValue,
  onSelect,
}: WheelColumnProps<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<number | null>(null);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === selectedValue),
  );

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) {
      return;
    }

    const targetTop = selectedIndex * ITEM_HEIGHT_PX;
    if (Math.abs(container.scrollTop - targetTop) > 1) {
      container.scrollTop = targetTop;
    }
  }, [selectedIndex]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  function commitScroll() {
    const container = scrollRef.current;
    if (!container) {
      return;
    }

    const rawIndex = Math.round(container.scrollTop / ITEM_HEIGHT_PX);
    const clampedIndex = Math.min(options.length - 1, Math.max(0, rawIndex));
    const chosen = options[clampedIndex];
    if (chosen && chosen.value !== selectedValue) {
      onSelect(chosen.value);
    }
  }

  function handleScroll() {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }

    debounceRef.current = window.setTimeout(commitScroll, 80);
  }

  return (
    <div
      ref={scrollRef}
      role="listbox"
      aria-label={label}
      onScroll={handleScroll}
      className="h-[var(--spacing-wheel-height)] flex-1 snap-y snap-mandatory overflow-y-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <div aria-hidden="true" style={{ height: ITEM_HEIGHT_PX * VISIBLE_PADDING_ROWS }} />

      {options.map((option, index) => {
        const distance = Math.abs(index - selectedIndex);
        const isSelected = distance === 0;

        return (
          <button
            key={option.value}
            type="button"
            role="option"
            aria-selected={isSelected}
            onClick={() => onSelect(option.value)}
            className={cn(
              'flex h-[var(--spacing-wheel-item)] w-full snap-center items-center justify-center text-sm leading-5 transition-colors outline-none',
              isSelected
                ? 'font-semibold text-foreground'
                : distance === 1
                  ? 'text-muted-foreground/60'
                  : 'text-muted-foreground/30',
            )}
          >
            {option.text}
          </button>
        );
      })}

      <div aria-hidden="true" style={{ height: ITEM_HEIGHT_PX * VISIBLE_PADDING_ROWS }} />
    </div>
  );
}

export interface JalaliDateWheelProps {
  value: JalaliDate;
  onChange: (date: JalaliDate) => void;
  /** Pin reference date (used by deterministic visual fixtures). */
  referenceDate?: Date;
  className?: string;
}

export function JalaliDateWheel({
  value,
  onChange,
  referenceDate,
  className,
}: JalaliDateWheelProps) {
  const yearOptions = useMemo(() => {
    const { years } = getBirthYearRange(referenceDate);
    return years.map((year) => ({ value: year, text: String(year) }));
  }, [referenceDate]);

  const monthOptions = useMemo(
    () => JALALI_MONTH_NAMES.map((name, idx) => ({ value: idx + 1, text: name })),
    [],
  );

  const dayOptions = useMemo(() => {
    const count = getDaysInJalaliMonth(value.year, value.month);
    return Array.from({ length: count }, (_, idx) => ({
      value: idx + 1,
      text: String(idx + 1),
    }));
  }, [value.year, value.month]);

  function update(partial: Partial<JalaliDate>) {
    onChange(clampJalaliDate({ ...value, ...partial }));
  }

  return (
    <div
      className={cn(
        'relative flex h-[var(--spacing-wheel-height)] w-full items-center select-none',
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1/2 h-[var(--spacing-wheel-item)] -translate-y-1/2 rounded-xl bg-muted"
      />

      <div className="relative z-10 flex w-full items-center">
        <WheelColumn
          label="سال تولد"
          options={yearOptions}
          selectedValue={value.year}
          onSelect={(year) => update({ year })}
        />
        <WheelColumn
          label="ماه تولد"
          options={monthOptions}
          selectedValue={value.month}
          onSelect={(month) => update({ month })}
        />
        <WheelColumn
          label="روز تولد"
          options={dayOptions}
          selectedValue={value.day}
          onSelect={(day) => update({ day })}
        />
      </div>
    </div>
  );
}
