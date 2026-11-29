export const ORDER_STATUSES = ['PLACED', 'PACKED', 'SHIPPED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_ACTIONS = ['pack', 'ship', 'cancel'] as const;
export type OrderAction = (typeof ORDER_ACTIONS)[number];

interface Rule {
  from: readonly OrderStatus[];
  to: OrderStatus;
}

// The single source of truth for lifecycle rules.
const RULES: Record<OrderAction, Rule> = {
  pack: { from: ['PLACED'], to: 'PACKED' },
  ship: { from: ['PACKED'], to: 'SHIPPED' },
  cancel: { from: ['PLACED', 'PACKED'], to: 'CANCELLED' },
};

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (ORDER_STATUSES as readonly string[]).includes(value);
}

export function isOrderAction(value: unknown): value is OrderAction {
  return typeof value === 'string' && (ORDER_ACTIONS as readonly string[]).includes(value);
}

/** Statuses an action may start from (used by the conditional UPDATE). */
export function allowedFrom(action: OrderAction): readonly OrderStatus[] {
  return RULES[action].from;
}

/** The status an action leads to. */
export function targetStatus(action: OrderAction): OrderStatus {
  return RULES[action].to;
}

/** The new status, or null when the action is not allowed from the current status. */
export function nextStatus(current: OrderStatus, action: OrderAction): OrderStatus | null {
  return RULES[action].from.includes(current) ? RULES[action].to : null;
}

/** Actions that are valid for a status (returned by the API for the UI). */
export function allowedActions(status: OrderStatus): OrderAction[] {
  return ORDER_ACTIONS.filter((action) => RULES[action].from.includes(status));
}