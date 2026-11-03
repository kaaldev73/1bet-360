// Rows to and from Dataverse through the Web API. Dataverse applies the user's security role, so each user
// only gets the rows they may read, and only a Lead may create or delete planned allocations.
// Not covered by tests: check it by hand in the dev environment.

import { COLUMNS, ENTITY_SETS, LOOKUPS } from './schema';
import type { RowStore, RowWrite, Table, Tables, WriteTable } from './schema';

const PAGE_SIZE = 5000;
const API = '/api/data/v9.2';

export function webApiStore(webAPI: ComponentFramework.WebApi): RowStore {
  return {
    async rows<T extends Table>(table: T): Promise<Tables[T][]> {
      const rows: Tables[T][] = [];
      let options: string | undefined = `?$select=${COLUMNS[table].join(',')}`;
      while (options) {
        const page: ComponentFramework.WebApi.RetrieveMultipleResponse =
          await webAPI.retrieveMultipleRecords(table, options, PAGE_SIZE);
        rows.push(...(page.entities as Tables[T][]));
        options = page.nextLink ? new URL(page.nextLink).search : undefined;
      }
      return rows;
    },

    // PCF's webAPI writes one row at a time, so a commit goes as a single $batch changeset, which Dataverse
    // applies all or nothing. The component runs inside the model-driven app, on the environment's own origin.
    async commit(writes: RowWrite[]): Promise<void> {
      if (!writes.length) return;
      const batch = `batch_${crypto.randomUUID()}`;
      const changeset = `changeset_${crypto.randomUUID()}`;
      const parts = writes.map((w, i) => [
        `--${changeset}`,
        'Content-Type: application/http',
        'Content-Transfer-Encoding: binary',
        `Content-ID: ${i + 1}`,
        '',
        ...request(w),
      ].join('\r\n'));
      const body = [
        `--${batch}`,
        `Content-Type: multipart/mixed; boundary=${changeset}`,
        '',
        ...parts,
        `--${changeset}--`,
        `--${batch}--`,
        '',
      ].join('\r\n');
      const response = await fetch(`${API}/$batch`, {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/mixed; boundary=${batch}`,
          Accept: 'application/json',
          'OData-MaxVersion': '4.0',
          'OData-Version': '4.0',
        },
        body,
      });
      const text = await response.text();
      // A failed changeset fails the batch, but check the inner responses too.
      const failed = /HTTP\/1\.1 [45]\d\d[^\r\n]*/.exec(text);
      if (!response.ok || failed) throw new Error(`Dataverse didn't save the change: ${failed?.[0] ?? response.status} ${errorMessage(text)}`);
    },
  };
}

function request(w: RowWrite): string[] {
  if ('row' in w) {
    return [
      `POST ${location.origin}${API}/${ENTITY_SETS[w.table]} HTTP/1.1`,
      'Content-Type: application/json; type=entry',
      '',
      JSON.stringify(writeShape(w.table, w.row)),
    ];
  }
  if ('update' in w) {
    return [
      `PATCH ${location.origin}${API}/${ENTITY_SETS[w.table]}(${w.id}) HTTP/1.1`,
      'Content-Type: application/json; type=entry',
      'If-Match: *', // update only: never create a record by PATCH
      '',
      JSON.stringify(writeShape(w.table, w.update)),
    ];
  }
  return [`DELETE ${location.origin}${API}/${ENTITY_SETS[w.table]}(${w.id}) HTTP/1.1`, ''];
}

// Read-shape lookups (`_obt_designer_value`) become `obt_Designer@odata.bind: "/obt_designers(<id>)"`.
function writeShape(table: WriteTable, row: object): Record<string, unknown> {
  const lookups = LOOKUPS[table];
  const body: Record<string, unknown> = {};
  for (const [column, value] of Object.entries(row)) {
    const lookup = lookups[column];
    if (!lookup) body[column] = value;
    else if (value !== null) body[`${lookup.navigation}@odata.bind`] = `/${lookup.entitySet}(${String(value)})`;
  }
  return body;
}

function errorMessage(text: string): string {
  return /"message"\s*:\s*"([^"]*)"/.exec(text)?.[1] ?? '';
}
