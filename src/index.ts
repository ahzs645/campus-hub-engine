import { registerSignalingImplementation } from '@firstform/campus-hub-widget-sdk';
import { createSignalingClient as createEngineSignalingClient } from './lib/signaling-client';

// Provide the SDK's createSignalingClient with this engine's implementation.
// Widgets reach signaling through the SDK so they never depend on the engine.
registerSignalingImplementation(createEngineSignalingClient);

// === Core Components ===
export { DisplayRenderer } from './components/DisplayRenderer';
export { default as WidgetRenderer } from './components/WidgetRenderer';
export {
  WidgetErrorBoundary,
  DEFAULT_WIDGET_RETRY_DELAY_MS,
} from './components/WidgetErrorBoundary';
export {
  default as WidgetEditDialog,
  WidgetEditPanel,
  type ContentSource,
  type WidgetEditDialogProps,
  type WidgetEditPanelProps,
} from './components/WidgetEditDialog';
export {
  WidgetLivePreview,
  type WidgetLivePreviewProps,
} from './components/WidgetLivePreview';
export {
  default as GridStackWrapper,
  type GridInteractionMode,
  type GridStackItem,
  type GridStackWrapperProps,
  type GridStackWrapperRef,
} from './components/GridStackWrapper';
export { OverlapGridStackEngine } from './components/OverlapGridStackEngine';

// === Re-export SDK (backward compatibility) ===
export {
  // Widget Registry
  registerWidget,
  getWidget,
  getAllWidgets,
  getWidgetComponent,
  buildWidgetInitialProps,
  registerWidgetLoader,
  getWidgetLoader,
  getAllWidgetLoaders,
  type WidgetDefinition,
  type WidgetComponentProps,
  type WidgetOptionsProps,
  evaluateVisibilityCondition,
  isVisibilitySignalKey,
  normalizeVisibilityCondition,
  parseVisibilityScalar,
  type SimpleVisibilityCondition,
  type VisibilityScalar,
  type VisibilitySignal,
  // Data Utilities
  fetchJsonWithCache,
  fetchTextWithCache,
  buildCacheKey,
  buildProxyUrl,
  isEntryFresh,
  // Feeds
  parseICal,
  parseRss,
  // Hooks
  useFitScale,
  useAdaptiveFitScale,
  useEvents,
  type CalendarEvent,
  type UseEventsOptions,
  // Icon Names
  type IconName,
  // Components
  AppIcon,
  FormInput,
  FormSelect,
  FormSwitch,
  FormStepper,
} from '@firstform/campus-hub-widget-sdk';

export { useWidgetVisibility } from './lib/widget-visibility';

// === Theme Context ===
export { EngineThemeProvider, useEngineTheme, type EngineTheme } from './lib/ThemeContext';

// === Config Types & Utilities ===
export {
  DEFAULT_CONFIG,
  normalizeConfig,
  isWidgetInBounds,
  filterInBoundsLayout,
  type DisplayConfig,
  type WidgetConfig,
  type LogoConfig,
  type ShareUrlMode,
} from './lib/config';

export {
  buildConfigThumbnailSvg,
  generateConfigThumbnailDataUri,
} from './lib/config-thumbnail';
export {
  DEFAULT_DISPLAY_ASPECT_RATIO,
  DEFAULT_DISPLAY_GRID_COLS,
  DEFAULT_DISPLAY_GRID_ROWS,
  DISPLAY_REFERENCE_HEIGHT,
  DISPLAY_WIDGET_MARGIN,
  GAPLESS_CSS,
  getContentScaleStyle,
  resolveDisplayPreviewMetrics,
  resolveDisplayPreviewMetricsForCellHeight,
  type DisplayPreviewMetrics,
  type DisplayPreviewMetricsForCellHeightInput,
  type DisplayPreviewMetricsInput,
} from './lib/display-preview';

// === Display Widget Components (lazy loaded) ===
export {
  DISPLAY_WIDGET_COMPONENTS,
  invalidateDisplayWidgetComponent,
  preloadDisplayWidgetComponent,
} from './lib/display-widget-components';

// === Widget Tags ===
export { getWidgetTags, ALL_TAGS, WIDGET_TAGS } from './lib/widget-tags';
