// Rows from Dataverse through the PCF Web API. Dataverse applies the user's security role, so each user
// only gets the rows they may read. Not covered by tests: check it by hand in the dev environment.

import { COLUMNS } from './schema';
import type { RowSource, Table, Tables } from './schema';

const PAGE_SIZE = 5000;

export function webApiRows(webAPI: ComponentFramework.WebApi): RowSource {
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
  };
}
