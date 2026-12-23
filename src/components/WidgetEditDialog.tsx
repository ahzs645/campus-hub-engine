'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getWidget,
  AppIcon,
  HostRendersPreviewProvider,
  NestedWidgetEditorProvider,
  SchemaOptionsForm,
  SourcePickerProvider,
  applySourceBinding,
  detachChangedSourceReferences,
  describeCapabilities,
  getSourceReference,
  getSourceReferences,
  isVisibilitySignalKey,
  matchSourceToBindings,
  parseVisibilityScalar,
  removeSourceBinding,
  useSourceDisabledReason,
  useSourcePicker,
  widgetTheme,
} from '@firstform/campus-hub-widget-sdk';
import { WidgetLivePreview } from './WidgetLivePreview';
import { WidgetColors } from './WidgetColors';
import { useEngineTheme, type EngineTheme } from '../lib/ThemeContext';
import type {
  LinkedSource,
  NestedWidgetEditRequest,
  SimpleVisibilityCondition,
  SourceBinding,
  SourceCapabilities,
  SourcePickRequest,
  SourceReference,
  WidgetAppearance,
} from '@firstform/campus-hub-widget-sdk';

/**
 * Reserve the scrollbar's column even while nothing scrolls. Without it the
 * whole form shifts left by a scrollbar's width the moment an expanding
 * section (a picker, a child widget's options) makes the panel overflow.
 */
const SCROLL_BODY_STYLE: React.CSSProperties = { scrollbarGutter: 'stable' };

export interface ContentSource {
  pushEnabled?: boolean;
  _id: string;
  presetId?: string;
  name: string;
  url: string;
  sourceType: string;
  description?: string;
  metadata?: { provider?: string; thumbnailUrl?: string };
  capabilities?: SourceCapabilities;
}

export interface WidgetEditDialogProps {
  isOpen: boolean;
  widgetId: string;
  widgetType: string;
  initialData: Record<string, unknown>;
  comingSoon?: boolean;
  initialVisibilityCondition?: SimpleVisibilityCondition;
  onSave: (
    widgetId: string,
    data: Record<string, unknown>,
    comingSoon: boolean,
    visibilityCondition?: SimpleVisibilityCondition,
    appearance?: WidgetAppearance,
  ) => void;
  onClose: () => void;
  /**
   * Optional: receives every valid edit as it is made. The host then shows edits
   * at once and keeps them when the form closes; `onCancel` must undo them.
   */
  onChange?: WidgetEditDialogProps['onSave'];
  /** Optional: Cancel was pressed. Falls back to `onClose`. */
  onCancel?: () => void;
  /** Optional: available content sources for the source picker */
  sources?: ContentSource[];
  /** Optional accent color override — falls back to var(--color-accent) */
  accentColor?: string;
  /**
   * Template theme the preview renders the widget with. Falls back to the
   * surrounding EngineThemeProvider.
   */
  theme?: EngineTheme;
  /** Template colours for the other tone, when they are set. */
  counterTheme?: EngineTheme;
  /** The widget's own light/dark choice and colours. */
  initialAppearance?: WidgetAppearance;
  /** Optional: host-provided navigation to a linked source's detail view */
  onViewSource?: (sourceId: string) => void;
}

export type WidgetEditPanelProps = Omit<WidgetEditDialogProps, 'isOpen'>;

export default function WidgetEditDialog({ isOpen, ...props }: WidgetEditDialogProps) {
  if (!isOpen) return null;
  return <WidgetEditForm key={props.widgetId} {...props} presentation="dialog" />;
}

// Keyed so that one widget's edits can never be reported against the next one.
export function WidgetEditPanel(props: WidgetEditPanelProps) {
  return <WidgetEditForm key={props.widgetId} {...props} presentation="panel" />;
}

