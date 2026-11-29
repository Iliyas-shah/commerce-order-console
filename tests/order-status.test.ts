import { describe, it, expect } from 'vitest';
import {
  ORDER_ACTIONS,
  ORDER_STATUSES,
  allowedActions,
  allowedFrom,
  isOrderAction,
  isOrderStatus,
  nextStatus,
  type OrderAction,
  type OrderStatus,
} from '../src/domain/order-status.js';

const EXPECTED: Record<OrderStatus, Partial<Record<OrderAction, OrderStatus>>> = {
  PLACED: { pack: 'PACKED', cancel: 'CANCELLED' },
  PACKED: { ship: 'SHIPPED', cancel: 'CANCELLED' },
  SHIPPED: {},
  CANCELLED: {},
};

describe('order state machine', () => {
  for (const status of ORDER_STATUSES) {
    for (const action of ORDER_ACTIONS) {
      const expected = EXPECTED[status][action] ?? null;
      it(`${status} + ${action} -> ${expected ?? 'rejected'}`, () => {
        expect(nextStatus(status, action)).toBe(expected);
      });
    }
  }

  it('rejects skipping a step (PLACED cannot ship)', () => {
    expect(nextStatus('PLACED', 'ship')).toBeNull();
  });

  it('allows cancel only from PLACED or PACKED', () => {
    expect([...allowedFrom('cancel')]).toEqual(['PLACED', 'PACKED']);
  });

  it('lists valid actions per status, none for final states', () => {
    expect(allowedActions('PLACED')).toEqual(['pack', 'cancel']);
    expect(allowedActions('PACKED')).toEqual(['ship', 'cancel']);
    expect(allowedActions('SHIPPED')).toEqual([]);
    expect(allowedActions('CANCELLED')).toEqual([]);
  });

  it('recognises only real statuses and actions', () => {
    expect(isOrderStatus('PLACED')).toBe(true);
    expect(isOrderStatus('placed')).toBe(false);
    expect(isOrderAction('cancel')).toBe(true);
    expect(isOrderAction('refund')).toBe(false);
    expect(isOrderAction(undefined)).toBe(false);
  });
});