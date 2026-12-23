import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DisplayRenderer } from './DisplayRenderer'

vi.mock('./WidgetRenderer', () => ({
  default: ({ widget }: { widget: { id: string } }) => (
    <div data-testid={`widget-${widget.id}`} />
  ),
}))

class ResizeObserverMock {
  observe() {}
  disconnect() {}
}

describe('DisplayRenderer stacking', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('applies explicit z-indexes and array-index fallbacks to overlapping widgets', () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock)

    render(
      <DisplayRenderer
        config={{
          layout: [
            {
              id: 'explicit',
              type: 'clock',
              x: 0,
              y: 0,
              w: 4,
              h: 3,
              zIndex: 9,
            },
            {
              id: 'legacy',
              type: 'notice',
              x: 0,
              y: 0,
              w: 4,
              h: 3,
            },
          ],
        }}
      />,
    )

    expect(screen.getByTestId('widget-explicit').parentElement?.style.zIndex).toBe('9')
    expect(screen.getByTestId('widget-legacy').parentElement?.style.zIndex).toBe('1')
  })

  it('veils the layout and shows the holding screen with the logo when the display is coming soon', () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock)

    const { container } = render(
      <DisplayRenderer
        config={{
          comingSoon: true,
          logo: { type: 'svg', value: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
          layout: [{ id: 'clock', type: 'clock', x: 0, y: 0, w: 4, h: 3 }],
        }}
      />,
    )

    expect(screen.getByText('Coming Soon')).toBeTruthy()
    const veil = container.querySelector('[data-coming-soon-veil="true"]') as HTMLElement
    expect(veil.style.filter).toContain('blur')
    expect(veil.contains(screen.getByTestId('widget-clock'))).toBe(true)
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
  })

  it('renders no holding screen for a normal display', () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock)
    const { container } = render(
      <DisplayRenderer config={{ layout: [{ id: 'clock', type: 'clock', x: 0, y: 0, w: 4, h: 3 }] }} />,
    )
    expect(screen.queryByText('Coming Soon')).toBeNull()
    expect(container.querySelector('[data-coming-soon-veil]')).toBeNull()
  })

  it('lets widgets touch, and overlap by a screen pixel, when the display has no gaps', () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(960)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(540)
    const layout = [
      { id: 'left', type: 'clock', x: 0, y: 0, w: 6, h: 8 },
      { id: 'right', type: 'clock', x: 6, y: 0, w: 6, h: 8 },
    ]
    const box = (id: string) => screen.getByTestId(`widget-${id}`).parentElement!.style

    const { container, rerender } = render(<DisplayRenderer config={{ layout }} />)
    expect(container.querySelector('[data-gapless]')).toBeNull()
    expect(box('left').padding).toBe('4px')
    expect(box('left').width).toBe('960px')

    rerender(<DisplayRenderer config={{ layout, gapless: true }} />)
    expect(container.querySelector('[data-gapless]')).not.toBeNull()
    expect(box('left').padding).toBe('0px')
    // Half scale, so one screen pixel is two of the design's.
    expect([box('left').left, box('left').width]).toEqual(['-2px', '964px'])
    expect([box('right').left, box('right').width]).toEqual(['960px', '962px'])
    vi.restoreAllMocks()
  })
})
