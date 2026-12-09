import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

interface ContextMenuState {
  x: number;
  y: number;
  header?: string;
  items: ContextMenuItem[];
}

interface ContextMenuContextValue {
  openContextMenu: (
    event: React.MouseEvent,
    items: ContextMenuItem[],
    header?: string,
  ) => void;
  closeContextMenu: () => void;
}

const ContextMenuContext = createContext<ContextMenuContextValue | null>(null);

export const ContextMenuProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const closeContextMenu = useCallback(() => {
    setMenu(null);
  }, []);

  const openContextMenu = useCallback(
    (event: React.MouseEvent, items: ContextMenuItem[], header?: string) => {
      event.preventDefault();
      event.stopPropagation();
      if (!items.length) return;

      const approxWidth = 224;
      const approxHeight = items.length * 36 + (header ? 32 : 12);
      const maxX = Math.max(8, window.innerWidth - approxWidth - 8);
      const maxY = Math.max(8, window.innerHeight - approxHeight - 8);

      setMenu({
        x: Math.min(Math.max(8, event.clientX), maxX),
        y: Math.min(Math.max(8, event.clientY), maxY),
        header,
        items,
      });
    },
    [],
  );

  useEffect(() => {
    if (!menu) return;

    // Focus first enabled item for keyboard accessibility
    requestAnimationFrame(() => {
      const firstBtn = menuRef.current?.querySelector<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      );
      firstBtn?.focus();
    });

    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenu(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenu(null);
        return;
      }

      const buttons = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>(
          'button[role="menuitem"]:not(:disabled)',
        ) ?? [],
      );
      if (!buttons.length) return;
      const currentIdx = buttons.findIndex((b) => b === document.activeElement);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = buttons[(currentIdx + 1) % buttons.length];
        next?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = buttons[(currentIdx - 1 + buttons.length) % buttons.length];
        prev?.focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        buttons[0]?.focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        buttons[buttons.length - 1]?.focus();
      }
    };

    const handleScrollOrResize = () => setMenu(null);

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [menu]);

  return (
    <ContextMenuContext.Provider value={{ openContextMenu, closeContextMenu }}>
      {children}

      {menu ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={menu.header || 'Item actions'}
          style={{ left: `${menu.x}px`, top: `${menu.y}px` }}
          className="fixed z-[90] min-w-[216px] max-w-[260px] overflow-hidden rounded-xl border border-white/[0.12] bg-[#18181c]/95 p-1.5 text-zinc-100 shadow-2xl shadow-black/75 backdrop-blur-xl"
        >
          {menu.header ? (
            <div className="truncate border-b border-white/[0.08] px-2.5 py-1.5 text-[11px] font-semibold text-zinc-400">
              {menu.header}
            </div>
          ) : null}

          {menu.items.map((item) => (
            <React.Fragment key={item.id}>
              {item.dividerBefore ? (
                <div role="separator" className="my-1 border-t border-white/[0.08]" />
              ) : null}
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setMenu(null);
                  item.onSelect();
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${
                  item.danger
                    ? 'text-red-300 hover:bg-red-500/15 hover:text-red-200 focus-visible:bg-red-500/15'
                    : 'text-zinc-200 hover:bg-white/[0.1] hover:text-white focus-visible:bg-white/[0.1] focus-visible:text-white'
                }`}
              >
                {item.icon ? (
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-zinc-400">
                    {item.icon}
                  </span>
                ) : null}
                <span className="truncate">{item.label}</span>
              </button>
            </React.Fragment>
          ))}
        </div>
      ) : null}
    </ContextMenuContext.Provider>
  );
};

export function useContextMenu(): ContextMenuContextValue {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) {
    throw new Error('useContextMenu must be used inside ContextMenuProvider');
  }
  return ctx;
}
