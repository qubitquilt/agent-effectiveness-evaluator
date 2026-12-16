import fs from "node:fs";

const script = `#!/bin/sh
export GENERATED_RETRIES=\${GENERATED_RETRIES:-3}
export GENERATED_TIMEOUT=\${GENERATED_TIMEOUT:-30}
`;

fs.writeFileSync("runner.sh", script);

export { script };
