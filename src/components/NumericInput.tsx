import React, { useState, useRef, useEffect, forwardRef } from 'react';

export interface NumericInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange' | 'value'> {
  value?: string | number | readonly string[];
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
  onValueChange?: (value: string, numericValue: number) => void;
  allowDecimal?: boolean;
  allowNegative?: boolean;
  clearZeroOnFocus?: boolean;
}

function formatExternalValue(val: string | number | readonly string[] | undefined): string {
  if (val === undefined || val === null) return '';
  if (Array.isArray(val)) return val.join('');
  return String(val);
}

function sanitizeNumericString(
  raw: string,
  allowDecimal: boolean,
  allowNegative: boolean
): string {
  // Normalize comma decimal separator (Windows ESP LAA, European locales) to dot
  let normalized = raw.replace(/,/g, '.');

  let isNegative = false;
  if (allowNegative && normalized.startsWith('-')) {
    isNegative = true;
  }

  // Remove any character that isn't a digit or dot (if decimals allowed)
  normalized = normalized.replace(allowDecimal ? /[^0-9.]/g : /[^0-9]/g, '');

  // Keep only the first decimal point
  if (allowDecimal) {
    const firstDot = normalized.indexOf('.');
    if (firstDot !== -1) {
      normalized =
        normalized.slice(0, firstDot + 1) +
        normalized.slice(firstDot + 1).replace(/\./g, '');
    }
  }

  // Strip redundant leading zeros before another digit (e.g., "06" -> "6", "00" -> "0", keep "0." and "0.5")
  normalized = normalized.replace(/^0+(?=\d)/, '');

  return (isNegative ? '-' : '') + normalized;
}

function normalizeOnBlur(val: string): string {
  if (!val || val === '-' || val === '.' || val === '-.') return '';
  let result = val;
  if (result.startsWith('-.')) {
    result = '-0.' + result.slice(2);
  } else if (result.startsWith('.')) {
    result = '0' + result;
  }
  if (result.endsWith('.')) {
    result = result.slice(0, -1);
  }
  if (result === '-0') return '0';
  return result;
}

export const NumericInput = forwardRef<HTMLInputElement, NumericInputProps>(
  (
    {
      value,
      onChange,
      onValueChange,
      onFocus,
      onBlur,
      allowDecimal = true,
      allowNegative = false,
      clearZeroOnFocus = true,
      inputMode,
      min,
      max,
      step: _step,
      ...rest
    },
    forwardedRef
  ) => {
    const internalRef = useRef<HTMLInputElement | null>(null);
    const setRefs = (el: HTMLInputElement | null) => {
      internalRef.current = el;
      if (typeof forwardedRef === 'function') {
        forwardedRef(el);
      } else if (forwardedRef) {
        forwardedRef.current = el;
      }
    };

    const [isFocused, setIsFocused] = useState(false);
    const [draft, setDraft] = useState<string>(() => formatExternalValue(value));

    const externalStr = formatExternalValue(value);

    useEffect(() => {
      if (!isFocused) {
        setDraft(externalStr);
      }
    }, [externalStr, isFocused]);

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
      setIsFocused(true);
      const current = formatExternalValue(value);
      if (
        clearZeroOnFocus &&
        current !== '' &&
        !isNaN(Number(current)) &&
        Number(current) === 0
      ) {
        setDraft('');
      } else {
        setDraft(current);
      }
      onFocus?.(e);
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const inputEl = e.target;
      const raw = inputEl.value;
      const selStart = inputEl.selectionStart;

      const effectiveAllowNegative =
        allowNegative || (min !== undefined && Number(min) < 0);
      const sanitized = sanitizeNumericString(raw, allowDecimal, effectiveAllowNegative);

      setDraft(sanitized);

      if (raw !== sanitized) {
        inputEl.value = sanitized;
        if (selStart !== null) {
          const prefixRaw = raw.slice(0, selStart);
          const prefixSanitized = sanitizeNumericString(
            prefixRaw,
            allowDecimal,
            effectiveAllowNegative
          );
          const nextCursor = prefixSanitized.length;
          requestAnimationFrame(() => {
            if (internalRef.current && document.activeElement === internalRef.current) {
              internalRef.current.setSelectionRange(nextCursor, nextCursor);
            }
          });
        }
      }

      onChange?.(e);
      const num = sanitized === '' || sanitized === '-' || sanitized === '.' || sanitized === '-.'
        ? 0
        : parseFloat(sanitized);
      onValueChange?.(sanitized, isNaN(num) ? 0 : num);
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      setIsFocused(false);
      const normalized = normalizeOnBlur(draft);
      if (normalized !== draft) {
        setDraft(normalized);
        if (internalRef.current) {
          internalRef.current.value = normalized;
          if (onChange) {
            const syntheticEvent = Object.assign({}, e, {
              target: internalRef.current,
              currentTarget: internalRef.current,
            }) as unknown as React.ChangeEvent<HTMLInputElement>;
            onChange(syntheticEvent);
          }
          if (onValueChange) {
            const num = normalized === '' ? 0 : parseFloat(normalized);
            onValueChange(normalized, isNaN(num) ? 0 : num);
          }
        }
      }
      onBlur?.(e);
    };

    const displayValue = isFocused ? draft : externalStr;

    return (
      <input
        {...rest}
        ref={setRefs}
        type="text"
        inputMode={inputMode ?? (allowDecimal ? 'decimal' : 'numeric')}
        value={displayValue}
        onFocus={handleFocus}
        onChange={handleChange}
        onBlur={handleBlur}
      />
    );
  }
);

NumericInput.displayName = 'NumericInput';
export default NumericInput;
