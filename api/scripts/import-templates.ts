/* The blank import templates, as files for the owner to fill offline
   (docs/templates/), made by the same code the API serves them from - so a
   file there cannot teach a column the import does not read. Run again
   whenever a template's columns change; importTemplates.test.ts fails while
   a file there differs from what the API serves.

     Where: this PC, in api/          npm run templates                      */
import { mkdirSync, writeFileSync } from "node:fs";
import { templateXlsx } from "../src/importFiles.ts";
import { ALL_TEMPLATES } from "../src/modules/admin/importFields.ts";

const out = new URL("../../docs/templates/", import.meta.url);
mkdirSync(out, { recursive: true });
for (const spec of Object.values(ALL_TEMPLATES)) {
  writeFileSync(new URL(`${spec.filename}.xlsx`, out), await templateXlsx(spec));
  console.log(`docs/templates/${spec.filename}.xlsx`);
}
