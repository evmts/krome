<script lang="ts">
  import { classifyValue, columnsOf, formatObject, formatPrimitive } from "../lib/block-format.js";

  let { block }: { block: Record<string, unknown> } = $props();
</script>

<table aria-label="Latest block" class="block-table" data-testid="block-table">
  <thead>
    <tr>
      <th>Field</th>
      <th>Value</th>
    </tr>
  </thead>
  <tbody>
    {#each Object.entries(block) as [key, value] (key)}
      {@const kind = classifyValue(value)}
      <tr>
        <th scope="row" class="key">{key}</th>
        <td class="value">
          {#if kind === "empty-array"}
            <em>Empty Array</em>
          {:else if kind === "object-array"}
            {@const rows = value as Record<string, unknown>[]}
            {@const columns = columnsOf(rows)}
            <!-- Nested table for an array of objects (e.g. withdrawals) -->
            <div class="scroll"><table class="nested-table" aria-label={key}>
              <thead>
                <tr>
                  {#each columns as column}
                    <th>{column}</th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each rows as row}
                  <tr>
                    {#each columns as column}
                      <td>{typeof row[column] === "object" && row[column] !== null ? formatObject(row[column]) : formatPrimitive(row[column])}</td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table></div>
          {:else if kind === "primitive-array"}
            <!-- List for an array of primitives (e.g. transaction hashes) -->
            <ul class="array-list">
              {#each value as unknown[] as item}
                <li>{typeof item === "object" && item !== null ? formatObject(item) : formatPrimitive(item)}</li>
              {/each}
            </ul>
          {:else if kind === "object"}
            <pre>{formatObject(value)}</pre>
          {:else}
            {formatPrimitive(value)}
          {/if}
        </td>
      </tr>
    {/each}
  </tbody>
</table>

<style>
  .block-table {
    grid-column: 1 / -1;
    table-layout: fixed;
    width: 100%;
    border-collapse: collapse;
    font-size: .875rem;
    background: white;
    overflow-wrap: anywhere;
  }
  th, td {
    border: 1px solid var(--edge, #d1dfe7);
    padding: .7rem;
    text-align: left;
    vertical-align: top;
  }
  th { font-weight: 600; }
  .block-table > thead > tr > th:first-child { width: 26%; }
  thead { background: #e4f1f4; }
  tbody tr:nth-child(even) { background: #f6f9fb; }
  tbody tr:hover { background: #edf6f8; }
  .value { font: .8125rem/1.55 ui-monospace, monospace; }
  .scroll { overflow-x: auto; }
  .nested-table { border-collapse: collapse; min-width: 100%; }
  .nested-table :is(td, th) { min-width: 8rem; padding: .45rem; }
  pre { white-space: pre-wrap; margin: 0; font: inherit; }
  .array-list { list-style: none; margin: 0; padding: 0; }
  li + li { margin-top: .5rem; }
</style>
