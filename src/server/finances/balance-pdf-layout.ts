/** Keeps every financial table inside the printable width, even after later edits. */
export function fitColumnWidths(widths: number[], availableWidth: number): number[] {
  if (widths.length === 0) return [];
  const positive = widths.map((width) => Math.max(1, Number.isFinite(width) ? width : 1));
  const total = positive.reduce((sum, width) => sum + width, 0);
  const factor = total > availableWidth ? availableWidth / total : 1;
  const fitted = positive.map((width) => width * factor);
  // Correct floating-point drift on the final column so the table ends exactly
  // at the right printable edge instead of painting into the margin.
  if (total > availableWidth) fitted[fitted.length - 1] = availableWidth - fitted.slice(0, -1).reduce((sum, width) => sum + width, 0);
  return fitted;
}
