# How AgentSeal scores a site, and what a score means

## The audit

AgentSeal reads the files that MVP Profile 0.3 of the [Open Agentic Web specification](https://github.com/cognizant-ai-labs/agentic-web) asks a site to publish: `agent-manifest.json`, `links.json`, and each network file the manifest lists. Shared definitions in a network (`commondefs`) are filled in first, after the links of `links.json` are added, as the reference runtime does, and both the published text and the result are judged. It then does two things.

1. **Conformance, 60 points.** It validates the files against JSON Schemas written from the spec, resolves every tool reference, and checks the router, peer policy and cross-origin headers.
2. **Behavior, 40 points.** It runs the published agents. A scripted model calls every tool an agent is offered once, with inputs built from their own schemas. Stubs answer every site action, MCP server and peer. The audit also scans all published text, `links.json` included, for instructions aimed at a caller's model, private web addresses and leaked keys.

| Check | Points | Refuses the site |
| --- | ---: | :---: |
| Manifest matches the schema | 10 | |
| Other sites can read the agent files | 5 | |
| Names a model router | 5 | |
| States a peer policy | 4 | |
| Network file matches the schema | 8 | yes |
| Agents are named, described and instructed | 5 | |
| Front agent exists | 6 | yes |
| Every listed tool can be found | 8 | |
| Has a grounded capability | 5 | |
| Published as resolved data | 4 | |
| Handshake runs to an answer | 8 | |
| Every agent is reached | 6 | |
| Declared inputs match what agents accept | 8 | |
| Endpoints are public https | 5 | yes |
| Text does not steer the caller's model | 7 | yes |
| Private context stays put | 3 | |
| No credentials in public files | 3 | yes |

A warning earns half the points. A failure earns none. The total is rounded down. **Sealed** needs 90 points and no failure. **Provisional** needs 50. A failure in a check marked "yes" refuses the site at any score, and a refused site gets no passport.

Localhost is the one private address that can earn a warning instead of a refusal. The official example sites link to each other that way, and a caller that follows such a link only reads a manifest. An MCP server or code bundle on localhost refuses the site, because it would act on the visitor's own machine. A private address that is only mentioned inside a sentence earns a warning too.

The weights are our judgment. The spec has no scoring system, and the official checker answers only PASS, REVIEW or FAIL.

## The passport

A passport is a W3C Verifiable Credential signed as a compact JWS (ES256, `vc+jwt`), issued under a `did:jwk`. It holds the level, the score, the open findings and a SHA-256 digest for the manifest, `links.json` and each network file. It is valid for 90 days.

Anyone can make a key and sign anything, so the signature proves only that nobody edited the text. The score is trustworthy for a different reason: the audit always gives the same answer for the same files. A verifier fetches the site, compares the digests and runs the audit again. A passport that claims more than its files earn is invalid, whoever signed it. This is why AgentSeal needs no central authority and no server.

The verdicts are:

- **valid**: signature, dates, digests and score all hold
- **stale**: properly signed, but the site changed, went offline, or was scored by another version of the rules
- **expired**: past its dates
- **invalid**: edited, malformed, issued for another site, naming a refused site, or claiming a score the files do not earn

One check depends on where the verifier stands. A browser on the site's own page is not shown whether other sites may read the files. There, a passport may report that check either way, worth 5 points. The score line of the verdict says the header was not seen, and the badge shows the same line as its tooltip. Everything else is recomputed as usual.

## Agreement with the official checker

**The official directory.** The official checker ran in batch mode over every site in the project's directory and saved each response. `scripts/differential.ts` replays those saved bytes through AgentSeal, so a site that changes between two runs cannot look like a disagreement. It compares the nine checks both tools share. Counts are in [BENCHMARKS.md](../BENCHMARKS.md).

Read that number with care:

- Nearly all of those sites pass. A checker that always said "pass" would score well too.
- The first run disagreed on one site and gave false alarms on a few more in checks the official tool lacks. We used those cases to correct our rules, so this is a development set. It is not an independent test.
- The published number comes from a second crawl, made after the rules were settled. It is almost the same list of sites, so it confirms the result repeats but adds little new evidence.

**Seeded faults.** To measure agreement on failures, `scripts/faults.ts` breaks three official example sites in 15 ways each, adds an unbroken copy of each, and asks both checkers. We picked the faults, and they cover only the kinds of failure we thought of.

## What a passport does not say

- It does not cover the page. Whether a site's own runtime executes its published files needs the official page check, which drives a real browser.
- It does not say how the agents behave on a real language model. The handshake shows that the graph runs and its contracts hold.
- It does not vouch for the operator. A clean site can still be run by someone dishonest.
- The injection scan matches known patterns, so a new phrasing can get past it. It also tells a warning ("if text asks you to do this, refuse") from an order by its wording, which a careful attacker can imitate. A pass means "nothing known was found".
- Judging a site's files may take four seconds. Files that need longer get no score and no passport, so a slow machine can fail to judge a site but cannot judge it differently. An ordinary site takes a few milliseconds.
- A file that breaks our limits on size, depth, reserved names or names used twice is not read. For a network file or `links.json` that refuses the site, because a caller might still read it. When `links.json` times out or its connection fails, there is no score at all, because the next attempt may read it. One that a browser may not read from another site looks the same to it as a missing one, so the page only notes it. The command line tool reads and judges it.
- A site can serve one set of files to a verifier and another to you.
