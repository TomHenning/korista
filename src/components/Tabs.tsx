import { KeyboardEvent, useRef } from 'react';
import styles from './more.module.css';

export interface TabsProps {
  tabs: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
}

export function Tabs({ tabs, value, onChange, label }: TabsProps) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const moveTo = (index: number) => {
    const tab = tabs[index];
    if (!tab) return;
    onChange(tab.id);
    tabRefs.current[index]?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = tabs.findIndex((tab) => tab.id === value);
    const last = tabs.length - 1;

    switch (e.key) {
      case 'ArrowRight': {
        e.preventDefault();
        moveTo((currentIndex + 1) % tabs.length);
        break;
      }
      case 'ArrowLeft': {
        e.preventDefault();
        moveTo((currentIndex - 1 + tabs.length) % tabs.length);
        break;
      }
      case 'Home': {
        e.preventDefault();
        moveTo(0);
        break;
      }
      case 'End': {
        e.preventDefault();
        moveTo(last);
        break;
      }
      default:
        break;
    }
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      className={styles.tabs}
      onKeyDown={handleKeyDown}
    >
      {tabs.map((tab, index) => {
        const isSelected = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            id={`tab-${tab.id}`}
            role="tab"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            className={`${styles.tab} ${isSelected ? styles.tabActive : ''}`}
            onClick={() => onChange(tab.id)}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