function WidgetEditForm({
  widgetId,
  widgetType,
  initialData,
  comingSoon: initialComingSoon = false,
  initialVisibilityCondition,
  onSave,
  onClose,
  onChange,
  onCancel = onClose,
  sources,
  accentColor,
  theme: hostTheme,
  counterTheme,
  initialAppearance,
  onViewSource,
  presentation,
}: WidgetEditPanelProps & { presentation: 'dialog' | 'panel' }) {
  const [data, setData] = useState<Record<string, unknown>>(initialData);
  const [comingSoon, setComingSoon] = useState(initialComingSoon);
  const [appearance, setAppearance] = useState(initialAppearance);
  const contextTheme = useEngineTheme();
  const theme = hostTheme ?? contextTheme;
  const [visibilityEnabled, setVisibilityEnabled] = useState(
    initialVisibilityCondition !== undefined,
  );
  const [signalKey, setSignalKey] = useState(
    initialVisibilityCondition?.source.key ?? 'emergency',
  );
  const [visibilityOperator, setVisibilityOperator] = useState<
    SimpleVisibilityCondition['operator']
  >(initialVisibilityCondition?.operator ?? 'equals');
  const [expectedValue, setExpectedValue] = useState(
    initialVisibilityCondition?.value === null
      ? 'null'
      : String(initialVisibilityCondition?.value ?? 'true'),
  );
  const [visibilityBehavior, setVisibilityBehavior] = useState<
    SimpleVisibilityCondition['behavior']
  >(initialVisibilityCondition?.behavior ?? 'while-matched');
  const [autoHideSeconds, setAutoHideSeconds] = useState(
    initialVisibilityCondition?.autoHideSeconds ?? 15,
  );
  const dialogRef = useRef<HTMLDialogElement>(null);
  const hostSourcePicker = useSourcePicker();
  // Native modal dialogs make DOM outside their top layer inert. Forward the
  // dialog element for every plugin picker, including nested/additional-source
  // controls, so the host can place its shared overlay inside that layer.
  const openDialogSourcePicker = useCallback((request: SourcePickRequest) => {
    hostSourcePicker?.({
      ...request,
      portalContainer: request.portalContainer ?? dialogRef.current ?? undefined,
    });
  }, [hostSourcePicker]);

  // Drill-in editor for a child of a container widget (Widget Stack). The
  // container's options UI asks for it through the SDK's nested-editor
  // context; while it is open the container's own form stays mounted but
  // hidden, so its state (expanded rows, scroll position) survives the trip.
  const [nestedEdit, setNestedEdit] = useState<NestedWidgetEditRequest | null>(null);
  const [nestedData, setNestedData] = useState<Record<string, unknown>>({});

  const widgetDef = getWidget(widgetType);
  const OptionsComponent = widgetDef?.OptionsComponent;
  const optionsSchema = widgetDef?.optionsSchema;
  const nestedDef = nestedEdit ? getWidget(nestedEdit.widgetType) : undefined;
  const NestedOptionsComponent = nestedDef?.OptionsComponent;
  const nestedSourceRef = nestedData.__sourceRef as { sourceId?: string; propName?: string } | undefined;
  const nestedLinkedSource = nestedSourceRef?.sourceId
    ? (sources?.find((s) => s._id === nestedSourceRef.sourceId) as LinkedSource | undefined)
    : undefined;

  // Resolve the currently-linked library source (if any) so options UIs can
  // reflect it — the picker writes `__sourceRef` when a source is linked.
  const sourceRef = data.__sourceRef as { sourceId?: string; propName?: string } | undefined;
  const linkedSource = sourceRef?.sourceId
    ? (sources?.find((s) => s._id === sourceRef.sourceId) as LinkedSource | undefined)
    : undefined;

  // Choosing data comes first until there is some. Decided once, so linking a
  // source does not move the form under the pointer.
  const [optionsFirst] = useState(() => getSourceReferences(initialData).length > 0);

  const isDialog = presentation === 'dialog';

  // Sync initial data when the edited widget changes. Compare by value: hosts
  // commonly pass `widget.props || {}`, so identity changes on every parent
  // render, and a reactive update (such as the source list delivering a just
  // imported source) would otherwise discard the unsaved form.
  const initialStateKey = JSON.stringify([
    widgetId,
    initialData,
    initialComingSoon ?? false,
    initialVisibilityCondition ?? null,
    initialAppearance ?? null,
  ]);
  useEffect(() => {
    setData(initialData);
    setComingSoon(initialComingSoon);
    setAppearance(initialAppearance);
    setVisibilityEnabled(initialVisibilityCondition !== undefined);
    setSignalKey(initialVisibilityCondition?.source.key ?? 'emergency');
    setVisibilityOperator(initialVisibilityCondition?.operator ?? 'equals');
    setExpectedValue(
      initialVisibilityCondition?.value === null
        ? 'null'
        : String(initialVisibilityCondition?.value ?? 'true'),
    );
    setVisibilityBehavior(
      initialVisibilityCondition?.behavior ?? 'while-matched',
    );
    setAutoHideSeconds(initialVisibilityCondition?.autoHideSeconds ?? 15);
    setNestedEdit(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initialStateKey covers these values.
  }, [initialStateKey]);

  // Control dialog open/close
  useEffect(() => {
    if (!isDialog) return;

    const dialog = dialogRef.current;
    if (!dialog) return;

    dialog.showModal();

    return () => {
      dialog.close();
    };
  }, [isDialog]);

  const handleChange = useCallback((newData: Record<string, unknown>) => {
    setData(newData);
  }, []);

  const handleOptionsChange = useCallback((newData: Record<string, unknown>) => {
    setData((current) => detachChangedSourceReferences(current, newData, widgetDef?.acceptsSources));
  }, [widgetDef]);

  const changeNested = (newData: Record<string, unknown>) => {
    setNestedData(newData);
    if (onChange) nestedEdit?.onApply(newData);
  };
  const handleNestedOptionsChange = (newData: Record<string, unknown>) =>
    changeNested(detachChangedSourceReferences(nestedData, newData, nestedDef?.acceptsSources));

  const openNestedEditor = useCallback((request: NestedWidgetEditRequest) => {
    // An unregistered child type has nothing to edit; leave the container's
    // own fallback (or nothing) in place.
    if (!getWidget(request.widgetType)) return;
    setNestedData(request.data ?? {});
    setNestedEdit(request);
  }, []);

  const closeNestedEditor = useCallback(() => {
    setNestedEdit(null);
  }, []);

  const cancelNestedEditor = () => {
    if (onChange && nestedEdit) nestedEdit.onApply(nestedEdit.data ?? {});
    setNestedEdit(null);
  };

  const applyNestedEditor = useCallback(() => {
    if (!nestedEdit) return;
    nestedEdit.onApply(nestedData);
    setNestedEdit(null);
  }, [nestedData, nestedEdit]);

  const trimmedSignalKey = signalKey.trim();
  const visibilityValid =
    !visibilityEnabled ||
    (isVisibilitySignalKey(trimmedSignalKey) &&
      (visibilityBehavior !== 'pulse' ||
        (Number.isFinite(autoHideSeconds) && autoHideSeconds > 0)));
  const visibilityCondition: SimpleVisibilityCondition | undefined = visibilityEnabled
    ? {
        source: { kind: 'signal' as const, key: trimmedSignalKey },
        operator: visibilityOperator,
        ...(visibilityOperator === 'equals' || visibilityOperator === 'not-equals'
          ? { value: parseVisibilityScalar(expectedValue) }
          : {}),
        behavior: visibilityBehavior,
        ...(visibilityBehavior === 'pulse' ? { autoHideSeconds } : {}),
      }
    : undefined;

  const formKey = JSON.stringify([data, comingSoon, visibilityCondition ?? null, appearance ?? null]);
  const reportedKey = useRef(formKey);
  useEffect(() => {
    if (!onChange || !visibilityValid || reportedKey.current === formKey) return;
    reportedKey.current = formKey;
    onChange(widgetId, data, comingSoon, visibilityCondition, appearance);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- formKey covers the form's values.
  }, [formKey, visibilityValid, onChange, widgetId]);

  const handleSave = () => {
    if (!visibilityValid) return;
    onSave(widgetId, data, comingSoon, visibilityCondition, appearance);
    onClose();
  };

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent<HTMLDialogElement>) => {
      if (e.target === dialogRef.current) {
        onClose();
      }
    },
    [onClose]
  );

  if (!widgetDef) return null;

  // Only set inline accent override if explicitly provided
  const accentOverride = accentColor
    ? { '--color-accent': accentColor, '--ui-switch-on': accentColor } as React.CSSProperties
    : undefined;

  // The first source can be added here, even in an empty workspace.
  const sourceSection = widgetDef.acceptsSources && widgetDef.acceptsSources.length > 0 && (
    <SourcePicker
      key={`${widgetId}:${widgetType}`}
      widgetType={widgetType}
      bindings={widgetDef.acceptsSources}
      sources={sources ?? []}
      data={data}
      onChange={handleChange}
      onViewSource={onViewSource}
    />
  );

  const scrollBodyClassName = isDialog
    ? 'flex-1 overflow-y-auto p-6 space-y-6'
    : 'flex-1 overflow-y-auto p-4 space-y-5';

  const content = (
    <div
      className={
        isDialog
          ? 'widget-edit-dialog rounded-xl shadow-2xl flex flex-col w-full max-w-2xl max-h-[90vh] border border-[color:var(--ui-panel-border)] bg-[var(--ui-panel-solid,theme(colors.white))] text-[var(--ui-text)]'
          : 'widget-edit-dialog flex h-full min-h-0 flex-col border-l border-[color:var(--ui-panel-border)] bg-[var(--ui-panel-solid,theme(colors.white))] text-[var(--ui-text)]'
      }
      style={accentOverride}
    >
      {/* Header */}
      <div className="flex-shrink-0 px-5 py-4 border-b border-[color:var(--ui-panel-border)]">
        <div className="flex items-start justify-between gap-3">
          {nestedEdit && nestedDef ? (
            <div className="flex min-w-0 items-start gap-2">
              <button
                type="button"
                onClick={closeNestedEditor}
                className="-ml-2 p-2 rounded-lg transition-colors text-[var(--ui-text-muted)] hover:bg-[var(--ui-item-hover)] hover:text-[var(--ui-text)]"
                aria-label={`Back to ${widgetDef.name}`}
                title={`Back to ${widgetDef.name}`}
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[color:var(--ui-item-border)] bg-[var(--ui-item-bg)]">
                <AppIcon name={nestedDef.icon} className="w-5 h-5 text-[var(--ui-text)]" />
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--ui-text-muted)]">
                  {widgetDef.name}
                  {nestedEdit.context ? ` · ${nestedEdit.context}` : ''}
                </div>
                <h2 className={isDialog ? 'text-xl font-bold text-[var(--ui-text)]' : 'text-sm font-semibold text-[var(--ui-text)]'}>
                  {nestedDef.name}
                </h2>
                <p className="mt-1 text-xs leading-5 text-[var(--ui-text-muted)]">{nestedDef.description}</p>
              </div>
            </div>
          ) : (
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[color:var(--ui-item-border)] bg-[var(--ui-item-bg)]">
                <AppIcon name={widgetDef.icon} className="w-5 h-5 text-[var(--ui-text)]" />
              </span>
              <div className="min-w-0">
                <h2 className={isDialog ? 'text-xl font-bold text-[var(--ui-text)]' : 'text-sm font-semibold text-[var(--ui-text)]'}>
                  {isDialog ? `Configure ${widgetDef.name}` : widgetDef.name}
                </h2>
                <p className="mt-1 text-xs leading-5 text-[var(--ui-text-muted)]">{widgetDef.description}</p>
              </div>
            </div>
          )}
          <button
            onClick={onClose}
            className="p-2 rounded-lg transition-colors text-[var(--ui-text-muted)] hover:bg-[var(--ui-item-hover)]"
            aria-label="Close"
            title="Close settings"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Content - Scrollable. The gutter is reserved up front so the form
          does not jump sideways the moment it grows tall enough to scroll. */}
      <div
        className={scrollBodyClassName}
        style={SCROLL_BODY_STYLE}
        hidden={nestedEdit !== null}
      >
        {!optionsFirst && sourceSection}

        {/* Inside this provider a widget's own OptionsPreview renders nothing:
            the panel previews the real widget below, so a widget that still
            carries a hand-written mock-up never shows two previews at once. */}
        <HostRendersPreviewProvider>
          <NestedWidgetEditorProvider value={openNestedEditor}>
            {OptionsComponent ? (
              <OptionsComponent data={data} onChange={handleOptionsChange} linkedSource={linkedSource} />
            ) : optionsSchema && optionsSchema.length > 0 ? (
              <SchemaOptionsForm schema={optionsSchema} data={data} onChange={handleOptionsChange} />
            ) : (
              <div className="text-center py-8 text-[var(--ui-text-muted)]">
                <p>No additional configuration options available for this widget.</p>
              </div>
            )}
          </NestedWidgetEditorProvider>
        </HostRendersPreviewProvider>

        {optionsFirst && sourceSection}

        {/* One preview for every widget, rendered from the live form state.
            Widgets used to hand-write their own mock-up here, which only half
            of them did and none of them kept in step with the real thing. */}
        <WidgetLivePreview
          widgetType={widgetType}
          data={data}
          theme={widgetTheme(theme, appearance, counterTheme)}
        />

        <WidgetColors
          key={initialStateKey}
          theme={theme}
          counterTheme={counterTheme}
          value={appearance}
          onChange={setAppearance}
        />

        {/* Coming Soon Toggle */}
        <div className="flex items-center justify-between gap-4 p-3 rounded-lg bg-[var(--ui-item-bg)] border border-[color:var(--ui-item-border)]">
          <div>
            <div className="text-sm font-medium text-[var(--ui-text)]">Coming Soon</div>
            <div className="text-xs text-[var(--ui-text-muted)]">Gray out this widget with a &quot;Coming Soon&quot; overlay</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Coming Soon"
            aria-checked={comingSoon}
            onClick={() => setComingSoon(!comingSoon)}
            className="relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0"
            style={{ backgroundColor: comingSoon ? `var(--ui-switch-on)` : `var(--ui-switch-off)` }}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                comingSoon ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Runtime Visibility */}
        <div className="rounded-lg border border-[color:var(--ui-item-border)] bg-[var(--ui-item-bg)]">
          <div className="flex items-center justify-between gap-4 p-3">
            <div>
              <div className="text-sm font-medium text-[var(--ui-text)]">Visibility</div>
              <div className="text-xs text-[var(--ui-text-muted)]">
                Only show this widget when a live display signal matches
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Conditional visibility"
              aria-checked={visibilityEnabled}
              onClick={() => setVisibilityEnabled((enabled) => !enabled)}
              className="relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors"
              style={{
                backgroundColor: visibilityEnabled
                  ? 'var(--ui-switch-on)'
                  : 'var(--ui-switch-off)',
              }}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  visibilityEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {visibilityEnabled && (
            <div className="space-y-4 border-t border-[color:var(--ui-item-border)] p-4">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ui-text-muted)]">
                  Signal key
                </span>
                <input
                  value={signalKey}
                  onChange={(event) => setSignalKey(event.target.value)}
                  placeholder="emergency"
                  aria-invalid={!isVisibilitySignalKey(signalKey.trim())}
                  className="w-full rounded-lg border border-[color:var(--ui-item-border)] bg-[var(--ui-panel-solid,white)] px-3 py-2 text-sm text-[var(--ui-text)] outline-none focus:border-[var(--color-accent)]"
                />
                {!isVisibilitySignalKey(signalKey.trim()) && (
                  <span className="mt-1 block text-xs text-red-500">
                    Use 1–64 letters, numbers, dots, colons, underscores, or hyphens.
                  </span>
                )}
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-[var(--ui-text-muted)]">
                    Condition
                  </span>
                  <select
                    value={visibilityOperator}
                    onChange={(event) =>
                      setVisibilityOperator(
                        event.target.value as SimpleVisibilityCondition['operator'],
                      )
                    }
                    className="w-full rounded-lg border border-[color:var(--ui-item-border)] bg-[var(--ui-panel-solid,white)] px-3 py-2 text-sm text-[var(--ui-text)] outline-none focus:border-[var(--color-accent)]"
                  >
                    <option value="equals">Equals</option>
                    <option value="not-equals">Does not equal</option>
                    <option value="truthy">Is truthy</option>
                    <option value="falsy">Is falsy</option>
                  </select>
                </label>

                {(visibilityOperator === 'equals' ||
                  visibilityOperator === 'not-equals') && (
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-[var(--ui-text-muted)]">
                      Expected value
                    </span>
                    <input
                      value={expectedValue}
                      onChange={(event) => setExpectedValue(event.target.value)}
                      placeholder="true"
                      className="w-full rounded-lg border border-[color:var(--ui-item-border)] bg-[var(--ui-panel-solid,white)] px-3 py-2 text-sm text-[var(--ui-text)] outline-none focus:border-[var(--color-accent)]"
                    />
                  </label>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-[var(--ui-text-muted)]">
                    Behavior
                  </span>
                  <select
                    value={visibilityBehavior}
                    onChange={(event) =>
                      setVisibilityBehavior(
                        event.target.value as SimpleVisibilityCondition['behavior'],
                      )
                    }
                    className="w-full rounded-lg border border-[color:var(--ui-item-border)] bg-[var(--ui-panel-solid,white)] px-3 py-2 text-sm text-[var(--ui-text)] outline-none focus:border-[var(--color-accent)]"
                  >
                    <option value="while-matched">While condition matches</option>
                    <option value="pulse">Show for a duration</option>
                  </select>
                </label>

                {visibilityBehavior === 'pulse' && (
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-[var(--ui-text-muted)]">
                      Auto-hide seconds
                    </span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={autoHideSeconds}
                      onChange={(event) =>
                        setAutoHideSeconds(Number(event.target.value))
                      }
                      className="w-full rounded-lg border border-[color:var(--ui-item-border)] bg-[var(--ui-panel-solid,white)] px-3 py-2 text-sm text-[var(--ui-text)] outline-none focus:border-[var(--color-accent)]"
                    />
                  </label>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Nested child editor: the same surface a top-level widget gets
          (data sources, options form, live preview), for one child of a
          container widget. Deliberately outside the nested-editor provider so
          a container inside a container falls back to inline options rather
          than drilling in without end. */}
      {nestedEdit && nestedDef && (
        <div className={scrollBodyClassName} style={SCROLL_BODY_STYLE}>
          {nestedDef.acceptsSources && nestedDef.acceptsSources.length > 0 && (
            <SourcePicker
              key={`${widgetId}:nested:${nestedEdit.widgetType}:${nestedEdit.context ?? ''}`}
              widgetType={nestedEdit.widgetType}
              bindings={nestedDef.acceptsSources}
              sources={sources ?? []}
              data={nestedData}
              onChange={changeNested}
              onViewSource={onViewSource}
            />
          )}

          <HostRendersPreviewProvider>
            {NestedOptionsComponent ? (
              <NestedOptionsComponent
                data={nestedData}
                onChange={handleNestedOptionsChange}
                linkedSource={nestedLinkedSource}
              />
            ) : nestedDef.optionsSchema && nestedDef.optionsSchema.length > 0 ? (
              <SchemaOptionsForm
                schema={nestedDef.optionsSchema}
                data={nestedData}
                onChange={handleNestedOptionsChange}
              />
            ) : (
              <div className="text-center py-8 text-[var(--ui-text-muted)]">
                <p>No additional configuration options available for this widget.</p>
              </div>
            )}
          </HostRendersPreviewProvider>

          <WidgetLivePreview widgetType={nestedEdit.widgetType} data={nestedData} theme={widgetTheme(theme, appearance, counterTheme)} />
        </div>
      )}

      {/* Footer */}
      <div className={isDialog ? 'flex-shrink-0 px-6 py-4 border-t border-[color:var(--ui-panel-border)] bg-[var(--ui-item-bg)] rounded-b-xl' : 'flex-shrink-0 px-4 py-3 border-t border-[color:var(--ui-panel-border)] bg-[var(--ui-item-bg)]'}>
        {nestedEdit && nestedDef ? (
          <div className="flex items-center justify-end gap-3">
            <span className="mr-auto text-xs text-[var(--ui-text-muted)]">
              {onChange ? 'Shown on the canvas as you edit' : `Kept when you save ${widgetDef.name}`}
            </span>
            <button
              onClick={cancelNestedEditor}
              className="px-4 py-2 text-sm font-medium text-[var(--ui-text-muted)] bg-[var(--ui-item-bg)] hover:bg-[var(--ui-item-hover)] rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={applyNestedEditor}
              className="px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors hover:opacity-90 bg-[var(--color-accent)]"
            >
              {onChange ? 'Done' : 'Apply'}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-3">
            {onChange && (
              <span className="mr-auto text-xs text-[var(--ui-text-muted)]">Shown on the canvas as you edit</span>
            )}
            <button
              onClick={onCancel}
              className="px-4 py-2 text-sm font-medium text-[var(--ui-text-muted)] bg-[var(--ui-item-bg)] hover:bg-[var(--ui-item-hover)] rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              className="px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors hover:opacity-90 bg-[var(--color-accent)]"
            >
              {onChange ? 'Done' : 'Save Changes'}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (!isDialog) {
    return content;
  }

  return (
    <dialog
      ref={dialogRef}
      className="backdrop:bg-black/50 bg-transparent fixed inset-0 m-0 p-4 w-full h-full max-w-none max-h-none flex items-center justify-center"
      onClick={handleBackdropClick}
    >
      <SourcePickerProvider value={hostSourcePicker ? openDialogSourcePicker : null}>
        {content}
      </SourcePickerProvider>
    </dialog>
  );
}

/** One source workflow for every widget, including the first source and nested widgets. */
function SourcePicker({
  widgetType,
  bindings,
  sources,
  data,
  onChange,
  onViewSource,
}: {
  widgetType: string;
  bindings: SourceBinding[];
  sources: ContentSource[];
  data: Record<string, unknown>;
  onChange: (newData: Record<string, unknown>) => void;
  onViewSource?: (sourceId: string) => void;
}) {
  const openSourcePicker = useSourcePicker();
  const getSourceDisabledReason = useSourceDisabledReason();
  const [expanded, setExpanded] = useState(() => !getSourceReference(data) && sources.every((source) => {
    const match = matchSourceToBindings(source as LinkedSource, bindings);
    return !match?.compatible || Boolean(getSourceDisabledReason?.(source as LinkedSource, match.binding));
  }));
  const [selectedSources, setSelectedSources] = useState<LinkedSource[]>([]);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const currentData = useRef(data);
  currentData.current = data;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // The newly created source can be selected immediately, before the host's
  // live source-list query has delivered its next snapshot.
  const availableSources = [...sources, ...selectedSources.filter((selected) =>
    !sources.some((source) => source._id === selected._id),
  )];
  useEffect(() => {
    if (selectedSources.some((selected) => sources.some((source) => source._id === selected._id))) {
      setSelectedSources((current) => current.filter((selected) => !sources.some((source) => source._id === selected._id)));
    }
  }, [sources, selectedSources]);

  // Get current source ref if any
  const sourceRef = getSourceReference(data);
  const sourceRefs = getSourceReferences(data);
  const linkedSource = sourceRef?.sourceId
    ? availableSources.find((s) => s._id === sourceRef.sourceId)
    : undefined;
  const hasCustomSource = !sourceRef && bindings.some((binding) => {
    const value = data[binding.propName];
    return binding.mode !== 'reference' && (
      typeof value === 'string' ? value.trim().length > 0 : Array.isArray(value) && value.length > 0
    );
  });

  const handlePickSource = (binding: SourceBinding, source: ContentSource) => {
    if (!mounted.current) return;
    const match = matchSourceToBindings(source as LinkedSource, [binding]);
    const disabledReason = match && getSourceDisabledReason?.(source as LinkedSource, match.binding);
    if (!match?.compatible || disabledReason) {
      setSelectionError(disabledReason ?? match?.reason ?? 'This source is not supported by this widget.');
      return;
    }
    const previousRef = getSourceReference(currentData.current);
    const previousBinding = bindings.find((candidate) => candidate.propName === previousRef?.propName);
    try {
      const next = applySourceBinding(source as LinkedSource, binding, currentData.current, previousBinding);
      currentData.current = next;
      onChange(next);
    } catch (error) {
      setSelectionError(error instanceof Error ? error.message : 'This source could not be linked.');
      return;
    }
    setSelectedSources((current) => [...current.filter((entry) => entry._id !== source._id), source as LinkedSource]);
    setSelectionError(null);
    setExpanded(false);
  };

  const handleUnlink = (reference: SourceReference) => {
    const binding = reference.propName
      ? bindings.find((entry) => entry.propName === reference.propName)
      : bindings.length === 1 ? bindings[0] : undefined;
    const next = removeSourceBinding(currentData.current, binding, reference);
    currentData.current = next;
    onChange(next);
    setSelectionError(null);
    setExpanded(true);
  };

  const openPicker = (initialTab: 'library' | 'store' | 'create') => {
    setSelectionError(null);
    openSourcePicker?.({
      widgetType,
      bindings,
      initialTab,
      onSelect: (source) => {
        if (!mounted.current) return;
        const match = matchSourceToBindings(source, bindings);
        if (!match?.compatible) {
          setSelectionError(match?.reason ?? 'This source is not supported by this widget.');
          return;
        }
        handlePickSource(match.binding, source);
      },
    });
  };

  // Resolve, for each accepted source, its binding + whether it satisfies the
  // binding's capability requirement. Sources that don't meet `requires` are
  // still shown (greyed, with a reason) rather than hidden, so the choice stays
  // legible — capabilities can be stale or unknown.
  type PickerEntry = { source: ContentSource; binding: SourceBinding; meets: boolean; reason?: string };
  const matchingSources: PickerEntry[] = [];
  for (const source of availableSources) {
    const match = matchSourceToBindings(source as LinkedSource, bindings);
    if (!match) continue;
    const disabledReason = getSourceDisabledReason?.(source as LinkedSource, match.binding);
    matchingSources.push({ source, binding: match.binding, meets: match.compatible && !disabledReason, reason: disabledReason ?? match.reason });
  }
  // Sources that meet requirements float to the top.
  matchingSources.sort((a, b) => Number(b.meets) - Number(a.meets));
  const pickerSources = matchingSources.filter(({ source, binding }) =>
    !sourceRefs.some((ref) => ref.sourceId === source._id && ref.propName === binding.propName),
  );

  const hint = bindings.find((b) => b.capabilityHint)?.capabilityHint;

  return (
    <div className="rounded-lg overflow-hidden border border-[color:var(--ui-item-border)] bg-[var(--ui-item-bg)]">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between px-4 py-3 text-left"
      >
        <div className="flex items-center gap-2">
          <svg className="w-4 h-4 text-[var(--color-accent)]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4" />
          </svg>
          <span className="text-sm font-medium text-[var(--ui-text)]">Data Source</span>
        </div>
        <svg
          className={`w-4 h-4 text-[var(--ui-text-muted)] transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill="none" stroke="currentColor" viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {selectionError && <p role="alert" className="px-4 pb-3 text-xs text-red-600 dark:text-red-400">{selectionError}</p>}

      {sourceRefs.map((reference) => {
        const linkedSource = availableSources.find((source) => source._id === reference.sourceId);
        const linkedBinding = reference.propName
          ? bindings.find((binding) => binding.propName === reference.propName)
          : bindings.length === 1 ? bindings[0] : undefined;
        const linkedCapabilityChips = linkedSource?.capabilities ? describeCapabilities(linkedSource.capabilities) : [];
        const key = `${reference.sourceId}:${reference.propName ?? ''}:${reference.itemId ?? ''}`;
        if (!linkedSource) return (
          <div key={key} className="border-t border-[color:var(--ui-item-border)] px-4 py-3">
            <p className="text-xs text-amber-600 dark:text-amber-400">The linked source is unavailable. Choose another source or unlink it to use sample data.</p>
            <button type="button" onClick={() => handleUnlink(reference)} className="mt-2 text-xs font-medium text-[var(--color-accent)]">Unlink source</button>
          </div>
        );
        return (
        <div key={key} className="border-t border-[color:var(--ui-item-border)] px-3 py-3">
          <div className="rounded-lg border border-[color:var(--ui-accent-soft)] bg-[var(--ui-accent-soft)] p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-medium uppercase tracking-wide text-[var(--color-accent)]">Linked source</div>
                <div className="mt-0.5 truncate text-sm font-medium text-[var(--ui-text)]">{linkedSource.name}</div>
                <div className="truncate text-xs text-[var(--ui-text-muted)]">{linkedSource.url}</div>
              </div>
              <div className="flex flex-shrink-0 items-center gap-1">
                {onViewSource && (
                  <button
                    type="button"
                    onClick={() => onViewSource(reference.sourceId)}
                    className="rounded px-2 py-1 text-xs font-medium text-[var(--color-accent)] transition-colors hover:bg-[var(--ui-item-hover)]"
                  >
                    View source
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleUnlink(reference)}
                  aria-label={sourceRefs.length > 1 ? `Unlink ${linkedSource.name}` : undefined}
                  className="rounded px-2 py-1 text-xs font-medium text-[var(--ui-text-muted)] transition-colors hover:bg-[var(--ui-item-hover)] hover:text-[var(--ui-text)]"
                >
                  {linkedBinding?.unlinkLabel ?? 'Unlink'}
                </button>
              </div>
            </div>
            {linkedCapabilityChips.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {linkedCapabilityChips.map((chip) => (
                  <span
                    key={chip}
                    className="rounded-full border border-[color:var(--ui-item-border)] bg-[var(--ui-item-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ui-text-muted)]"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            )}
            {linkedSource.description && (
              <div className="mt-2 text-xs text-[var(--ui-text-muted)]">{linkedSource.description}</div>
            )}
          </div>
        </div>
        );
      })}

      {expanded && (
        <div className="px-4 pb-4 space-y-2 border-t border-[color:var(--ui-item-border)] pt-3">
          <p className="text-xs text-[var(--ui-text-muted)] mb-2">
            {bindings.every((binding) => binding.mode === 'reference')
              ? 'Choose a saved source. Changes to its data update this widget.'
              : 'Pick a source from your library to link to this widget. The URL will stay in sync when you update the source.'}
          </p>
          {!sourceRef && !hasCustomSource && (
            <p className="text-xs text-[var(--ui-text-muted)]">
              Sample data is shown until you choose a source. No connection is needed to try the widget.
            </p>
          )}
          {hasCustomSource && (
            <p className="text-xs text-[var(--ui-text-muted)]">
              This widget uses a custom source. Choose a saved source to manage the connection from Sources.
            </p>
          )}
          {hint && (
            <p className="text-xs text-[var(--color-accent)] mb-2">{hint}</p>
          )}

          <div className="max-h-64 overflow-y-auto space-y-1">
            {pickerSources.map(({ source, binding, meets, reason }) => {
              const chips = source.capabilities ? describeCapabilities(source.capabilities) : [];
              return (
                <button
                  key={source._id}
                  type="button"
                  onClick={() => handlePickSource(binding, source)}
                  disabled={!meets}
                  title={!meets && reason ? reason : undefined}
                  className={`w-full text-left p-2 rounded-lg flex items-start gap-3 transition-colors ${
                    !meets ? 'cursor-not-allowed opacity-60' : ''
                  } hover:bg-[var(--ui-item-hover)]`}
                >
                  <div className="w-8 h-8 mt-0.5 rounded flex items-center justify-center flex-shrink-0 overflow-hidden bg-[var(--ui-item-bg)]">
                    {source.sourceType === 'image' ? (
                      <img src={source.url} alt="" className="w-full h-full object-cover" />
                    ) : source.metadata?.thumbnailUrl ? (
                      <img src={source.metadata.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[10px] font-medium uppercase text-[var(--ui-text-muted)]">{source.sourceType.slice(0, 3)}</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium truncate text-[var(--ui-text)]">{source.name}</span>
                    </div>
                    {chips.length > 0 ? (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {chips.map((chip) => (
                          <span
                            key={chip}
                            className="rounded-full bg-[var(--ui-item-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ui-text-muted)] border border-[color:var(--ui-item-border)]"
                          >
                            {chip}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs truncate text-[var(--ui-text-muted)]">{source.url}</div>
                    )}
                    {!meets && reason && (
                      <div className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">⚠ {reason}</div>
                    )}
                  </div>
                </button>
              );
            })}
            {pickerSources.length === 0 && (
              <div className="py-2 text-xs text-[var(--ui-text-muted)]">
                {linkedSource ? 'No other compatible sources available.' : 'No compatible sources saved yet.'}
              </div>
            )}
          </div>
        </div>
      )}

      {openSourcePicker && (
        <div className="flex flex-wrap gap-2 border-t border-[color:var(--ui-item-border)] px-4 py-3">
          <button type="button" onClick={() => openPicker('store')} className="rounded-lg border border-[color:var(--ui-item-border)] px-3 py-2 text-xs font-medium text-[var(--color-accent)] hover:bg-[var(--ui-item-hover)]">
            Browse source store
          </button>
          <button type="button" onClick={() => openPicker('create')} className="rounded-lg border border-[color:var(--ui-item-border)] px-3 py-2 text-xs font-medium text-[var(--ui-text)] hover:bg-[var(--ui-item-hover)]">
            Add source
          </button>
        </div>
      )}
    </div>
  );
}

