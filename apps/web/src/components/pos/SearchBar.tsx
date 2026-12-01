import React, { useState, useEffect, useRef } from 'react';
import { SearchIcon, XIcon } from '../common/Icons';

interface SearchBarProps {
  onSearchChange: (query: string) => void;
}

export const SearchBar: React.FC<SearchBarProps> = ({ onSearchChange }) => {
  const [inputValue, setInputValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 1. Debounce 50ms as required by docs/DESIGN_SYSTEM.md (Zero-Latency Local Search)
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      onSearchChange(inputValue);
    }, 50);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [inputValue, onSearchChange]);

  // 2. Global shortcut '/' to focus search bar & 'Esc' to clear
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName.toLowerCase();
      const isInputActive =
        activeTag === 'input' ||
        activeTag === 'textarea' ||
        activeTag === 'select' ||
        (document.activeElement as HTMLElement)?.isContentEditable;

      if (e.key === '/' && !isInputActive) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      } else if (e.key === 'Escape' && document.activeElement === inputRef.current) {
        setInputValue('');
        inputRef.current?.blur();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="flex w-full items-center gap-3">
      {/* Search Input Container */}
      <div className="relative flex-grow">
        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-stone-500">
          <SearchIcon className="h-4 w-4" />
        </div>

        <input
          ref={inputRef}
          data-testid="pos-search-input"
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Cari menu"
          className="h-10 w-full rounded-lg border border-stone-300 bg-white pl-9 pr-12 text-sm text-stone-900 placeholder:text-stone-400 shadow-xs transition-[border-color] duration-150 ease-unslop"
        />

        {/* Clear or Shortcut badge */}
        <div className="absolute inset-y-0 right-0 flex items-center pr-2">
          {inputValue ? (
            <button
              type="button"
              onClick={() => {
                setInputValue('');
                inputRef.current?.focus();
              }}
              aria-label="Hapus pencarian"
              className="flex h-7 w-7 items-center justify-center rounded-md text-stone-500 hover:bg-stone-100 hover:text-stone-900"
            >
              <XIcon className="h-4 w-4" />
            </button>
          ) : (
            <kbd className="hidden sm:inline-flex items-center rounded border border-stone-200 bg-[#FAF8F4] px-1.5 py-0.5 text-[11px] font-mono text-stone-500">
              /
            </kbd>
          )}
        </div>
      </div>
    </div>
  );
};
