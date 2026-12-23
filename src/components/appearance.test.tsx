import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { registerWidget } from '@firstform/campus-hub-widget-sdk';
import { DisplayRenderer } from './DisplayRenderer';
import { WidgetEditPanel } from './WidgetEditDialog';
import { normalizeConfig } from '../lib/config';

const theme = { primary: '#035642', accent: '#b79527', background: '#022b21' };
const counterTheme = { primary: '#035642', accent: '#8a5a00', background: '#f4f7f6' };

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  registerWidget({
    type: 'swatch',
    name: 'Swatch',
    description: '',
    icon: 'clock',
    minW: 1,
    minH: 1,
    defaultW: 2,
    defaultH: 2,
    component: ({ config, theme }) => <output>{`${(config as { name: string }).name} ${theme.background} ${theme.accent}`}</output>,
  });
});

const widget = (name: string, appearance?: unknown) => ({ id: name, type: 'swatch', x: 0, y: 0, w: 2, h: 2, props: { name }, appearance });
const draw = (tone?: 'light' | 'dark') =>
  render(
    <DisplayRenderer
      tone={tone}
      config={{
        theme,
        counterTheme,
        layout: [
          widget('follows'),
          widget('dark', { mode: 'dark' }),
          widget('light', { mode: 'light' }),
          widget('own', { light: { accent: '#aa0000' }, dark: { accent: '#ffcccc' } }),
        ],
      }}
    />,
  );

describe('display and widget colours', () => {
  it('follows the theme by default', async () => {
    draw();
    await screen.findByText('follows #022b21 #b79527');
    screen.getByText('dark #022b21 #b79527');
    screen.getByText('light #f4f7f6 #8a5a00');
    screen.getByText('own #022b21 #ffcccc');
  });

  it('changes every widget that follows it when the display turns light', async () => {
    draw('light');
    await screen.findByText('follows #f4f7f6 #8a5a00');
    screen.getByText('dark #022b21 #b79527');
    screen.getByText('light #f4f7f6 #8a5a00');
    screen.getByText('own #f4f7f6 #aa0000');
  });

  it('keeps the settings when a config is loaded', () => {
    const config = normalizeConfig({ theme, counterTheme, layout: [widget('a', { mode: 'dark', junk: 1 })] });
    expect(config.counterTheme).toEqual(counterTheme);
    expect(config.layout[0].appearance).toEqual({ mode: 'dark' });
  });

  it('reports a widget’s tone and colours, and removes them again', () => {
    const onChange = vi.fn();
    render(
      <WidgetEditPanel widgetId="a" widgetType="swatch" initialData={{ name: 'a' }} theme={theme} onChange={onChange} onSave={vi.fn()} onClose={vi.fn()} />,
    );
    const last = () => onChange.mock.lastCall?.[4];
    fireEvent.change(screen.getByLabelText('Light or dark'), { target: { value: 'light' } });
    expect(last()).toEqual({ mode: 'light' });
    fireEvent.click(screen.getByRole('switch', { name: 'Own colours' }));
    fireEvent.change(screen.getByLabelText('Background'), { target: { value: '#ffeeaa' } });
    expect(last()).toEqual({ mode: 'light', light: { background: '#ffeeaa' } });
    screen.getByText(/^a #ffeeaa/);
    fireEvent.click(screen.getByRole('button', { name: 'Reset light colours' }));
    expect(last()).toEqual({ mode: 'light' });
    fireEvent.change(screen.getByLabelText('Light or dark'), { target: { value: '' } });
    expect(last()).toBeUndefined();
  });
});
