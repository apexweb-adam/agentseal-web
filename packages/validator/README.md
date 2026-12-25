# agentseal-validator

Checks an [Open Agentic Web](https://github.com/cognizant-ai-labs/agentic-web) site, runs its agents in a sandboxed handshake, and signs or verifies Agent Passports. It works in Node 22+ and in browsers, and has one dependency.

The package is not on the npm registry yet. Install the tarball that the project site serves:

```sh
npm install https://apexweb-adam.github.io/agentseal-web/agentseal-validator.tgz
```

## Command line

```sh
npx https://apexweb-adam.github.io/agentseal-web/agentseal-validator.tgz check https://your-site.example/
```

| Command | What it does |
| --- | --- |
| `check <url> [--json] [--min <score>]` | Audits a site |
| `keygen <file>` | Makes an ES256 key that only you can read |
| `seal <url> --key <file> [--out <file>]` | Audits a site and signs a passport |
| `verify <file or url> [--site <url>] [--offline]` | Checks a passport and recomputes its score. A passport downloaded from a site's `.well-known` folder must belong to that site |

`--local` allows http and private addresses for the site you name, for use on your own machine. With `verify`, name it with `--site`.

Exit codes: 0 when the site passes, 1 when it is refused, falls below `--min` or its passport does not hold, and 2 when the command could not run.

In CI:

```yaml
- run: npx --yes https://apexweb-adam.github.io/agentseal-web/agentseal-validator.tgz check https://your-site.example/ --min 90
```

## Library

```ts
import { auditSite, createIssuer, issuePassport, verifyPassport } from 'agentseal-validator';

const { report } = await auditSite('https://your-site.example/');
for (const check of report.checks) console.log(check.id, check.status, `${check.earned}/${check.weight}`);

const { jwt } = await issuePassport(report, await createIssuer());
const { verdict } = await verifyPassport(jwt); // 'valid' | 'stale' | 'expired' | 'invalid'
```

In Node, pass a `fetch` that resolves names safely if you audit addresses you did not choose. The command line tool does this for you.

| Export | Use |
| --- | --- |
| `auditSite`, `evaluate`, `RULES` | Audit an address, or files you already loaded |
| `manifestSchema`, `networkSchema` | JSON Schema 2020-12 for the two files |
| `runHandshake`, `runNetwork` | Run a published agent network with your own model and tools |
| `checkUrl`, `parseUntrusted`, `scanText` | The guards, one by one |
| `draftRepair` | Suggested edits, and the score they would earn |

Apache-2.0
