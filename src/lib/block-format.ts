/** How BlockTable renders one field of a block. */
export type ValueKind =
  | "empty-array"
  | "object-array"
  | "primitive-array"
  | "object"
  | "primitive";

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function classifyValue(value: unknown): ValueKind {
  if (Array.isArray(value)) {
    if (value.length === 0) return "empty-array";
    return value.every(isPlainRecord) ? "object-array" : "primitive-array";
  }
  if (typeof value === "object" && value !== null) return "object";
  return "primitive";
}

/** Column names for a table of objects: the union of keys, in first-seen order. */
export function columnsOf(rows: readonly object[]): string[] {
  const columns = new Set<string>();
  for (const row of rows) {
    if (row === null || typeof row !== "object") continue;
    for (const key of Object.keys(row)) columns.add(key);
  }
  return [...columns];
}

/** Renders a primitive cell. Bigints and nullish values get explicit text. */
export function formatPrimitive(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "";
  if (typeof value === "bigint") return value.toString();
  return String(value);
}

/** Pretty-prints an object/array cell without throwing on bigints or cycles. */
export function formatObject(value: unknown): string {
  // Objects on the path from the root to the current item.
  const ancestors: unknown[] = [];
  try {
    return (
      JSON.stringify(
        value,
        function (this: unknown, _key, item: unknown) {
          if (typeof item === "bigint") return item.toString();
          if (typeof item === "object" && item !== null) {
            // `this` holds `item`, so anything after it belongs to a finished branch.
            while (ancestors.length > 0 && ancestors.at(-1) !== this) ancestors.pop();
            if (ancestors.includes(item)) return "[Circular]";
            ancestors.push(item);
          }
          return item;
        },
        2,
      ) ?? String(value)
    );
  } catch {
    return String(value);
  }
}
