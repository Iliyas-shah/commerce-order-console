export interface PricedLine {
  qty: number;
  unitPriceCents: number;
}

export const lineTotalCents = (line: PricedLine): number => line.qty * line.unitPriceCents;

export const orderTotalCents = (lines: PricedLine[]): number =>
  lines.reduce((sum, line) => sum + lineTotalCents(line), 0);