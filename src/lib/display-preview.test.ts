import { describe, expect, it } from 'vitest'
import { normalizeConfig } from './config'
import { DISPLAY_WIDGET_MARGIN, resolveDisplayPreviewMetrics } from './display-preview'

describe('preview spacing', () => {
  it('matches the display at any size', () => {
    const widgetMargin = DISPLAY_WIDGET_MARGIN
    expect(resolveDisplayPreviewMetrics({ displayHeight: 1080, widgetMargin }).gridMargin).toBe(DISPLAY_WIDGET_MARGIN)
    expect(resolveDisplayPreviewMetrics({ displayHeight: 540, widgetMargin }).gridMargin).toBe(DISPLAY_WIDGET_MARGIN / 2)
  })

  it('has none when the display has no gaps', () => {
    expect(resolveDisplayPreviewMetrics({ displayHeight: 540, gapless: true }).gridMargin).toBe(0)
  })

  it('keeps the setting in a saved config, and only when it is on', () => {
    expect(normalizeConfig({ layout: [], gapless: true }).gapless).toBe(true)
    expect(normalizeConfig({ layout: [], gapless: 'yes' }).gapless).toBeUndefined()
  })
})
