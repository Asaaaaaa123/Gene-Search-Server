import '@testing-library/jest-dom'; // matcher types (jest.setup.js loads the matchers)
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ExportMenu } from '@/components/ivcca/Chart';

const exportButton = () => screen.getByRole('button', { name: /Export/ });

async function failPdfExport() {
  fireEvent.click(exportButton());
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: /PDF document/ }));
  });
}

describe('ExportMenu', () => {
  it('offers PNG, SVG and PDF', async () => {
    const onExport = jest.fn();
    render(<ExportMenu onExport={onExport} />);
    fireEvent.click(exportButton());
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'PNG image3× resolution',
      'SVG vectorfor papers',
      'PDF documentvector',
    ]);
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: /SVG vector/ }));
    });
    expect(onExport).toHaveBeenCalledWith('svg');
  });

  it('shows a failed export until the menu is used again, so it never covers the menu', async () => {
    const onExport = jest.fn().mockRejectedValueOnce(new Error('svg2pdf failed')).mockResolvedValue(undefined);
    render(<ExportMenu onExport={onExport} />);
    await failPdfExport();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Could not save the PDF: svg2pdf failed');
    // Below the menu's list (z-40), should an error arrive while the menu is open.
    expect(alert).toHaveClass('z-30');

    fireEvent.click(screen.getByText(/Could not save/)); // the message itself can be clicked (and selected)
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.click(exportButton());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: /PNG image/ }));
    });
    expect(onExport).toHaveBeenLastCalledWith('png');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('dismisses the error with its close button', async () => {
    render(<ExportMenu onExport={jest.fn().mockRejectedValue(new Error('no SVG'))} />);
    await failPdfExport();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss export error' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the notice an export reports (not as an error) until the menu is used again', async () => {
    const onExport = jest.fn().mockResolvedValue({ notice: 'This PDF holds an image of the chart.' });
    render(<ExportMenu onExport={onExport} />);
    fireEvent.click(exportButton());
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: /PDF document/ }));
    });
    expect(screen.getByRole('status')).toHaveTextContent('This PDF holds an image of the chart.');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(exportButton()); // opening the menu again dismisses it
    expect(screen.queryByRole('status')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: /PDF document/ }));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss export notice' }));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
