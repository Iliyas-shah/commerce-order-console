import { z } from 'zod';
import { validationError } from '../errors.js';

export interface OrderLine {
  productId: number;
  qty: number;
}

const MAX_QTY_PER_LINE = 1000;

const orderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        qty: z.number().int().positive().max(MAX_QTY_PER_LINE),
      }),
    )
    .min(1, 'An order needs at least one item'),
});

/** Merges duplicate product lines by summing quantities. */
export function mergeLines(lines: OrderLine[]): OrderLine[] {
  const merged = new Map<number, number>();
  for (const { productId, qty } of lines) {
    merged.set(productId, (merged.get(productId) ?? 0) + qty);
  }
  return [...merged].map(([productId, qty]) => ({ productId, qty }));
}

/** Validates raw input and returns merged lines, or throws a 400 AppError. */
export function parseOrderInput(input: unknown): OrderLine[] {
  const result = orderSchema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    const text = details.map((d) => `${d.path || 'body'}: ${d.message}`).join('; ');
    throw validationError(`Invalid order: ${text}`, details);
  }
  return mergeLines(result.data.items);
}