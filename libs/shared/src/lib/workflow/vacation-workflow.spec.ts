import { describe, expect, it } from 'vitest';
import {
  deriveStatus,
  InvalidWorkflowTransitionError,
  isFinal,
  nextState,
} from './vacation-workflow.js';

describe('vacation workflow', () => {
  it('Submit without substitute → PendingManager', () => {
    expect(nextState('Submitted', 'submit', { hasSubstitute: false })).toBe(
      'PendingManager',
    );
  });
  it('Submit with substitute → PendingSubstitute', () => {
    expect(nextState('Submitted', 'submit', { hasSubstitute: true })).toBe(
      'PendingSubstitute',
    );
  });
  it('Substitute accept → PendingManager', () => {
    expect(nextState('PendingSubstitute', 'substitute_accept')).toBe(
      'PendingManager',
    );
  });
  it('Substitute decline → Draft', () => {
    expect(nextState('PendingSubstitute', 'substitute_decline')).toBe('Draft');
  });
  it('Manager approve (no HR) → Approved', () => {
    expect(nextState('PendingManager', 'manager_approve')).toBe('Approved');
  });
  it('Manager approve (with HR) → PendingHr', () => {
    expect(nextState('PendingManager', 'manager_approve_with_hr')).toBe(
      'PendingHr',
    );
  });
  it('HR confirm → Approved', () => {
    expect(nextState('PendingHr', 'hr_confirm')).toBe('Approved');
  });
  it('HR reject → Rejected', () => {
    expect(nextState('PendingHr', 'hr_reject')).toBe('Rejected');
  });
  it('Cancel from PendingManager → Cancelled', () => {
    expect(nextState('PendingManager', 'cancel')).toBe('Cancelled');
  });
  it('Cannot cancel an approved request without vacation context', () => {
    expect(() => nextState('Approved', 'cancel')).toThrow(
      InvalidWorkflowTransitionError,
    );
  });
  it('Can cancel an approved vacation whose first calendar day is tomorrow locally', () => {
    expect(
      nextState('Approved', 'cancel', {
        hasSubstitute: false,
        approvedVacation: {
          from: new Date('2026-05-04T00:00:00.000Z'),
          today: '2026-05-03',
        },
      }),
    ).toBe('Cancelled');
  });
  it.each(['2026-05-04', '2026-05-05'])(
    'Cannot cancel an approved vacation on or after its first local day (%s)',
    (today) => {
      expect(() =>
        nextState('Approved', 'cancel', {
          hasSubstitute: false,
          approvedVacation: {
            from: new Date('2026-05-04T00:00:00.000Z'),
            today,
          },
        }),
      ).toThrow(InvalidWorkflowTransitionError);
    },
  );
  it.each(['Rejected', 'Cancelled'] as const)(
    'Cannot cancel a %s vacation',
    (state) => {
      expect(() =>
        nextState(state, 'cancel', {
          hasSubstitute: false,
          approvedVacation: {
            from: new Date('2026-05-04T00:00:00.000Z'),
            today: '2026-05-03',
          },
        }),
      ).toThrow(InvalidWorkflowTransitionError);
    },
  );
  it('Invalid transitions throw', () => {
    expect(() => nextState('PendingManager', 'substitute_accept')).toThrow(
      InvalidWorkflowTransitionError,
    );
  });
  it('isFinal recognises terminal states', () => {
    expect(isFinal('Approved')).toBe(true);
    expect(isFinal('Rejected')).toBe(true);
    expect(isFinal('Cancelled')).toBe(true);
    expect(isFinal('PendingManager')).toBe(false);
  });
  it('deriveStatus collapses to display status', () => {
    expect(deriveStatus('PendingManager')).toBe('Submitted');
    expect(deriveStatus('Approved')).toBe('Approved');
    expect(deriveStatus('Rejected')).toBe('Rejected');
    expect(deriveStatus('Cancelled')).toBe('Cancelled');
  });
  it.each([
    'manager_approve',
    'manager_approve_with_hr',
    'manager_reject',
    'manager_return',
    'hr_confirm',
    'hr_reject',
    'substitute_accept',
    'substitute_decline',
    'submit',
  ] as const)('a pending correction prompt cannot apply "%s"', (event) => {
    expect(() =>
      nextState('PendingEmployee', event, { hasSubstitute: false }),
    ).toThrow(InvalidWorkflowTransitionError);
  });
  it('a pending correction prompt can be cancelled via the existing path', () => {
    expect(nextState('PendingEmployee', 'cancel')).toBe('Cancelled');
  });
  it('an answered correction prompt is final and not cancelable', () => {
    expect(isFinal('Answered')).toBe(true);
    expect(deriveStatus('Answered')).toBe('Answered');
    for (const event of [
      'cancel',
      'manager_approve',
      'manager_return',
      'hr_confirm',
      'submit',
    ] as const) {
      expect(() =>
        nextState('Answered', event, { hasSubstitute: false }),
      ).toThrow(InvalidWorkflowTransitionError);
    }
  });
});
