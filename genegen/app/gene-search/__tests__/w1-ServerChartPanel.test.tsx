import '@testing-library/jest-dom'; // matcher types (jest.setup.js loads the matchers)
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { ServerChartPanel } from '@/components/charts/ServerChartPanel';
import { defaultChartFormat } from '@/components/charts/format';
import { FOLD_CHANGE_SPEC } from '@/components/chemotox/chartSpecs';

type Props = ComponentProps<typeof ServerChartPanel>;

function setup(props: Partial<Props> = {}) {
  const handlers = { onChange: jest.fn(), onReset: jest.fn(), onApply: jest.fn(), onExport: jest.fn() };
  render(
    <ServerChartPanel
      title="Fold Change for Ptgs2"
      subtitle="Fold change (10 mg/kg vs control) in each organ"
      chartSrc="data:image/png;base64,iVBORw0KGgo="
      loading={false}
      exporting={null}
      spec={FOLD_CHANGE_SPEC}
      format={defaultChartFormat(FOLD_CHANGE_SPEC)}
      defaultTitle="Fold Change for Ptgs2"
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

const apply = () => screen.getByRole('button', { name: /Apply changes/ });
const save = (format: string) => screen.getByRole('button', { name: `Save as ${format}` });

describe('ServerChartPanel', () => {
  it('shows the chart beside its Appearance panel', () => {
    const { onApply, onExport, onChange } = setup();
    expect(screen.getByRole('heading', { name: 'Fold Change for Ptgs2' })).toBeInTheDocument();
    expect(screen.getByText('Fold change (10 mg/kg vs control) in each organ')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Fold Change for Ptgs2' })).toHaveAttribute('src', 'data:image/png;base64,iVBORw0KGgo=');
    expect(screen.getByRole('complementary')).toHaveClass('w-full', 'lg:w-72');
    fireEvent.click(apply());
    expect(onApply).toHaveBeenCalled();
    fireEvent.click(save('PDF'));
    expect(onExport).toHaveBeenCalledWith('pdf');
    fireEvent.change(screen.getByLabelText('Font size'), { target: { value: '16' } });
    expect(onChange.mock.calls[0][0].text.title.fontSize).toBe(16);
  });

  it('waits while the chart is drawn', () => {
    setup({ loading: true });
    expect(screen.getByText('Generating chart…')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
    expect(apply()).toBeDisabled();
    expect(save('PNG')).toBeDisabled();
  });

  it('cannot apply or save without a chart, or while a file is saved', () => {
    setup({ chartSrc: null });
    expect(screen.getByText('No chart available yet.')).toBeInTheDocument();
    expect(apply()).toBeDisabled();
    expect(save('SVG')).toBeDisabled();
  });

  it('shows the file being saved and errors', () => {
    setup({ exporting: 'svg', error: 'Could not save the SVG: Failed to generate fold change plot' });
    expect(apply()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Saving SVG' })).toHaveTextContent('…');
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save the SVG: Failed to generate fold change plot');
  });
});
