'use client';
import { useRef, useEffect, forwardRef, useImperativeHandle, ReactNode } from 'react';
import type { CSSProperties } from 'react';
import { GridStack, GridStackNode, GridItemHTMLElement } from 'gridstack';
import 'gridstack/dist/gridstack.min.css';
import { GridderGridStackEngine } from './GridderGridStackEngine';
import { OverlapGridStackEngine } from './OverlapGridStackEngine';
import { GAPLESS_CSS, getContentScaleStyle } from '../lib/display-preview';

export interface GridStackItem {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  zIndex?: number;
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
}

export interface GridStackWrapperRef {
  getItems: () => GridStackItem[];
}

export type GridInteractionMode = 'default' | 'gridder' | 'overlap';

export interface GridStackWrapperProps {
  items: GridStackItem[];
  columns?: number;
  rows?: number;
  cellHeight?: number | string;
  margin?: number;
  contentScale?: number;
  interactionMode?: GridInteractionMode;
  /** @deprecated Use interactionMode instead. */
  swapMode?: 'default' | 'gridder';
  selectedItemId?: string | null;
  onItemSelect?: (id: string) => void;
  onLayoutChange?: (items: GridStackItem[]) => void;
  renderItem: (item: GridStackItem) => ReactNode;
}

const GridStackWrapper = forwardRef<GridStackWrapperRef, GridStackWrapperProps>(
  ({
    items,
    columns = 12,
    rows = 8,
    cellHeight = 'auto',
    margin = 8,
    contentScale,
    interactionMode,
    swapMode,
    selectedItemId,
    onItemSelect,
    onLayoutChange,
    renderItem,
  }, ref) => {
    const gridRef = useRef<HTMLDivElement>(null);
    const gridInstanceRef = useRef<GridStack | null>(null);
    const itemsRef = useRef(items);
    const onLayoutChangeRef = useRef(onLayoutChange);
    const isSyncingRef = useRef(false);

    // Keep callback ref updated
    itemsRef.current = items;
    onLayoutChangeRef.current = onLayoutChange;
    const resolvedInteractionMode = interactionMode ?? swapMode ?? 'default';

    // Initialize GridStack
    useEffect(() => {
      if (!gridRef.current) return;

      // Initialize grid with settings to prevent infinite collision loops
      const grid = GridStack.init(
        {
          column: columns,
          // Note: maxRow is intentionally omitted. Setting it constrains the grid
          // boundary and causes infinite _fixCollisions loops when overlapping
          // widgets can't be pushed beyond the limit. The visual row constraint
          // is handled by the wrapper's CSS height instead.
          cellHeight,
          margin,
          float: true, // Allow widgets to float (not stack)
          engineClass:
            resolvedInteractionMode === 'gridder'
              ? GridderGridStackEngine
              : resolvedInteractionMode === 'overlap'
                ? OverlapGridStackEngine
                : undefined,
          animate: true,
          draggable: {
            handle: '.gs-drag-handle',
            cancel: 'button, input, textarea, select, option, iframe',
          },
          resizable: {
            handles: 'n,ne,e,se,s,sw,w,nw', // All handles for full resize control
            // autoHide re-shows handles only on mouseover, an event touch
            // never fires — keep it for mouse, disable on coarse pointers.
            autoHide: !(
              typeof window !== 'undefined' &&
              window.matchMedia('(pointer: coarse)').matches
            ),
          },
          cellHeightThrottle: 100,
        },
        gridRef.current
      );

      gridInstanceRef.current = grid;

      // Make all existing children into widgets (batched to prevent collision loops)
      grid.batchUpdate();
      const children = gridRef.current.querySelectorAll('.grid-stack-item');
      children.forEach((el) => {
        grid.makeWidget(el as HTMLElement);
      });
      grid.batchUpdate(false);

      // Throttled change handler to prevent rapid updates
      let changeTimeout: ReturnType<typeof setTimeout> | null = null;

      // Listen for changes (debounced to prevent infinite loops)
      grid.on('change', (_event: Event, changedItems: GridStackNode[]) => {
        if (isSyncingRef.current) return;
        if (changeTimeout) clearTimeout(changeTimeout);

        changeTimeout = setTimeout(() => {
          if (onLayoutChangeRef.current && changedItems) {
            const itemsById = new Map(
              itemsRef.current.map((item) => [item.id, item]),
            );
            const allItems = grid.engine.nodes.map((node: GridStackNode) => ({
              id: node.id as string,
              x: node.x ?? 0,
              y: node.y ?? 0,
              w: node.w ?? 1,
              h: node.h ?? 1,
              zIndex: itemsById.get(String(node.id))?.zIndex,
            }));
            onLayoutChangeRef.current(allItems);
          }
        }, 100);
      });

      return () => {
        if (changeTimeout) clearTimeout(changeTimeout);
        grid.destroy(false);
        gridInstanceRef.current = null;
      };
    }, [columns, rows, cellHeight, margin, resolvedInteractionMode]);

    // Sync widgets with GridStack when items change (add/remove/update)
    useEffect(() => {
      const grid = gridInstanceRef.current;
      const gridEl = gridRef.current;
      if (!grid || !gridEl) return;

      isSyncingRef.current = true;
      try {
        // Batch all updates so collision detection only runs once at the end
        grid.batchUpdate();

        const itemIds = new Set(items.map((item) => item.id));
        const nodes = [...grid.engine.nodes];
        const nodesById = new Map(nodes.map((node) => [String(node.id), node]));

        // Remove widgets that no longer exist
        nodes.forEach((node) => {
          const id = node.id ? String(node.id) : '';
          if (id && !itemIds.has(id) && node.el) {
            grid.removeWidget(node.el);
          }
        });

        // Ensure new DOM nodes are registered with GridStack
        items.forEach((item) => {
          const selector = `.grid-stack-item[gs-id="${item.id}"]`;
          const el = gridEl.querySelector(selector) as GridItemHTMLElement | null;
          if (el && !el.gridstackNode) {
            grid.makeWidget(el);
          }
        });

        // Update positions/sizes when they differ (e.g., preset load)
        items.forEach((item) => {
          const node = nodesById.get(item.id);
          if (!node || !node.el) return;
          const needsUpdate =
            (node.x ?? 0) !== item.x ||
            (node.y ?? 0) !== item.y ||
            (node.w ?? 1) !== item.w ||
            (node.h ?? 1) !== item.h ||
            (node.minW ?? undefined) !== item.minW ||
            (node.minH ?? undefined) !== item.minH ||
            (node.maxW ?? undefined) !== item.maxW ||
            (node.maxH ?? undefined) !== item.maxH;

          if (needsUpdate) {
            grid.update(node.el, {
              x: item.x,
              y: item.y,
              w: item.w,
              h: item.h,
              minW: item.minW,
              minH: item.minH,
              maxW: item.maxW,
              maxH: item.maxH,
            });
          }
        });

        grid.batchUpdate(false);
      } finally {
        isSyncingRef.current = false;
      }
    }, [items]);

    // Expose methods via ref
    useImperativeHandle(ref, () => ({
      getItems: () => {
        const grid = gridInstanceRef.current;
        if (!grid) return [];

        const itemsById = new Map(
          itemsRef.current.map((item) => [item.id, item]),
        );
        return grid.engine.nodes.map((node: GridStackNode) => ({
          id: node.id as string,
          x: node.x ?? 0,
          y: node.y ?? 0,
          w: node.w ?? 1,
          h: node.h ?? 1,
          zIndex: itemsById.get(String(node.id))?.zIndex,
        }));
      },
    }));

    return (
      <div
        className="gs-wrapper relative w-full"
        data-gapless={margin === 0 ? '' : undefined}
        style={
          {
            '--grid-columns': columns,
            '--grid-rows': rows,
            minHeight: typeof cellHeight === 'number' ? cellHeight * rows : undefined,
          } as CSSProperties
        }
      >
        {margin === 0 && <style>{GAPLESS_CSS}</style>}
        <div ref={gridRef} className="grid-stack">
          {items.map((item, index) => {
            const isCompact = item.w <= 2 || item.h <= 1;
            const isSelected = selectedItemId === item.id;
            return (
            <div
              key={item.id}
              className={`grid-stack-item${isCompact ? ' gs-compact' : ''}`}
              gs-id={item.id}
              gs-x={item.x}
              gs-y={item.y}
              gs-w={item.w}
              gs-h={item.h}
              gs-min-w={item.minW}
              gs-min-h={item.minH}
              gs-max-w={item.maxW}
              gs-max-h={item.maxH}
              style={{ zIndex: isSelected ? 1000 : item.zIndex ?? index }}
              onPointerDown={() => onItemSelect?.(item.id)}
            >
              <div className="grid-stack-item-content">
                {contentScale && contentScale !== 1 ? (
                  <div
                    style={getContentScaleStyle(contentScale)}
                  >
                    {renderItem(item)}
                  </div>
                ) : (
                  renderItem(item)
                )}
              </div>
            </div>
          );
          })}
        </div>
      </div>
    );
  }
);

GridStackWrapper.displayName = 'GridStackWrapper';

export default GridStackWrapper;
