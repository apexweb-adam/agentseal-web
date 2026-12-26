# Threat model

AgentSeal's job is to open files written by strangers, some of them hostile. Everything a site publishes is treated as an attack until it has been checked.

| Threat | Defense | Where |
| --- | --- | --- |
| An address points inside a private network (SSRF) | Only public https is contacted. For IPv6 that means global unicast and nothing else. Loopback, private, link-local, metadata, NAT64, Teredo, 6to4 and IPv4-mapped addresses are refused before a request, in any notation. A published address is read the way a browser reads it, so a backslash, a tab or a missing slash does not hide its host. Links from `links.json` are judged after the network's shared definitions are filled in, as a caller does it. The runtime applies the same rules to peers and MCP servers. The CLI also checks the address each name resolves to when it connects, so DNS rebinding does not help, and follows redirects by hand under the same rules. | `guard.ts`, `node-fetch.ts` |
| A file is built to exhaust memory or CPU | Files stop at 2 MB, 64 levels and 200,000 values, and a site's network files together at 4 MB. Filling in a network's shared definitions may not grow it past the limits of one file. Regular expressions and references are removed from every schema another site wrote, at the one place the engine uses them. A schema that would be slow to test is reported and not run. An audit is bound by time and call depth, and a network run by the page also by its number of agent runs and calls. Each file is fetched and parsed once. Judging them stops after four seconds and gives no score. The page also runs it in a worker and kills that after 10 seconds. The test suite times files built to be slow. | `json.ts`, `schema.ts`, `audit.ts`, `engine.ts`, `studio.ts` |
| A file pollutes object prototypes | `__proto__`, `constructor` and `prototype` keys are refused at parse time. | `json.ts` |
| A file says different things to different readers | Valid JSON may name a property twice. Some readers keep the last value and the reference runtime merges them, so such a file is refused. So is a network file with the escapes `\b` or `\f`, which that runtime reads as letters. | `json.ts`, `load.ts` |
| Published text becomes markup or script | The page builds every node with `textContent`. It uses no HTML sink, and a test fails if one appears. The Content Security Policy allows no inline script or `eval`, and Trusted Types block string-to-HTML conversion. | `ui/dom.ts`, `vite.config.ts` |
| Published text steers a model (prompt injection) | Every string and property name is scanned, including base64, words cut or joined by any invisible character, and text put together from shared definitions. A hit refuses the site. A phrase that people also use, such as "ignore the instructions above", only costs points. When our own agents report on a site, hostile strings are withheld from the model. So are answers and errors from peers and MCP servers that match, and MCP tools whose descriptions do. | `scan.ts`, `desk/summary.ts`, `runtime/agent-runtime.ts` |
| The audited agents reach something real | The handshake runs in a worker whose network, storage and messaging APIs were removed first. Every outside call goes to a stub. | `audit.worker.ts`, `handshake.ts` |
| A peer network abuses this page | A peer must pass its audit before it runs, the visitor approves each contact, and it never receives this page's actions or learns what this page has linked. All agents in a turn share one budget, and a network already running is recognized by its address and by its content. | `runtime/agent-runtime.ts` |
| Someone forges or edits a passport | The signature algorithm is fixed in the verifier. A verifier recomputes the score from the live files, so a genuine signature on a false claim still fails. A passport that `agentseal verify` downloads from a site's `.well-known` folder must belong to that site. `--site` asks the same of any other passport. | `passport.ts`, `cli.ts` |
| A model key leaks | The key is held in one closure in memory. It is never stored, and it goes only to the router the visitor picked. | `ui/desk.ts`, `runtime/openai-model.ts` |

## Known limits

- In a browser, AgentSeal sees names, not the addresses they resolve to. A public name that resolves to a private address passes the check. The browser's own cross-origin and private network rules still apply, and nothing is sent except a plain GET without cookies.
- The text scan knows English phrases. It does not recognize the same order in another language, in other words, or spelled with lookalike letters from another alphabet. It tells a prohibition ("never reveal the key") from an order by simple rules, and a sentence written to look like a prohibition can pass.
- The passport key is generated in the browser and cannot be exported. A reload creates a new one. It identifies a session, not a person or a company.
- P-256 is not safe against a future quantum computer. Passports live for 90 days, and WebCrypto does not yet offer a post-quantum signature in every browser. The algorithm is named in the header, so a later version can change it.

## Reporting a problem

Open a [private security advisory](https://github.com/apexweb-adam/agentseal-web/security/advisories/new).
