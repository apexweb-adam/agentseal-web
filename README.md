# AgentSeal

**Know an agentic site before your agent talks to it.**

Live: **https://apexweb-adam.github.io/agentseal-web/**

On the Open Agentic Web, one site's agent can load another site's agents and run them. Before it does, it needs an answer to a simple question: do these files work, and are they safe?

Paste a site into AgentSeal. It reads the public agent files, validates them, runs the agents in a sandbox, and gives a score from 0 to 100 with the evidence behind every point. A site that holds up gets a signed Agent Passport. It all happens in your browser, with no account, key or server.

![The AgentSeal studio after auditing a conformant shop](docs/studio.png)

## Try it in ten seconds

Open the page. The first sample is already audited and its passport verified. Then:

- **Edit a claim.** The signature check catches it.
- **Forge a perfect score.** This signs a perfect score with a brand new key. The signature is genuine, and the passport still fails, because the verifier works the score out again from the live files.
- **Relay Rewards** is a hostile sample. See what it tried and why it was refused.
- **Northwind Courier** has drifted from its own schema. Open Repair for a diff and the score it would earn.

## Why the score can be trusted without trusting us

The audit gives the same result for the same files, and a passport pins every file by SHA-256. Any verifier can repeat the audit, so AgentSeal does not have to be an authority. Self-issued passports are safe to accept for the same reason.

AgentSeal was also compared with the official conformance checker, on every site in the official directory and on sites broken on purpose. Results are in [BENCHMARKS.md](BENCHMARKS.md). [docs/METHOD.md](docs/METHOD.md) has the full rubric, how the comparison was made, and what it does not prove.

## Use it on your own site

**In CI or a terminal**

```sh
npx https://apexweb-adam.github.io/agentseal-web/agentseal-validator.tgz check https://your-site.example/ --min 90
```

**As a badge.** Save your passport as `.well-known/agent-passport.jwt`, then:

```html
<script type="module" src="https://apexweb-adam.github.io/agentseal-web/badge.js"></script>
<agentseal-badge></agentseal-badge>
```

The badge verifies the passport in each visitor's browser. If your files change, it says so. It looks in the page's own folder first and then in each folder above. Set `site="https://your-site.example/"` to name the folder yourself.

**As a library.** See [packages/validator](packages/validator/README.md).

## AgentSeal is an agentic site too

It publishes [`agent-manifest.json`](https://apexweb-adam.github.io/agentseal-web/agent-manifest.json) and [`agent-network.json`](https://apexweb-adam.github.io/agentseal-web/agent-network.json), and its own [browser runtime](src/runtime/agent-runtime.ts) executes them:

```
agentseal_desk
├── manifest_inspector      inspect_site, get_audit_state
├── capability_handshake    run_handshake
├── passport_issuer         issue_passport (asks first), verify_passport
└── audited_site            the site on the bench, once it passes and you agree
```

With no key, a fixed offline planner drives those agents, and the page says so. Add your own key for Otari, OpenAI, OpenRouter or a compatible router and a language model drives the same files. The key stays in memory.

`npm run publish-site` builds the site, runs every test and the official file check on it, and only then puts it on the `gh-pages` branch.

## Work on it

Needs Node 22.18 or newer.

```sh
npm ci --ignore-scripts
npm run dev                         # http://127.0.0.1:5173
npm run typecheck && npm test
npm run build                       # page, runtime, badge, CLI tarball
npm run e2e                         # headless Chromium at 1280 and 375 px
npm run bench                       # times the built page and the library, rewrites BENCHMARKS.md
node scripts/official.ts <agentic-web checkout>
npm run publish-site -- <agentic-web checkout>   # every check above, then the gh-pages branch
```

| Path | What is there |
| --- | --- |
| `packages/validator` | Schemas, guards, engine, handshake, scoring, passports, CLI |
| `src/runtime` | Browser runtime for any Open Agentic Web network |
| `src/desk` | AgentSeal's own site actions and offline planner |
| `src/badge` | The `<agentseal-badge>` element |
| `src/ui`, `src/studio.ts` | The page |
| `scripts` | Build, samples, browser test, comparison with the official checker |

The threat model is in [docs/SECURITY.md](docs/SECURITY.md).

## License

Apache-2.0. The specification and official checker belong to [their authors](https://github.com/cognizant-ai-labs/agentic-web). AgentSeal is not affiliated with them.
