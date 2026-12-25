# Threat model

AgentSeal's job is to open files written by strangers, some of them hostile. Everything a site publishes is treated as an attack until it has been checked.

| Threat | Defense | Where |
| --- | --- | --- |
| An address points inside a private network (SSRF) | Only public https is contacted. Loopback, private, link-local, metadata, NAT64, 6to4 and IPv4-mapped addresses are refused before a request, in any notation. The CLI also checks the address each name resolves to when it connects, so DNS rebinding does not help, and follows redirects by hand under the same rules. | `guard.ts`, `node-fetch.ts` |
| A file is built to exhaust memory or CPU | Files stop at 2 MB, 64 levels and 200,000 values. Regular expressions and references are removed from a site's schemas before use. Agent runs, calls, depth and time have hard limits. The page audits in a worker and kills it after 10 seconds. | `json.ts`, `schema.ts`, `engine.ts`, `studio.ts` |
| A file pollutes object prototypes | `__proto__`, `constructor` and `prototype` keys are refused at parse time. | `json.ts` |
| Published text becomes markup or script | The page builds every node with `textContent`. It uses no HTML sink, and a test fails if one appears. The Content Security Policy allows no inline script or `eval`, and Trusted Types block string-to-HTML conversion. | `ui/dom.ts`, `vite.config.ts` |
| Published text steers a model (prompt injection) | Descriptions, instructions and all other strings are scanned, including base64 and invisible characters. A hit refuses the site. When our own agents report on a site, hostile strings are withheld from the model. | `scan.ts`, `desk/actions.ts` |
| The audited agents reach something real | The handshake runs in a worker whose network, storage and messaging APIs were removed first. Every outside call goes to a stub. | `audit.worker.ts`, `handshake.ts` |
| A peer network abuses this page | A peer must pass its audit before it runs, the visitor approves each contact, and it never receives this page's actions. All agents in a turn share one budget, and a cycle is stopped. | `runtime/agent-runtime.ts` |
| Someone forges or edits a passport | The signature algorithm is fixed in the verifier. A verifier recomputes the score from the live files, so a genuine signature on a false claim still fails. | `passport.ts` |
| A model key leaks | The key is held in one closure in memory. It is never stored, and it goes only to the router the visitor picked. | `ui/desk.ts`, `runtime/openai-model.ts` |

## Known limits

- In a browser, AgentSeal sees names, not the addresses they resolve to. A public name that resolves to a private address passes the check. The browser's own cross-origin and private network rules still apply, and nothing is sent except a plain GET without cookies.
- The passport key is generated in the browser and cannot be exported. A reload creates a new one. It identifies a session, not a person or a company.
- P-256 is not safe against a future quantum computer. Passports live for 90 days, and WebCrypto does not yet offer a post-quantum signature in every browser. The algorithm is named in the header, so a later version can change it.

## Reporting a problem

Open a [private security advisory](https://github.com/apexweb-adam/agentseal-web/security/advisories/new).
