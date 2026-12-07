export const SEGMENT_ENTITIES = ["contacts", "leads"] as const;
export type SegmentEntity = (typeof SEGMENT_ENTITIES)[number];

export const SEGMENT_FIELDS = [
  "name",
  "phone",
  "estado",
  "customerStatus",
  "source",
  "medium",
  "priority",
  "stageName",
  "amountCents",
  "assignedUserId",
  "archived",
  "isDraft",
] as const;
export type SegmentField = (typeof SEGMENT_FIELDS)[number];

export const SEGMENT_OPERATORS = [
  "contains",
  "equals",
  "not_equals",
  "gt",
  "lt",
  "is_empty",
  "is_not_empty",
] as const;
export type SegmentOperator = (typeof SEGMENT_OPERATORS)[number];

export type SegmentRule = {
  id: string;
  field: SegmentField;
  operator: SegmentOperator;
  value?: string | number | boolean | null;
};

export type SegmentDefinition = {
  id?: string;
  name: string;
  entity: SegmentEntity;
  match: "all" | "any";
  rules: SegmentRule[];
};

export type SegmentRow = {
  id: string;
  name: string;
  phone: string | null;
  estado: string;
  customerStatus: string | null;
  source: string | null;
  medium: string | null;
  priority: string | null;
  stageName: string | null;
  amountCents: number | null;
  assignedUserId: string | null;
  archived: boolean;
  isDraft: boolean;
};

const normalize = (value: unknown): string =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

function fieldValue(row: SegmentRow, field: SegmentField): unknown {
  if (field === "archived") return row.archived;
  if (field === "isDraft") return row.isDraft;
  if (field === "amountCents") return row.amountCents;
  return row[field];
}

function ruleMatches(row: SegmentRow, rule: SegmentRule): boolean {
  const value = fieldValue(row, rule.field);
  const expected = rule.value;
  if (rule.operator === "is_empty") return value === null || value === undefined || value === "";
  if (rule.operator === "is_not_empty") return !(value === null || value === undefined || value === "");
  if (typeof value === "number") {
    const amount = Number(expected);
    if (!Number.isFinite(amount)) return false;
    return rule.operator === "gt" ? value > amount : rule.operator === "lt" ? value < amount : value === amount;
  }
  if (typeof value === "boolean") return rule.operator === "equals" ? value === Boolean(expected) : value !== Boolean(expected);
  const actual = normalize(value);
  const target = normalize(expected);
  if (rule.operator === "contains") return actual.includes(target);
  if (rule.operator === "equals") return actual === target;
  if (rule.operator === "not_equals") return actual !== target;
  return false;
}

export function matchesSegment(row: SegmentRow, definition: SegmentDefinition): boolean {
  if (!definition.rules.length) return true;
  const results = definition.rules.map((rule) => ruleMatches(row, rule));
  return definition.match === "any" ? results.some(Boolean) : results.every(Boolean);
}
