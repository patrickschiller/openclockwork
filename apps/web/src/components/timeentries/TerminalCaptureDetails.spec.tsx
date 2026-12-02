import { fireEvent, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { renderWithProviders } from '../../test-utils';
import { TerminalCaptureDetails } from './TerminalCaptureDetails';

const reviewTerminalCapture = vi.hoisted(() => vi.fn());
vi.mock('../../api/client', () => ({ api: { reviewTerminalCapture } }));

it('submits the actual missing pause duration and start decision with the current revision', async () => {
  reviewTerminalCapture.mockResolvedValue({});
  const { container } = renderWithProviders(
    <TerminalCaptureDetails
      review={{ id: 'entry', revision: 8 }}
      capture={{
        originalClockIn: '2026-11-25T05:40:00Z',
        originalClockOut: '2026-11-25T14:47:00Z',
        assessedClockIn: '2026-11-25T06:00:00Z',
        startFinding: 'early',
        pauseAction: null,
        pauses: [
          {
            originalStart: '2026-11-25T12:00:00Z',
            originalEnd: null,
            correctedEnd: null,
            assessedStart: '2026-11-25T12:00:00Z',
            assessedEnd: null,
            kind: 'actual',
            outsideTolerance: false,
          },
        ],
      }}
    />,
  );
  fireEvent.click(container.querySelector('summary')!);
  const submit = screen.getByRole('button', {
    name: 'Terminalstempel prüfen',
  }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.change(screen.getByRole('combobox'), {
    target: { value: 'use-original' },
  });
  fireEvent.change(
    screen.getByLabelText('Tatsächliche Pausendauer in Minuten'),
    { target: { value: '30' } },
  );
  fireEvent.change(screen.getByLabelText('Begründung der Prüfung'), {
    target: { value: 'Abgeglichen' },
  });
  fireEvent.click(submit);
  await waitFor(() =>
    expect(reviewTerminalCapture).toHaveBeenCalledWith('entry', {
      revision: 8,
      reason: 'Abgeglichen',
      startDecision: 'use-original',
      pauseEnd: '2026-11-25T12:30:00.000Z',
    }),
  );
});
