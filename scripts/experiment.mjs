// Runs the full experiment and saves the numbers shown on the site: node scripts/experiment.mjs
import { writeFile } from "node:fs/promises";
import { experiment, SETUP } from "../src/frontend/experiment.js";

const result = JSON.stringify(experiment(), null, 2);
await writeFile(new URL("../src/frontend/experiment-result.js", import.meta.url),
  `// Made by scripts/experiment.mjs with ${SETUP.students} virtual students. Do not edit by hand.\nexport const RESULT = ${result};\n`);
console.log(result);
