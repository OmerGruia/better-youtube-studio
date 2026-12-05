import React, { useEffect, useRef, useState } from 'react';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Search } from 'lucide-react';

interface ExpandableSearchProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  maxWidth?: number | string;
}

export const ExpandableSearch: React.FC<ExpandableSearchProps> = ({
  value,
  onChange,
  label = 'Search',
  placeholder = 'Search',
  maxWidth = 260,
}) => {
  const [expanded, setExpanded] = useState(value.length > 0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isExpanded = expanded || value.length > 0;

  useEffect(() => {
    if (expanded) {
      containerRef.current?.querySelector('input')?.focus();
    }
  }, [expanded]);

  if (!isExpanded) {
    return (
      <IconButton
        size="sm"
        variant="secondary"
        label={label}
        tooltip={label}
        icon={<Search size={14} strokeWidth={1.75} />}
        onClick={() => setExpanded(true)}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className="bys-search-enter"
      style={{ width: '100%', maxWidth, minWidth: 0 }}
      onFocus={() => setExpanded(true)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (value.length > 0) {
            onChange('');
          } else {
            setExpanded(false);
          }
        }
      }}
      onBlur={(e) => {
        if (containerRef.current?.contains(e.relatedTarget as Node)) {
          return;
        }
        if (value.trim() === '') {
          if (value) onChange('');
          setExpanded(false);
        }
      }}
    >
      <TextInput
        label={label}
        isLabelHidden
        size="sm"
        width="100%"
        hasClear
        startIcon={<Search size={14} strokeWidth={1.75} />}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
      />
    </div>
  );
};
