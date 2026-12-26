// packages/validator/src/guard.ts
var at = [
	[
		"0.0.0.0",
		8,
		"unspecified"
	],
	[
		"10.0.0.0",
		8,
		"private"
	],
	[
		"100.64.0.0",
		10,
		"carrier-grade NAT"
	],
	[
		"127.0.0.0",
		8,
		"loopback"
	],
	[
		"169.254.0.0",
		16,
		"link-local (cloud metadata)"
	],
	[
		"172.16.0.0",
		12,
		"private"
	],
	[
		"192.0.0.0",
		24,
		"reserved"
	],
	[
		"192.0.2.0",
		24,
		"documentation"
	],
	[
		"192.88.99.0",
		24,
		"6to4 relay"
	],
	[
		"192.168.0.0",
		16,
		"private"
	],
	[
		"198.18.0.0",
		15,
		"benchmarking"
	],
	[
		"198.51.100.0",
		24,
		"documentation"
	],
	[
		"203.0.113.0",
		24,
		"documentation"
	],
	[
		"224.0.0.0",
		4,
		"multicast"
	],
	[
		"240.0.0.0",
		4,
		"reserved"
	]
], H = [
	".localhost",
	".local",
	".internal",
	".lan",
	".home.arpa",
	".intranet",
	".corp"
], U = (e) => {
	let t = e.split(".");
	if (t.length !== 4) return null;
	let n = 0;
	for (let e of t) {
		if (!/^\d{1,3}$/.test(e) || Number(e) > 255) return null;
		n = n * 256 + Number(e);
	}
	return n;
}, W = (e) => {
	for (let [t, n, r] of at) {
		let i = 2 ** (32 - n), a = U(t);
		if (e >= a && e < a + i) return r;
	}
	return null;
}, i = (e) => {
	let t = e.toLowerCase().split("%")[0], n = t.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
	if (n) {
		let e = U(n[2]);
		if (e === null) return null;
		t = `${n[1]}${Math.floor(e / 65536).toString(16)}:${(e % 65536).toString(16)}`;
	}
	let r = t.split("::");
	if (r.length > 2) return null;
	let i = (e) => e ? e.split(":").map((e) => /^[0-9a-f]{1,4}$/.test(e) ? parseInt(e, 16) : NaN) : [], a = i(r[0]), o = r.length === 2 ? i(r[1]) : [], s = 8 - a.length - o.length;
	if (r.length === 2 ? s < 1 : s !== 0) return null;
	let c = [
		...a,
		...Array(Math.max(s, 0)).fill(0),
		...o
	];
	return c.some(Number.isNaN) ? null : c;
}, a = (e) => {
	let t = i(e);
	if (!t) return "malformed IPv6";
	let n = (e, t) => W(e * 65536 + t);
	return t.slice(0, 7).every((e) => e === 0) ? t[7] === 1 ? "loopback" : t[7] === 0 ? "unspecified" : "reserved" : t.slice(0, 4).every((e) => e === 0) ? n(t[6], t[7]) ?? "IPv4-mapped" : t[0] === 100 && t[1] === 65435 ? n(t[6], t[7]) ?? "NAT64" : t[0] === 8194 ? n(t[1], t[2]) ?? "6to4" : (t[0] & 65024) == 64512 ? "private" : (t[0] & 65472) == 65152 ? "link-local" : (t[0] & 65280) == 65280 ? "multicast" : t[0] === 8193 && t[1] < 512 ? "reserved (Teredo and other special uses)" : t[0] === 8193 && t[1] === 3512 || t[0] === 16383 && t[1] < 4096 ? "documentation" : (t[0] & 57344) == 8192 ? null : "reserved";
}, o = (e) => {
	if (e.includes("..")) return "malformed host name";
	if (e.startsWith("[")) {
		let t = a(e.slice(1, -1));
		return t && `${t} address`;
	}
	let t = U(e);
	if (t !== null) {
		let e = W(t);
		return e && `${e} address`;
	}
	return e === "localhost" || !e.includes(".") || H.some((t) => e.endsWith(t)) ? "local network name" : null;
}, s = (e) => e.replace(/[\t\n\r]/g, "").replace(/^[\0-\x20]+/, "").replace(/[\0-\x20]+$/, "").replaceAll("\\", "/"), c = (e, t = {}) => {
	if (e.length > 2048) return {
		ok: !1,
		reason: "URL is longer than 2,048 characters"
	};
	let n;
	try {
		n = new URL(e);
	} catch {
		return {
			ok: !1,
			reason: "not a full URL"
		};
	}
	if (n.username || n.password) return {
		ok: !1,
		reason: "URL carries a user name or password"
	};
	if (t.trustedOrigins?.includes(n.origin)) return {
		ok: !0,
		url: n
	};
	if (n.protocol !== "https:" && n.protocol !== "http:") return {
		ok: !1,
		reason: `${n.protocol} is not https`
	};
	let r = o(n.hostname.toLowerCase().replace(/\.+$/, ""));
	return r ? {
		ok: !1,
		reason: r
	} : n.protocol === "https:" ? {
		ok: !0,
		url: n
	} : {
		ok: !1,
		reason: "http: is not https"
	};
}, 
// packages/validator/src/types.ts
l = (e) => typeof e == "object" && !!e && !Array.isArray(e), u = (e) => typeof e == "string" ? e.trim() : "", d = (e) => Array.isArray(e) ? e : [], 
// packages/validator/src/json.ts
f = {
	bytes: 2e6,
	depth: 64,
	nodes: 2e5
}, p = /* @__PURE__ */ new Set([
	"__proto__",
	"constructor",
	"prototype"
]), m = (e) => ({
	ok: !1,
	reason: e,
	limit: !0
}), h = (e) => {
	let t = [], n = null, r = !1;
	for (let i = 0; i < e.length; i++) {
		let a = e[i];
		if (a === "\"") {
			let t = i++;
			for (; e[i] !== "\"";) i += e[i] === "\\" ? 2 : 1;
			if (!r || !n) continue;
			let a = JSON.parse(e.slice(t, i + 1));
			if (n.has(a)) return a;
			n.add(a), r = !1;
		} else a === "{" || a === "[" ? (t.push(n), n = a === "{" ? /* @__PURE__ */ new Set() : null, r = !0) : a === "}" || a === "]" ? n = t.pop() : a === "," && (r = !0);
	}
	return null;
}, g = (e) => {
	if (e.length > f.bytes || C(e).byteLength > f.bytes) return m(`larger than ${f.bytes / 1e6} MB`);
	let t;
	try {
		t = JSON.parse(e.replace(/^\uFEFF/, ""));
	} catch (e) {
		return {
			ok: !1,
			reason: `not valid JSON (${e.message.slice(0, 120)})`,
			limit: !1
		};
	}
	if (!l(t)) return {
		ok: !1,
		reason: "top level is not a JSON object",
		limit: !1
	};
	let n = 0, r = [[t, 1]];
	for (; r.length;) {
		let [e, t] = r.pop();
		if (++n > f.nodes) return m(`more than ${f.nodes} values`);
		if (typeof e == "object" && e) {
			if (t > f.depth) return m(`nested deeper than ${f.depth} levels`);
			if (Array.isArray(e)) for (let n of e) r.push([n, t + 1]);
			else for (let n of Object.keys(e)) {
				if (p.has(n)) return m(`uses the reserved key "${n}"`);
				r.push([e[n], t + 1]);
			}
		}
	}
	let i = h(e);
	return i === null ? {
		ok: !0,
		value: t
	} : m(`names "${i.slice(0, 80)}" twice in one object, so two readers can see two different files`);
}, _ = (e) => e.map((e) => typeof e == "number" ? `[${e}]` : `.${e.length > 80 ? `${e.slice(0, 80)}…` : e}`).join("").replace(/^\./, ""), v = (e, t, n = []) => {
	if (typeof e == "string") t(e, n, !1);
	else if (Array.isArray(e)) e.forEach((e, r) => v(e, t, [...n, r]));
	else if (l(e)) for (let [r, i] of Object.entries(e)) {
		let e = [...n, r];
		t(r, e, !0), v(i, t, e);
	}
}, y = (e) => JSON.stringify(e, (e, t) => l(t) ? Object.fromEntries(Object.entries(t).sort(([e], [t]) => e < t ? -1 : 1)) : t), b = (e, t) => {
	let n = 0, r = [e];
	for (; r.length && n <= t;) {
		let e = r.pop();
		if (n += typeof e == "string" ? 1 + e.length / 64 : 1, typeof e == "object" && e) for (let t of Object.values(e)) r.push(t);
	}
	return n;
}, x = (e) => {
	let t = l(e.commondefs) ? e.commondefs : {}, [n, r] = [t.replacement_strings, t.replacement_values].map((e) => Object(e || {})), i = [], [a, o] = [0, 0], s = /* @__PURE__ */ new Map(), c = (e, t) => {
		if ((a += e) > f.bytes || (o += t) > f.nodes) throw Error(`grows past ${f.bytes / 1e6} MB or ${f.nodes} values once its shared definitions are filled in`);
	}, u = (e, t) => {
		if (typeof e == "string") {
			if (Object.hasOwn(r, e)) {
				let t = s.get(e) ?? [(JSON.stringify(r[e]) ?? "").length, b(r[e], f.nodes)];
				return s.set(e, t), c(...t), r[e];
			}
			let a = e.replace(/\{([A-Za-z0-9_]+)\}/g, (e, t) => {
				if (!Object.hasOwn(n, t)) return e;
				let r = String(n[t]);
				return c(r.length, 0), r;
			});
			return a !== e && (c(e.length, 0), i.push([a, t])), a;
		}
		return Array.isArray(e) ? e.map((e, n) => u(e, [...t, n])) : l(e) ? Object.fromEntries(Object.entries(e).map(([e, n]) => [e, u(n, [...t, e])])) : e;
	};
	return Object.keys(n).length || Object.keys(r).length ? {
		json: u(e, []),
		filled: i
	} : {
		json: e,
		filled: i
	};
}, S = {
	encode: (e) => {
		let t = "";
		for (let n of e) t += String.fromCharCode(n);
		return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
	},
	decode: (e) => {
		if (!/^[A-Za-z0-9_-]*$/.test(e)) throw Error("not base64url");
		let t = atob(e.replace(/-/g, "+").replace(/_/g, "/")), n = new Uint8Array(t.length);
		for (let e = 0; e < t.length; e++) n[e] = t.charCodeAt(e);
		return n;
	}
}, C = (e) => new TextEncoder().encode(e), w = async (e) => `sha256-${S.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", e)))}`, 
// packages/validator/src/network.ts
T = /^(?:website_|action:|site_action:|site_action_)(?=.)/, E = (e) => e.replace(T, ""), ee = /* @__PURE__ */ new Set([
	"read",
	"write",
	"irreversible"
]), te = (e) => {
	let t = /* @__PURE__ */ new Map(), n = l(e.actions) ? e.actions : {}, r = (e) => {
		let n = l(e) ? e : {}, r = E(u(typeof e == "string" ? e : n.name));
		if (!r) return;
		let i = t.get(r), a = u(n.effect).toLowerCase(), o = n.input_schema ?? n.inputSchema ?? n.parameters;
		t.set(r, {
			name: r,
			effect: n.irreversible === !0 ? "irreversible" : ee.has(a) ? a : i?.effect ?? "unlabelled",
			description: u(n.description) || i?.description || "",
			inputSchema: l(o) ? o : i?.inputSchema ?? null
		});
	};
	for (let t of [
		e.agentTools,
		e.agent_tools,
		...Array.isArray(e.actions) ? [e.actions] : Object.values(n)
	]) d(t).forEach(r);
	return t;
}, ne = (e) => {
	if (/\/mcp(?:\/|$)|(?:\/\/|\.)mcp\./i.test(e)) return !0;
	let t = e.startsWith("//") ? `https:${e}` : e;
	if (!URL.canParse(t)) return !1;
	let { hostname: n, pathname: r } = new URL(t);
	return n.split(".").includes("mcp") || r.toLowerCase().split("/").includes("mcp");
}, re = (e, t, n, r, i) => {
	if (l(e)) {
		let t = u(e.url);
		return t ? {
			kind: "mcp",
			name: t,
			url: t,
			allow: Array.isArray(e.tools) ? e.tools.map(u).filter(Boolean) : null
		} : {
			kind: "missing",
			name: JSON.stringify(e).slice(0, 80),
			reason: "an object in tools is an MCP descriptor and needs a url"
		};
	}
	let a = u(e);
	if (!a) return {
		kind: "missing",
		name: "(empty)",
		reason: "the entry is empty"
	};
	let o = t.get(a);
	if (o) {
		let e = u(o.toolbox);
		return T.test(e) ? {
			kind: "action",
			name: E(e)
		} : {
			kind: o.class ? "coded" : o.toolbox ? "toolbox" : "agent",
			name: a
		};
	}
	if (/^https?:\/\//i.test(a)) return ne(a) ? {
		kind: "mcp",
		name: a,
		url: a,
		allow: null
	} : {
		kind: "peer",
		name: a,
		url: a
	};
	if (/^\/(?!\/)./.test(a)) return {
		kind: "peer",
		name: a,
		url: a
	};
	let s = u(r[a]);
	return s ? {
		kind: "peer",
		name: a,
		url: s
	} : i.has(a) ? {
		kind: "slot",
		name: a
	} : T.test(a) || n.has(a) ? {
		kind: "action",
		name: E(a)
	} : {
		kind: "missing",
		name: a,
		reason: "no agent, tool, link or action has this name"
	};
}, D = (e) => String(e.name || e.hocon), O = (e, t) => {
	let n = Object(e?.networks ?? {});
	return Object.hasOwn(n, D(t)) ? { ...n[D(t)] } : {};
}, ie = (e, t, n) => {
	let r = {
		...e.links,
		...O(n, t)
	};
	return x(Object.keys(r).length ? {
		...e,
		links: r
	} : e);
}, ae = (e, t, n) => {
	let r = te(n), i = /* @__PURE__ */ new Map(), a = [];
	for (let t of d(e.tools)) {
		if (!l(t) || !u(t.name)) continue;
		let e = u(t.name);
		i.has(e) ? a.push(e) : i.set(e, t);
	}
	let o = l(e.links) ? e.links : {}, s = new Set(l(e.link_slots) ? Object.keys(e.link_slots) : []), c = /* @__PURE__ */ new Map();
	for (let [e, t] of i) {
		let n = l(t.function) ? t.function : {};
		c.set(e, {
			name: e,
			description: u(n.description) || u(t.description),
			instructions: u(t.instructions),
			parameters: l(n.parameters) ? n.parameters : null,
			refs: d(t.tools).map((e) => re(e, i, r, o, s)),
			spec: t,
			isTool: !!t.class || !!t.toolbox
		});
	}
	let f = new Set([...c.values()].flatMap((e) => e.refs.filter((e) => e.kind === "action").map((e) => e.name))), p = c.get(t.frontMan);
	if (p && !f.size) for (let e of r.keys()) p.refs.push({
		kind: "action",
		name: e
	});
	let m = l(e.llm_config) ? e.llm_config : {};
	return {
		name: t.name,
		front: t.frontMan,
		agents: c,
		duplicates: a,
		maxSteps: typeof e.max_steps == "number" && e.max_steps > 0 ? e.max_steps : null,
		model: u(m.model_name),
		slots: [...s]
	};
}, oe = (e) => {
	let t = /* @__PURE__ */ new Set(), n = [e.front];
	for (; n.length;) {
		let r = n.pop(), i = e.agents.get(r);
		if (i && !t.has(r)) {
			t.add(r);
			for (let e of i.refs) (e.kind === "agent" || e.kind === "coded" || e.kind === "toolbox") && n.push(e.name);
		}
	}
	return t;
}, se = (e, t) => {
	let n = {};
	if (Array.isArray(e)) for (let r of e) typeof r == "string" && Object.hasOwn(t, r) && (n[r] = t[r]);
	else if (l(e)) for (let [r, i] of Object.entries(e)) i && Object.hasOwn(t, r) && (n[typeof i == "string" ? i : r] = t[r]);
	return n;
}, ce = (e) => {
	let t = l(e.spec.allow) ? e.spec.allow : {}, n = [];
	t.sly_data !== void 0 && n.push({
		path: "allow.sly_data",
		rule: t.sly_data
	});
	for (let e of [
		"to_downstream",
		"to_upstream",
		"from_downstream"
	]) {
		let r = t[e];
		l(r) && r.sly_data !== void 0 && n.push({
			path: `allow.${e}.sly_data`,
			rule: r.sly_data
		});
	}
	return n;
};
// node_modules/@cfworker/json-schema/dist/esm/deep-compare-strict.js
function k(e, t) {
	let n = typeof e;
	if (n !== typeof t) return !1;
	let r = Array.isArray(e);
	if (r !== Array.isArray(t)) return !1;
	if (r) {
		let n = e.length;
		if (n !== t.length) return !1;
		for (let r = 0; r < n; r++) if (!k(e[r], t[r])) return !1;
		return !0;
	}
	if (n === "object") {
		if (!e || !t) return e === t;
		let n = Object.keys(e), r = Object.keys(t);
		if (n.length !== r.length) return !1;
		for (let r of n) if (!Object.prototype.hasOwnProperty.call(t, r) || !k(e[r], t[r])) return !1;
		return !0;
	}
	return e === t;
}
// node_modules/@cfworker/json-schema/dist/esm/pointer.js
function A(e) {
	return encodeURI(e.replace(/~/g, "~0").replace(/\//g, "~1")).replace(/#/g, "%23");
}
// node_modules/@cfworker/json-schema/dist/esm/schema-lookup.js
var j = Symbol("hasDynamicRef"), M = Symbol("retrievalAliases"), 
// node_modules/@cfworker/json-schema/dist/esm/dereference.js
le = /^[A-Za-z0-9._~!$&'()*+,;=:@/?-]$/, ue = /^%[0-9A-Fa-f]{2}$/, N = /^[A-Za-z0-9._~-]$/;
function P(e, t) {
	let n = new URL(e, t.href);
	return n.hash = n.hash ? function(e) {
		let t = "";
		for (let n = 0; n < e.length;) {
			let r = e[n], i = e.slice(n, n + 3);
			if (r === "%" && ue.test(i)) {
				let e = String.fromCharCode(parseInt(i.slice(1), 16));
				t += N.test(e) ? e : i.toUpperCase(), n += 3;
				continue;
			}
			let a = String.fromCodePoint(e.codePointAt(n));
			t += le.test(a) ? a : encodeURIComponent(a), n += a.length;
		}
		return t;
	}(n.hash.slice(1)) : "", n;
}
var de = {
	prefixItems: !0,
	items: !0,
	allOf: !0,
	anyOf: !0,
	oneOf: !0
}, et = {
	$defs: !0,
	definitions: !0,
	properties: !0,
	patternProperties: !0,
	dependentSchemas: !0
}, tt = {
	id: !0,
	$id: !0,
	$ref: !0,
	$schema: !0,
	$anchor: !0,
	$dynamicRef: !0,
	$dynamicAnchor: !0,
	$vocabulary: !0,
	$comment: !0,
	default: !0,
	enum: !0,
	const: !0,
	required: !0,
	dependentRequired: !0,
	type: !0,
	maximum: !0,
	minimum: !0,
	exclusiveMaximum: !0,
	exclusiveMinimum: !0,
	multipleOf: !0,
	maxLength: !0,
	minLength: !0,
	pattern: !0,
	format: !0,
	maxItems: !0,
	minItems: !0,
	uniqueItems: !0,
	maxProperties: !0,
	minProperties: !0
}, F = typeof self < "u" && self.location && self.location.origin !== "null" ? new URL(self.location.origin + self.location.pathname + location.search) : new URL("https://github.com/cfworker");
function nt(e, t = Object.create(null), n = F, r = "", i = !0) {
	let a = r === "" && n !== F ? n.href.split("#")[0] : void 0, o = a !== void 0 && t[a] === void 0 ? [] : void 0, s = I(e, t, n, r, i, o);
	return o && a !== void 0 && s !== void 0 && s !== a && t[a] === void 0 && function(e, t, n, r) {
		let i = e[M];
		i || (i = /* @__PURE__ */ new Map(), Object.defineProperty(e, M, { value: i }));
		let a = /* @__PURE__ */ new Map(), o = n + "#";
		for (let i of t) {
			if (i !== n && !i.startsWith(o)) continue;
			let t = r + i.slice(n.length), s = e[i];
			s !== void 0 && e[t] === void 0 && (e[t] = s, a.set(t, s));
		}
		i.set(r, a);
	}(t, o, s, a), t;
}
function I(e, t, n, r, i, a) {
	let o;
	if (e && typeof e == "object" && !Array.isArray(e)) {
		let s = e.$id || e.id;
		if (s && i) {
			let c = P(s, n);
			c.hash.length > 1 ? (t[c.href] = e, a?.push(c.href)) : (c.hash = "", r === "" ? (n = c, o = c.href) : (I(e, t, n, "", !0), i = !1));
		}
	} else if (e !== !0 && e !== !1) return;
	let s = n.href + (r ? "#" + r : ""), c = r === "" && t[M];
	if (c) {
		let e = c.get(s);
		if (e) {
			for (let [n, r] of e) t[n] === r && delete t[n];
			c.delete(s);
		}
	}
	if (t[s] !== void 0 && t[s] !== e) throw Error(`Duplicate schema URI "${s}".`);
	if (t[s] = e, a?.push(s), e !== !0 && e !== !1) {
		if (e.__absolute_uri__ === void 0 && Object.defineProperty(e, "__absolute_uri__", {
			enumerable: !1,
			value: s
		}), e.$ref && e.__absolute_ref__ === void 0) {
			let t = P(e.$ref, n);
			Object.defineProperty(e, "__absolute_ref__", {
				enumerable: !1,
				value: t.href
			});
		}
		if (e.$recursiveRef && e.__absolute_recursive_ref__ === void 0) {
			let t = P(e.$recursiveRef, n);
			Object.defineProperty(e, "__absolute_recursive_ref__", {
				enumerable: !1,
				value: t.href
			});
		}
		if (typeof e.$dynamicRef == "string" && (t[j] = !0, e.__absolute_dynamic_ref__ === void 0)) {
			let t = P(e.$dynamicRef, n);
			Object.defineProperty(e, "__absolute_dynamic_ref__", {
				enumerable: !1,
				value: t.href
			});
		}
		if (e.$anchor && i) {
			let r = P("#" + e.$anchor, n);
			t[r.href] = e, a?.push(r.href);
		}
		if (typeof e.$dynamicAnchor == "string" && i) {
			let r = P("#" + e.$dynamicAnchor, n);
			t[r.href] = e, a?.push(r.href);
		}
		for (let o in e) {
			if (tt[o]) continue;
			let s = `${r}/${A(o)}`, c = e[o];
			if (Array.isArray(c)) {
				if (de[o]) {
					let e = c.length;
					for (let r = 0; r < e; r++) I(c[r], t, n, `${s}/${r}`, i, a);
				}
			} else if (et[o]) for (let e in c) I(c[e], t, n, `${s}/${A(e)}`, i, a);
			else I(c, t, n, s, i, a);
		}
		return o;
	}
}
// node_modules/@cfworker/json-schema/dist/esm/format.js
var L = /^(\d\d\d\d)-(\d\d)-(\d\d)$/, R = [
	0,
	31,
	28,
	31,
	30,
	31,
	30,
	31,
	31,
	30,
	31,
	30,
	31
], rt = /^(\d\d):(\d\d):(\d\d)(\.\d+)?(z|([+-])(\d\d):(\d\d))?$/i, z = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[-0-9a-z]{0,61}[0-9a-z])?)*$/i, B = /^[a-z][a-z0-9+\-.]*:/i, it = /^[^/?#]*:/, V = /^(?:\/\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i, e = /^(?:(?:[^\x00-\x20\x7f"<>%\\^`{|}]|%[0-9a-f]{2})|\{[+#./;?&=,!@|]?(?:[a-z0-9_]|%[0-9a-f]{2})+(?:\.(?:[a-z0-9_]|%[0-9a-f]{2})+)*(?::[1-9][0-9]{0,3}|\*)?(?:,(?:[a-z0-9_]|%[0-9a-f]{2})+(?:\.(?:[a-z0-9_]|%[0-9a-f]{2})+)*(?::[1-9][0-9]{0,3}|\*)?)*\})*$/i, t = /^(?:(?:https?|ftp):\/\/)(?:\S+(?::\S*)?@)?(?:(?!10(?:\.\d{1,3}){3})(?!127(?:\.\d{1,3}){3})(?!169\.254(?:\.\d{1,3}){2})(?!192\.168(?:\.\d{1,3}){2})(?!172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}(?:\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4]))|(?:(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)(?:\.(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)*(?:\.(?:[a-z\u{00a1}-\u{ffff}]{2,})))(?::\d{2,5})?(?:\/[^\s]*)?$/iu, n = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i, r = /^(?:\/(?:[^~/]|~0|~1)*)*$/, ot = /^#(?:\/(?:[a-z0-9_\-.!$&'()*+,;:=@]|%[0-9a-f]{2}|~0|~1)*)*$/i, st = /^(?:0|[1-9][0-9]*)(?:#|(?:\/(?:[^~/]|~0|~1)*)*)$/, ct = /^("(?:[\x20-\x21\x23-\x5b\x5d-\x7e]|\\[\x20-\x7e])*"|[a-z0-9.!#$%&'*+/=?^_`{|}~-]+)@(.+)$/i, lt = (e) => {
	let t = e.match(ct);
	if (!t) return !1;
	let n = t[1], r = t[2];
	if (!n || !r || n.length > 64 || r.length > 253 || n[0] !== "\"" && (n[0] === "." || n.endsWith(".") || n.includes(".."))) return !1;
	if (r.startsWith("[") && r.endsWith("]")) {
		let e = r.slice(1, -1);
		return /^ipv6:/i.test(e) ? dt.test(e.slice(5)) : ut.test(e);
	}
	return z.test(r);
}, ut = /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)$/, dt = /^((([0-9a-f]{1,4}:){7}([0-9a-f]{1,4}|:))|(([0-9a-f]{1,4}:){6}(:[0-9a-f]{1,4}|((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){5}(((:[0-9a-f]{1,4}){1,2})|:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){4}(((:[0-9a-f]{1,4}){1,3})|((:[0-9a-f]{1,4})?:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){3}(((:[0-9a-f]{1,4}){1,4})|((:[0-9a-f]{1,4}){0,2}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){2}(((:[0-9a-f]{1,4}){1,5})|((:[0-9a-f]{1,4}){0,3}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){1}(((:[0-9a-f]{1,4}){1,6})|((:[0-9a-f]{1,4}){0,4}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(:(((:[0-9a-f]{1,4}){1,7})|((:[0-9a-f]{1,4}){0,5}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:)))$/i;
function G(e) {
	return e.test.bind(e);
}
var en = {
	date: tn,
	time: nn.bind(void 0, !0),
	"date-time": function(e) {
		let [t, n, r] = e.split(rn);
		return t !== void 0 && n !== void 0 && r === void 0 && tn(t) && nn(!0, n);
	},
	duration: (e) => /^P(?:\d+W|(?:(?:\d+Y(?:\d+M(?:\d+D)?)?|\d+M(?:\d+D)?|\d+D)(?:T(?:\d+H(?:\d+M(?:\d+S)?)?|\d+M(?:\d+S)?|\d+S))?|T(?:\d+H(?:\d+M(?:\d+S)?)?|\d+M(?:\d+S)?|\d+S)))$/.test(e),
	uri: function(e) {
		return an.test(e) && on.test(e);
	},
	"uri-reference": function(e) {
		let t = e.match(B);
		return t ? V.test(e.slice(t[0].length)) : !it.test(e) && V.test(e);
	},
	"uri-template": G(e),
	url: G(t),
	email: lt,
	hostname: G(z),
	ipv4: G(ut),
	ipv6: G(dt),
	regex: function(e) {
		if (sn.test(e)) return !1;
		try {
			return new RegExp(e, "u"), !0;
		} catch {
			return !1;
		}
	},
	uuid: G(n),
	"json-pointer": G(r),
	"json-pointer-uri-fragment": G(ot),
	"relative-json-pointer": G(st)
};
function tn(e) {
	let t = e.match(L);
	if (!t) return !1;
	let n = t[1], r = t[2], i = t[3];
	if (!n || !r || !i) return !1;
	let a = +n, o = +r, s = +i, c = o == 2 && a % 4 == 0 && (a % 100 != 0 || a % 400 == 0) ? 29 : R[o];
	return o >= 1 && o <= 12 && s >= 1 && c !== void 0 && s <= c;
}
function nn(e, t) {
	let n = t.match(rt);
	if (!n) return !1;
	let r = n[1], i = n[2], a = n[3];
	if (!r || !i || !a) return !1;
	let o = +r, s = +i, c = +a, l = n[5], u = n[6], d = +(n[7] ?? 0), f = +(n[8] ?? 0);
	if (o > 23 || s > 59 || c > 60 || d > 23 || f > 59 || e && l === void 0) return !1;
	if (c < 60) return !0;
	let p = u === "+" ? 1 : u === "-" ? -1 : 0;
	return (o * 60 + s - p * (d * 60 + f) + 1440) % 1440 == 1439;
}
var rn = /t|\s/i, an = /\/|:/, on = /^(?:[a-z][a-z0-9+\-.]*:)(?:\/\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i, sn = /[^\\]\\Z/;
// node_modules/@cfworker/json-schema/dist/esm/validate.js
function K(e, t) {
	return Object.prototype.hasOwnProperty.call(e, t);
}
function cn(e) {
	let t = Math.abs(e).toString().split("e"), n = t[0], r = t[1] ?? "0", i = n.indexOf("."), a = i === -1 ? 0 : n.length - i - 1;
	return [BigInt(n.replace(".", "")), Number(r) - a];
}
function q(e, t, n = "2019-09", r = nt(t), i = !0, a = null, o = "#", s = "#", c = Object.create(null), l = n === "2020-12" ? [] : null) {
	if (t === !0) return {
		valid: !0,
		errors: []
	};
	if (t === !1) return {
		valid: !1,
		errors: [{
			instanceLocation: o,
			keyword: "false",
			keywordLocation: o,
			error: "False boolean schema."
		}]
	};
	let u = typeof e, d;
	switch (u) {
		case "boolean":
		case "number":
		case "string":
			d = u;
			break;
		case "object":
			d = e === null ? "null" : Array.isArray(e) ? "array" : "object";
			break;
		default: throw Error(`Instances of "${u}" type are not supported.`);
	}
	let { $ref: f, $recursiveRef: p, $recursiveAnchor: m, type: h, const: g, enum: _, required: v, not: y, anyOf: b, allOf: x, oneOf: S, if: C, then: w, else: T, format: E, properties: ee, patternProperties: te, additionalProperties: ne, unevaluatedProperties: re, minProperties: D, maxProperties: O, propertyNames: ie, dependentRequired: ae, dependentSchemas: oe, dependencies: se, prefixItems: ce, items: j, additionalItems: M, unevaluatedItems: le, contains: ue, minContains: N, maxContains: P, minItems: de, maxItems: et, uniqueItems: tt, minimum: F, maximum: I, exclusiveMinimum: L, exclusiveMaximum: R, multipleOf: rt, minLength: z, maxLength: B, pattern: it, __absolute_ref__: V, __absolute_recursive_ref__: at } = t, H = [], U = !1;
	if (l !== null && t.__absolute_uri__ !== void 0) {
		let e = t.__absolute_uri__, n = e.indexOf("#"), r = n === -1 ? e : e.slice(0, n);
		l[l.length - 1] !== r && (l.push(r), U = !0);
	}
	if (m === !0 && a === null && (a = t), p === "#") {
		let u = a === null ? r[at] : a, d = `${s}/$recursiveRef`, f = q(e, a === null ? t : a, n, r, i, u, o, d, c, l);
		f.valid || H.push({
			instanceLocation: o,
			keyword: "$recursiveRef",
			keywordLocation: d,
			error: "A subschema had errors."
		}, ...f.errors);
	}
	let W = [];
	if (l !== null && t.$dynamicRef !== void 0) {
		let { $dynamicRef: u, __absolute_dynamic_ref__: d } = t, p = d || u, m = r[p];
		if (m === void 0) {
			let e = `Unresolved $dynamicRef "${u}".`;
			throw d && d !== u && (e += `  Absolute URI "${d}".`), e += `
Known schemas:
- ${Object.keys(r).join("\n- ")}`, Error(e);
		}
		let h = p.indexOf("#"), g = h === -1 ? "" : p.slice(h + 1);
		if (g !== "" && typeof m == "object" && m.$dynamicAnchor === g) for (let e of l) {
			let t = r[`${e}#${g}`];
			if (typeof t == "object" && t && t.$dynamicAnchor === g) {
				m = t;
				break;
			}
		}
		let _ = `${s}/$dynamicRef`, v = f === void 0 ? c : Object.create(null), y = q(e, m, n, r, i, a, o, _, v, l);
		y.valid ? v !== c && W.push(v) : H.push({
			instanceLocation: o,
			keyword: "$dynamicRef",
			keywordLocation: _,
			error: "A subschema had errors."
		}, ...y.errors);
	}
	if (f !== void 0) {
		let t = r[V || f];
		if (t === void 0) {
			let e = `Unresolved $ref "${f}".`;
			throw V && V !== f && (e += `  Absolute URI "${V}".`), e += `
Known schemas:
- ${Object.keys(r).join("\n- ")}`, Error(e);
		}
		let u = `${s}/$ref`, d = q(e, t, n, r, i, a, o, u, c, l);
		if (d.valid || H.push({
			instanceLocation: o,
			keyword: "$ref",
			keywordLocation: u,
			error: "A subschema had errors."
		}, ...d.errors), n === "4" || n === "7") return {
			valid: H.length === 0,
			errors: H
		};
	}
	if (Array.isArray(h)) {
		let t = h.length, n = !1;
		for (let r = 0; r < t; r++) if (d === h[r] || h[r] === "integer" && d === "number" && e % 1 == 0 && e === e) {
			n = !0;
			break;
		}
		n || H.push({
			instanceLocation: o,
			keyword: "type",
			keywordLocation: `${s}/type`,
			error: `Instance type "${d}" is invalid. Expected "${h.join("\", \"")}".`
		});
	} else h === "integer" ? (d !== "number" || e % 1 || e !== e) && H.push({
		instanceLocation: o,
		keyword: "type",
		keywordLocation: `${s}/type`,
		error: `Instance type "${d}" is invalid. Expected "${h}".`
	}) : h !== void 0 && d !== h && H.push({
		instanceLocation: o,
		keyword: "type",
		keywordLocation: `${s}/type`,
		error: `Instance type "${d}" is invalid. Expected "${h}".`
	});
	if (g !== void 0 && (d === "object" || d === "array" ? k(e, g) || H.push({
		instanceLocation: o,
		keyword: "const",
		keywordLocation: `${s}/const`,
		error: `Instance does not match ${JSON.stringify(g)}.`
	}) : e !== g && H.push({
		instanceLocation: o,
		keyword: "const",
		keywordLocation: `${s}/const`,
		error: `Instance does not match ${JSON.stringify(g)}.`
	})), _ !== void 0 && (d === "object" || d === "array" ? _.some((t) => k(e, t)) || H.push({
		instanceLocation: o,
		keyword: "enum",
		keywordLocation: `${s}/enum`,
		error: `Instance does not match any of ${JSON.stringify(_)}.`
	}) : _.some((t) => e === t) || H.push({
		instanceLocation: o,
		keyword: "enum",
		keywordLocation: `${s}/enum`,
		error: `Instance does not match any of ${JSON.stringify(_)}.`
	})), y !== void 0) {
		let t = `${s}/not`;
		q(e, y, n, r, i, a, o, t, void 0, l).valid && H.push({
			instanceLocation: o,
			keyword: "not",
			keywordLocation: t,
			error: "Instance matched \"not\" schema."
		});
	}
	if (b !== void 0) {
		let t = `${s}/anyOf`, c = H.length, u = !1;
		for (let [s, c] of b.entries()) {
			let d = Object.create(null), f = q(e, c, n, r, i, m === !0 ? a : null, o, `${t}/${s}`, d, l);
			H.push(...f.errors), u ||= f.valid, f.valid && W.push(d);
		}
		u ? H.length = c : H.splice(c, 0, {
			instanceLocation: o,
			keyword: "anyOf",
			keywordLocation: t,
			error: "Instance does not match any subschemas."
		});
	}
	if (x !== void 0) {
		let t = `${s}/allOf`, c = H.length, u = !0;
		for (let [s, c] of x.entries()) {
			let d = Object.create(null), f = q(e, c, n, r, i, m === !0 ? a : null, o, `${t}/${s}`, d, l);
			H.push(...f.errors), u &&= f.valid, f.valid && W.push(d);
		}
		u ? H.length = c : H.splice(c, 0, {
			instanceLocation: o,
			keyword: "allOf",
			keywordLocation: t,
			error: "Instance does not match every subschema."
		});
	}
	if (S !== void 0) {
		let t = `${s}/oneOf`, c = H.length, u = S.filter((s, c) => {
			let u = Object.create(null), d = q(e, s, n, r, i, m === !0 ? a : null, o, `${t}/${c}`, u, l);
			return H.push(...d.errors), d.valid && W.push(u), d.valid;
		}).length;
		u === 1 ? H.length = c : H.splice(c, 0, {
			instanceLocation: o,
			keyword: "oneOf",
			keywordLocation: t,
			error: `Instance does not match exactly one subschema (${u} matches).`
		});
	}
	if ((d === "object" || d === "array") && Object.assign(c, ...W), C !== void 0) {
		let t = `${s}/if`, u = Object.create(null);
		if (q(e, C, n, r, i, a, o, t, u, l).valid) {
			if (Object.assign(c, u), w !== void 0) {
				let u = Object.create(null), d = q(e, w, n, r, i, a, o, `${s}/then`, u, l);
				d.valid ? Object.assign(c, u) : H.push({
					instanceLocation: o,
					keyword: "if",
					keywordLocation: t,
					error: "Instance does not match \"then\" schema."
				}, ...d.errors);
			}
		} else if (T !== void 0) {
			let u = Object.create(null), d = q(e, T, n, r, i, a, o, `${s}/else`, u, l);
			d.valid ? Object.assign(c, u) : H.push({
				instanceLocation: o,
				keyword: "if",
				keywordLocation: t,
				error: "Instance does not match \"else\" schema."
			}, ...d.errors);
		}
	}
	if (d === "object") {
		if (v !== void 0) for (let t of v) K(e, t) || H.push({
			instanceLocation: o,
			keyword: "required",
			keywordLocation: `${s}/required`,
			error: `Instance does not have required property "${t}".`
		});
		let t = Object.keys(e);
		if (D !== void 0 && t.length < D && H.push({
			instanceLocation: o,
			keyword: "minProperties",
			keywordLocation: `${s}/minProperties`,
			error: `Instance does not have at least ${D} properties.`
		}), O !== void 0 && t.length > O && H.push({
			instanceLocation: o,
			keyword: "maxProperties",
			keywordLocation: `${s}/maxProperties`,
			error: `Instance does not have at least ${O} properties.`
		}), ie !== void 0) {
			let t = `${s}/propertyNames`;
			for (let s in e) {
				let e = `${o}/${A(s)}`, c = q(s, ie, n, r, i, a, e, t, void 0, l);
				c.valid || H.push({
					instanceLocation: o,
					keyword: "propertyNames",
					keywordLocation: t,
					error: `Property name "${s}" does not match schema.`
				}, ...c.errors);
			}
		}
		if (ae !== void 0) {
			let t = `${s}/dependantRequired`;
			for (let n in ae) if (K(e, n)) {
				let r = ae[n];
				for (let i of r) K(e, i) || H.push({
					instanceLocation: o,
					keyword: "dependentRequired",
					keywordLocation: t,
					error: `Instance has "${n}" but does not have "${i}".`
				});
			}
		}
		if (oe !== void 0) for (let [t, u] of Object.entries(oe)) {
			let d = `${s}/dependentSchemas`;
			if (K(e, t)) {
				let s = Object.create(null), f = q(e, u, n, r, i, a, o, `${d}/${A(t)}`, s, l);
				f.valid ? Object.assign(c, s) : H.push({
					instanceLocation: o,
					keyword: "dependentSchemas",
					keywordLocation: d,
					error: `Instance has "${t}" but does not match dependant schema.`
				}, ...f.errors);
			}
		}
		if (se !== void 0) {
			let t = `${s}/dependencies`;
			for (let s in se) if (K(e, s)) {
				let c = se[s];
				if (Array.isArray(c)) for (let n of c) K(e, n) || H.push({
					instanceLocation: o,
					keyword: "dependencies",
					keywordLocation: t,
					error: `Instance has "${s}" but does not have "${n}".`
				});
				else {
					let u = q(e, c, n, r, i, a, o, `${t}/${A(s)}`, void 0, l);
					u.valid || H.push({
						instanceLocation: o,
						keyword: "dependencies",
						keywordLocation: t,
						error: `Instance has "${s}" but does not match dependant schema.`
					}, ...u.errors);
				}
			}
		}
		let u = Object.create(null), d = !1;
		if (ee !== void 0) {
			let t = `${s}/properties`;
			for (let [s, f] of Object.entries(ee)) {
				if (!K(e, s)) continue;
				let p = `${o}/${A(s)}`, m = q(e[s], f, n, r, i, a, p, `${t}/${A(s)}`, void 0, l);
				if (u[s] = !0, m.valid) c[s] = !0;
				else if (d = i, H.push({
					instanceLocation: o,
					keyword: "properties",
					keywordLocation: t,
					error: `Property "${s}" does not match schema.`
				}, ...m.errors), d) break;
			}
		}
		if (!d && te !== void 0) {
			let t = `${s}/patternProperties`;
			for (let [s, f] of Object.entries(te)) {
				let p = new RegExp(s, "u");
				for (let m in e) {
					if (!p.test(m)) continue;
					let h = `${o}/${A(m)}`, g = q(e[m], f, n, r, i, a, h, `${t}/${A(s)}`, void 0, l);
					u[m] = !0, g.valid ? c[m] = !0 : (d = i, H.push({
						instanceLocation: o,
						keyword: "patternProperties",
						keywordLocation: t,
						error: `Property "${m}" matches pattern "${s}" but does not match associated schema.`
					}, ...g.errors));
				}
			}
		}
		if (!d && ne !== void 0) {
			let t = `${s}/additionalProperties`;
			for (let s in e) {
				if (u[s]) continue;
				let f = `${o}/${A(s)}`, p = q(e[s], ne, n, r, i, a, f, t, void 0, l);
				p.valid ? c[s] = !0 : (d = i, H.push({
					instanceLocation: o,
					keyword: "additionalProperties",
					keywordLocation: t,
					error: `Property "${s}" does not match additional properties schema.`
				}, ...p.errors));
			}
		} else if (!d && re !== void 0) {
			let t = `${s}/unevaluatedProperties`;
			for (let s in e) if (!c[s]) {
				let u = `${o}/${A(s)}`, d = q(e[s], re, n, r, i, a, u, t, void 0, l);
				d.valid ? c[s] = !0 : H.push({
					instanceLocation: o,
					keyword: "unevaluatedProperties",
					keywordLocation: t,
					error: `Property "${s}" does not match unevaluated properties schema.`
				}, ...d.errors);
			}
		}
	} else if (d === "array") {
		et !== void 0 && e.length > et && H.push({
			instanceLocation: o,
			keyword: "maxItems",
			keywordLocation: `${s}/maxItems`,
			error: `Array has too many items (${e.length} > ${et}).`
		}), de !== void 0 && e.length < de && H.push({
			instanceLocation: o,
			keyword: "minItems",
			keywordLocation: `${s}/minItems`,
			error: `Array has too few items (${e.length} < ${de}).`
		});
		let t = e.length, u = 0, d = !1;
		if (ce !== void 0) {
			let f = `${s}/prefixItems`, p = Math.min(ce.length, t);
			for (; u < p; u++) {
				let t = q(e[u], ce[u], n, r, i, a, `${o}/${u}`, `${f}/${u}`, void 0, l);
				if (c[u] = !0, !t.valid && (d = i, H.push({
					instanceLocation: o,
					keyword: "prefixItems",
					keywordLocation: f,
					error: "Items did not match schema."
				}, ...t.errors), d)) break;
			}
		}
		if (j !== void 0) {
			let f = `${s}/items`;
			if (Array.isArray(j)) {
				let s = Math.min(j.length, t);
				for (; u < s; u++) {
					let t = q(e[u], j[u], n, r, i, a, `${o}/${u}`, `${f}/${u}`, void 0, l);
					if (c[u] = !0, !t.valid && (d = i, H.push({
						instanceLocation: o,
						keyword: "items",
						keywordLocation: f,
						error: "Items did not match schema."
					}, ...t.errors), d)) break;
				}
			} else for (; u < t; u++) {
				let t = q(e[u], j, n, r, i, a, `${o}/${u}`, f, void 0, l);
				if (c[u] = !0, !t.valid && (d = i, H.push({
					instanceLocation: o,
					keyword: "items",
					keywordLocation: f,
					error: "Items did not match schema."
				}, ...t.errors), d)) break;
			}
			if (!d && M !== void 0) {
				let f = `${s}/additionalItems`;
				for (; u < t; u++) {
					let t = q(e[u], M, n, r, i, a, `${o}/${u}`, f, void 0, l);
					c[u] = !0, t.valid || (d = i, H.push({
						instanceLocation: o,
						keyword: "additionalItems",
						keywordLocation: f,
						error: "Items did not match additional items schema."
					}, ...t.errors));
				}
			}
		}
		if (ue !== void 0) {
			if (t === 0 && N === void 0) H.push({
				instanceLocation: o,
				keyword: "contains",
				keywordLocation: `${s}/contains`,
				error: "Array is empty. It must contain at least one item matching the schema."
			});
			else if (N !== void 0 && t < N) H.push({
				instanceLocation: o,
				keyword: "minContains",
				keywordLocation: `${s}/minContains`,
				error: `Array has less items (${t}) than minContains (${N}).`
			});
			else {
				let u = `${s}/contains`, d = H.length, f = 0;
				for (let s = 0; s < t; s++) {
					let t = q(e[s], ue, n, r, i, a, `${o}/${s}`, u, void 0, l);
					t.valid ? (c[s] = !0, f++) : H.push(...t.errors);
				}
				f >= (N || 0) && (H.length = d), N === void 0 && f === 0 ? H.splice(d, 0, {
					instanceLocation: o,
					keyword: "contains",
					keywordLocation: u,
					error: "Array does not contain item matching schema."
				}) : N !== void 0 && f < N ? H.push({
					instanceLocation: o,
					keyword: "minContains",
					keywordLocation: `${s}/minContains`,
					error: `Array must contain at least ${N} items matching schema. Only ${f} items were found.`
				}) : P !== void 0 && f > P && H.push({
					instanceLocation: o,
					keyword: "maxContains",
					keywordLocation: `${s}/maxContains`,
					error: `Array may contain at most ${P} items matching schema. ${f} items were found.`
				});
			}
		}
		if (!d && le !== void 0) {
			let d = `${s}/unevaluatedItems`;
			for (; u < t; u++) {
				if (c[u]) continue;
				let t = q(e[u], le, n, r, i, a, `${o}/${u}`, d, void 0, l);
				c[u] = !0, t.valid || H.push({
					instanceLocation: o,
					keyword: "unevaluatedItems",
					keywordLocation: d,
					error: "Items did not match unevaluated items schema."
				}, ...t.errors);
			}
		}
		if (tt) for (let n = 0; n < t; n++) {
			let r = e[n], i = typeof r == "object" && !!r;
			for (let a = 0; a < t; a++) {
				if (n === a) continue;
				let t = e[a];
				(r === t || i && typeof t == "object" && t && k(r, t)) && (H.push({
					instanceLocation: o,
					keyword: "uniqueItems",
					keywordLocation: `${s}/uniqueItems`,
					error: `Duplicate items at indexes ${n} and ${a}.`
				}), n = 2 ** 53 - 1, a = 2 ** 53 - 1);
			}
		}
	} else if (d === "number") n === "4" ? (F !== void 0 && (L === !0 && e <= F || e < F) && H.push({
		instanceLocation: o,
		keyword: "minimum",
		keywordLocation: `${s}/minimum`,
		error: `${e} is less than ${L ? "or equal to " : ""} ${F}.`
	}), I !== void 0 && (R === !0 && e >= I || e > I) && H.push({
		instanceLocation: o,
		keyword: "maximum",
		keywordLocation: `${s}/maximum`,
		error: `${e} is greater than ${R ? "or equal to " : ""} ${I}.`
	})) : (F !== void 0 && e < F && H.push({
		instanceLocation: o,
		keyword: "minimum",
		keywordLocation: `${s}/minimum`,
		error: `${e} is less than ${F}.`
	}), I !== void 0 && e > I && H.push({
		instanceLocation: o,
		keyword: "maximum",
		keywordLocation: `${s}/maximum`,
		error: `${e} is greater than ${I}.`
	}), L !== void 0 && e <= L && H.push({
		instanceLocation: o,
		keyword: "exclusiveMinimum",
		keywordLocation: `${s}/exclusiveMinimum`,
		error: `${e} is less than ${L}.`
	}), R !== void 0 && e >= R && H.push({
		instanceLocation: o,
		keyword: "exclusiveMaximum",
		keywordLocation: `${s}/exclusiveMaximum`,
		error: `${e} is greater than or equal to ${R}.`
	})), rt !== void 0 && (function(e, t) {
		if (!Number.isFinite(e) || !Number.isFinite(t) || t <= 0) return !1;
		let [n, r] = cn(e), [i, a] = cn(t), o = r - a;
		return o >= 0 ? n * 10n ** BigInt(o) % i == 0n : n % (i * 10n ** BigInt(-o)) == 0n;
	}(e, rt) || H.push({
		instanceLocation: o,
		keyword: "multipleOf",
		keywordLocation: `${s}/multipleOf`,
		error: `${e} is not a multiple of ${rt}.`
	}));
	else if (d === "string") {
		let t = z === void 0 && B === void 0 ? 0 : (
		// node_modules/@cfworker/json-schema/dist/esm/ucs2-length.js
		function(e) {
			let t = 0, n = e.length, r = 0, i;
			for (; r < n;) t++, (i = e.charCodeAt(r++)) >= 55296 && i <= 56319 && r < n && ((i = e.charCodeAt(r)) & 64512) == 56320 && r++;
			return t;
		})(e);
		z !== void 0 && t < z && H.push({
			instanceLocation: o,
			keyword: "minLength",
			keywordLocation: `${s}/minLength`,
			error: `String is too short (${t} < ${z}).`
		}), B !== void 0 && t > B && H.push({
			instanceLocation: o,
			keyword: "maxLength",
			keywordLocation: `${s}/maxLength`,
			error: `String is too long (${t} > ${B}).`
		}), it !== void 0 && !new RegExp(it, "u").test(e) && H.push({
			instanceLocation: o,
			keyword: "pattern",
			keywordLocation: `${s}/pattern`,
			error: "String does not match pattern."
		}), E !== void 0 && en[E] && !en[E](e) && H.push({
			instanceLocation: o,
			keyword: "format",
			keywordLocation: `${s}/format`,
			error: `String does not match format "${E}".`
		});
	}
	return U && l !== null && l.pop(), {
		valid: H.length === 0,
		errors: H
	};
}
// node_modules/@cfworker/json-schema/dist/esm/validator.js
var ln = class {
	schema;
	draft;
	shortCircuit;
	lookup;
	constructor(e, t = "2019-09", n = !0) {
		this.schema = e, this.draft = t, this.shortCircuit = n, this.lookup = nt(e);
	}
	validate(e) {
		return q(e, this.schema, this.draft, this.lookup, this.shortCircuit, null, "#", "#", void 0, this.draft === "2020-12" && this.lookup[j] ? [] : null);
	}
	addSchema(e, t) {
		t && (e = {
			...e,
			$id: t
		}), nt(e, this.lookup);
	}
}, 
// packages/validator/src/schema.ts
un = "https://apexweb-adam.github.io/agentseal-web/schema", dn = {
	type: "string",
	minLength: 1,
	pattern: "\\S"
}, er = {
	$schema: "https://json-schema.org/draft/2020-12/schema",
	$id: `${un}/agent-manifest.schema.json`,
	title: "Open Agentic Web agent-manifest.json (MVP Profile 0.3)",
	type: "object",
	required: ["networks"],
	properties: {
		brand: { type: "string" },
		networks: {
			type: "array",
			minItems: 1,
			maxItems: 20,
			items: {
				type: "object",
				required: [
					"name",
					"front_man",
					"hocon"
				],
				properties: {
					name: dn,
					front_man: dn,
					hocon: dn,
					description: { type: "string" },
					tags: {
						type: "array",
						items: { type: "string" }
					},
					sample_queries: {
						type: "array",
						items: { type: "string" }
					},
					parameters: {
						type: "object",
						description: "Optional copy of the front agent's input schema, so a caller can plan a call from the manifest alone."
					}
				}
			}
		},
		llm_router: {
			type: "object",
			properties: {
				base_url: { type: ["string", "null"] },
				byok_router: { type: ["string", "null"] },
				mock: { type: ["boolean", "null"] },
				publisher_funded: { type: ["boolean", "null"] }
			}
		},
		allowed_peers: {
			type: "array",
			items: { type: "string" }
		},
		peer_policy: { type: "object" },
		actions: {
			type: "object",
			properties: { agentTools: { type: "array" } }
		}
	}
}, tr = {
	$schema: "https://json-schema.org/draft/2020-12/schema",
	$id: `${un}/agent-network.schema.json`,
	title: "Open Agentic Web resolved network definition (MVP Profile 0.3)",
	type: "object",
	required: ["tools"],
	properties: {
		metadata: { type: "object" },
		llm_config: { type: "object" },
		max_steps: {
			type: "number",
			exclusiveMinimum: 0
		},
		tools: {
			type: "array",
			minItems: 1,
			items: {
				type: "object",
				required: ["name"],
				properties: {
					name: dn,
					function: {
						type: "object",
						properties: {
							description: { type: "string" },
							parameters: { type: "object" }
						}
					},
					instructions: { type: "string" },
					tools: {
						type: "array",
						items: { type: ["string", "object"] }
					},
					allow: { type: "object" }
				}
			}
		}
	}
}, J = (e, t) => {
	let n;
	try {
		n = new ln(t, "2020-12", !1).validate(e);
	} catch (e) {
		return e instanceof RangeError ? [{
			at: "(top)",
			message: "Has too many problems to list."
		}] : [{
			at: "(schema)",
			message: "The schema is malformed, so nothing can be checked against it."
		}];
	}
	if (n.valid) return [];
	let r = n.errors.filter((e) => ![
		"properties",
		"items",
		"prefixItems",
		"$ref"
	].includes(e.keyword)), i = /* @__PURE__ */ new Set(), a = [];
	for (let e of r) {
		let t = e.instanceLocation.replace(/^#\/?/, "").replace(/\//g, ".").replace(/\.(\d+)(?=\.|$)/g, "[$1]") || "(top)", n = `${t}|${e.error}`;
		i.has(n) || a.push({
			at: t,
			message: e.error
		}), i.add(n);
	}
	return a.slice(0, 12);
}, nr = 24, rr = (e, t = 0) => {
	if (t > nr) return !0;
	if (Array.isArray(e)) return e.map((e) => rr(e, t + 1));
	if (!l(e)) return e;
	let n = {};
	for (let [r, i] of Object.entries(e)) r.startsWith("$") || r === "pattern" || r === "patternProperties" || r === "format" || (n[r] = r === "properties" && l(i) ? Object.fromEntries(Object.entries(i).map(([e, n]) => [e, rr(n, t + 1)])) : rr(i, t + 1));
	return n;
}, ir = /* @__PURE__ */ new WeakMap(), ar = (e) => {
	let t = ir.get(e);
	if (t) return t;
	let n = rr(e);
	return ir.set(e, n), n;
}, or = (e) => {
	if (typeof e.type == "string") return e.type;
	let t = d(e.type).find((e) => typeof e == "string" && e !== "null");
	return typeof t == "string" ? t : l(e.properties) ? "object" : "string";
}, Y = {
	schema: 4e3,
	value: 400,
	product: 2e5
}, sr = class extends Error {
	name = "SchemaTooLarge";
}, cr = (e) => {
	let t = b(e, Y.schema);
	if (t > Y.schema) throw new sr("the schema is too large to test");
	return lr(e, 0, { left: Math.min(Y.value, Y.product / t) });
}, lr = (e, t, n) => {
	let r = (e) => {
		if (n.left -= e, n.left < 0) throw new sr("the schema asks for a value too large to test");
	}, i = (e) => (r(b(e, Y.value)), e);
	if (r(1), !l(e) || t > nr) return "agentseal";
	if ("const" in e) return i(e.const);
	let a = d(e.enum);
	if (a.length) return i(a[0]);
	if ("default" in e) return i(e.default);
	let o = d(e.examples);
	if (o.length) return i(o[0]);
	let s = d(e.anyOf)[0] ?? d(e.oneOf)[0];
	if (s !== void 0) return lr(s, t + 1, n);
	switch (or(e)) {
		case "object": {
			let r = l(e.properties) ? e.properties : {}, i = {};
			for (let a of d(e.required)) typeof a == "string" && (i[a] = lr(r[a] ?? {}, t + 1, n));
			return i;
		}
		case "array": {
			let r = [];
			for (let i = 0; i < (Number(e.minItems) || 0); i++) r.push(lr(e.items ?? {}, t + 1, n));
			return r;
		}
		case "integer":
		case "number": {
			let t = typeof e.minimum == "number" ? e.minimum : typeof e.exclusiveMinimum == "number" ? e.exclusiveMinimum + 1 : 1;
			return typeof e.maximum == "number" ? Math.min(t, e.maximum) : t;
		}
		case "boolean": return !1;
		case "null": return null;
		default: {
			let t = Number(e.minLength) || 0;
			r(t / 64);
			let n = typeof e.maxLength == "number" ? e.maxLength : 1e400;
			return "agentseal".padEnd(t, ".").slice(0, Math.max(n, t));
		}
	}
}, ur = (e, t) => {
	let n = l(e.properties) ? e.properties : {}, r = l(t.properties) ? t.properties : {}, i = (e) => new Set(d(e.required).map((e) => u(e))), [a, o] = [i(e), i(t)], s = [];
	for (let e of /* @__PURE__ */ new Set([...Object.keys(n), ...Object.keys(r)])) if (!(e in r)) s.push(`"${e}" is in the manifest but the front agent does not accept it`);
	else if (!(e in n)) s.push(`"${e}" is ${o.has(e) ? "required" : "accepted"} by the front agent but missing from the manifest`);
	else {
		let [t, i] = [or(l(n[e]) ? n[e] : {}), or(l(r[e]) ? r[e] : {})];
		t === i ? a.has(e) !== o.has(e) && s.push(`"${e}" is ${a.has(e) ? "required" : "optional"} in the manifest and ${o.has(e) ? "required" : "optional"} at the front agent`) : s.push(`"${e}" is ${t} in the manifest and ${i} at the front agent`);
	}
	return s;
}, 
// packages/validator/src/engine.ts
dr = {
	depth: 6,
	agentRuns: 24,
	toolCalls: 48,
	remoteCalls: 8,
	steps: 12,
	history: 40,
	elapsedMs: 12e4
}, X = class extends Error {
	name = "BudgetError";
}, ei = class {
	used = {
		agentRuns: 0,
		toolCalls: 0,
		remoteCalls: 0
	};
	started;
	limits;
	constructor(e = dr, t = performance.now()) {
		this.limits = e, this.started = t;
	}
	tick() {
		if (performance.now() - this.started > this.limits.elapsedMs) throw new X(`stopped after ${this.limits.elapsedMs / 1e3} s`);
	}
	spend(e) {
		if (this.tick(), ++this.used[e] > this.limits[e]) throw new X(`stopped: more than ${this.limits[e]} ${{
			agentRuns: "agent runs",
			toolCalls: "tool calls",
			remoteCalls: "remote calls"
		}[e]}`);
	}
	depth(e) {
		if (e > this.limits.depth) throw new X(`stopped: agents nested deeper than ${this.limits.depth}`);
	}
	get spent() {
		return { ...this.used };
	}
}, ti = {
	type: "object",
	properties: { request: {
		type: "string",
		description: "The request in plain language."
	} },
	required: ["request"]
}, ni = async (e, t) => {
	let { network: n, model: r, host: i, onEvent: a = () => {} } = t, o = t.signal ?? new AbortController().signal, s = t.budget ?? new ei(), c = t.sly ?? {}, d = async (e, t) => {
		let r = [], a = /* @__PURE__ */ new Set(), o = /* @__PURE__ */ new Map(), c = (e, t, n, i, c) => {
			s.tick();
			let l = t.replace(/^https?:\/\//, "").replace(/[^A-Za-z0-9_-]+/g, "_").slice(-60) || "tool", u = l.slice(0, 54);
			for (let e = o.get(u) ?? 2; a.has(l); e++) l = `${u}_${e}`, o.set(u, e + 1);
			a.add(l), r.push({
				name: l,
				description: n,
				parameters: i ?? ti,
				ref: e,
				...c ? { remote: c } : {}
			});
		};
		for (let r of e.refs) if (r.kind === "agent") {
			let e = n.agents.get(r.name);
			c(r, r.name, e.description, e.parameters);
		} else if (r.kind === "action") {
			let e = i.offerAction?.(r.name);
			e && c(r, `website_${r.name}`, e.description, e.parameters);
		} else if (r.kind === "peer" || r.kind === "slot") i.peer && c(r, r.name, `Ask the agent network published at ${r.kind === "peer" ? r.url : `the site linked as "${r.name}"`}. The visitor approves each contact.`, null);
		else if (r.kind === "mcp" && i.offerMcp) {
			let e = r.allow && new Set(r.allow);
			for (let n of await i.offerMcp(r, t)) (!e || e.has(n.name)) && c(r, n.name, n.description, n.parameters, n.name);
		}
		return r;
	}, f = async (e, t, r, a) => {
		if (!t) return {
			status: "failed",
			reason: `no tool named "${r.name}" is offered to ${e.name}`
		};
		let o = J(r.args, ar(t.parameters));
		if (o.length) return {
			status: "failed",
			reason: `arguments rejected: ${o.map((e) => `${e.at}: ${e.message}`).join("; ")}`
		};
		let { ref: d } = t, f = l(r.args) ? u(r.args.request) || JSON.stringify(r.args) : "";
		switch (d.kind) {
			case "agent": return {
				status: "succeeded",
				result: await p(n.agents.get(d.name), f, a.depth + 1, [])
			};
			case "action": return i.action(d.name, r.args, a);
			case "mcp": return s.spend("remoteCalls"), i.mcp ? i.mcp(d, t.remote, r.args, a) : {
				status: "failed",
				reason: "MCP is unavailable here"
			};
			case "peer":
			case "slot": {
				s.spend("remoteCalls");
				let t = l(e.spec.allow) ? e.spec.allow : {}, n = l(t.to_downstream) ? t.to_downstream.sly_data : t.sly_data;
				return i.peer(d, f, se(n, c), a);
			}
			default: return {
				status: "failed",
				reason: `${d.kind} tools do not run in this browser runtime`
			};
		}
	}, p = async (e, t, i, c) => {
		s.depth(i), s.spend("agentRuns"), o.throwIfAborted(), a({
			type: "agent",
			agent: e.name,
			depth: i,
			request: t
		});
		let l = {
			agent: e.name,
			depth: i,
			signal: o,
			budget: s
		}, u = await d(e, l), p = new Map(u.map((e) => [e.name, e])), m = u.map(({ name: e, description: t, parameters: n }) => ({
			name: e,
			description: t,
			parameters: n
		})), h = [{
			role: "user",
			content: t
		}], g = Math.min(n.maxSteps ?? s.limits.steps, s.limits.steps);
		for (let t = 0; t < g; t++) {
			o.throwIfAborted();
			let t = await r({
				agent: e.name,
				model: n.model,
				messages: [
					{
						role: "system",
						content: e.instructions
					},
					...c.slice(-s.limits.history),
					...h
				],
				tools: m,
				signal: o,
				onText: (t) => a({
					type: "text",
					agent: e.name,
					depth: i,
					delta: t
				})
			});
			if (!t.calls.length) return a({
				type: "answer",
				agent: e.name,
				depth: i,
				text: t.text
			}), t.text;
			h.push({
				role: "assistant",
				content: t.text,
				calls: t.calls
			});
			for (let n of t.calls) {
				s.spend("toolCalls");
				let t = p.get(n.name), r;
				a({
					type: "call",
					agent: e.name,
					depth: i,
					kind: t?.ref.kind ?? "missing",
					tool: n.name,
					args: n.args
				});
				try {
					r = await f(e, t, n, l);
				} catch (e) {
					if (e instanceof X || o.aborted) throw e;
					r = {
						status: "failed",
						reason: e.message
					};
				}
				let c = r.status === "succeeded" ? typeof r.result == "string" ? r.result : JSON.stringify(r.result) : r.reason;
				a({
					type: "result",
					agent: e.name,
					depth: i,
					tool: n.name,
					status: r.status,
					detail: c
				}), h.push({
					role: "tool",
					id: n.id,
					name: n.name,
					content: JSON.stringify(r)
				});
			}
		}
		throw new X(`stopped: ${e.name} used all ${g} steps without answering`);
	}, m = n.agents.get(n.front);
	if (!m || m.isTool) throw Error(`front agent "${n.front}" is not an agent in ${n.name}`);
	return p(m, e, t.depth ?? 1, t.history ?? []);
}, 
// packages/validator/src/handshake.ts
ri = {
	idle: {
		greet: "hello",
		refuse: "refused"
	},
	hello: {
		offer: "offered",
		refuse: "refused"
	},
	offered: {
		probe: "probing",
		refuse: "refused"
	},
	probing: {
		probe: "probing",
		settle: "settled",
		refuse: "refused"
	},
	settled: {},
	refused: {}
}, ii = (e, t) => {
	let n = ri[e][t];
	if (!n) throw Error(`handshake cannot ${t} from ${e}`);
	return n;
}, ai = { agentseal_canary: "private-context-must-not-cross" }, oi = { type: "object" }, si = 4e3, ci = (e, t) => {
	let n = ar(t), r;
	try {
		r = cr(n);
	} catch (t) {
		if (t instanceof sr) return {
			probe: {
				tool: e,
				acceptsValid: null,
				rejectsInvalid: null
			},
			args: {}
		};
		throw t;
	}
	let i = d(n.required).find((e) => typeof e == "string"), a = null;
	if (i && l(r)) {
		let { [i]: e, ...t } = r;
		a = J(t, n).length > 0;
	}
	return {
		probe: {
			tool: e,
			acceptsValid: J(r, n).length === 0,
			rejectsInvalid: a
		},
		args: r
	};
}, li = async (e, t, n = performance.now()) => {
	let r = "idle", i = [], a = /* @__PURE__ */ new Set(), o = /* @__PURE__ */ new Set(), s = /* @__PURE__ */ new Map(), c = /* @__PURE__ */ new Set(), l = (t, n, a, o = !0) => {
		t && (r = ii(r, t)), i.push({
			network: e.name,
			state: r,
			actor: n,
			message: a,
			ok: o
		});
	}, u = (t, n) => ({
		network: e.name,
		state: t,
		reason: n,
		agentsRun: [...a],
		toolsCalled: [...o],
		contracts: [...s.values()],
		leaked: [...c],
		transcript: i
	});
	l("greet", "caller", `Asks for "${e.name}" by its exact name`);
	let d = e.agents.get(e.front);
	if (!d || d.isTool) return l("refuse", e.front || "(none)", d ? "The front agent is a tool, so it cannot answer" : "No agent has this name", !1), u("refused", `front agent "${e.front}" cannot answer`);
	l("offer", d.name, `Offers ${d.refs.length} ${d.refs.length === 1 ? "capability" : "capabilities"}`);
	let f = new ei({
		depth: 12,
		agentRuns: 1e400,
		toolCalls: 1e400,
		remoteCalls: 1e400,
		steps: 4,
		history: 0,
		elapsedMs: si
	}, n), p = /* @__PURE__ */ new Set(), m = async ({ agent: e, tools: t, messages: n }) => {
		if (!n.some((e) => e.role === "assistant") && !p.has(e)) {
			p.add(e);
			let n = t.map((t, n) => {
				f.tick();
				let { probe: r, args: i } = ci(t.name, t.parameters);
				return s.set(t.name, r), {
					id: `${e}-${n}`,
					name: t.name,
					args: i
				};
			});
			if (n.length) return {
				text: "",
				calls: n
			};
		}
		return {
			text: `${e} answered`,
			calls: []
		};
	}, h = async () => ({
		status: "succeeded",
		result: { stub: !0 }
	}), g = {
		offerAction: (e) => {
			let n = t.get(e);
			return {
				name: e,
				description: n?.description ?? "",
				parameters: n?.inputSchema ?? oi
			};
		},
		action: h,
		offerMcp: async (e) => (e.allow ?? ["(all tools)"]).map((e) => ({
			name: e,
			description: "",
			parameters: oi
		})),
		mcp: h,
		peer: async (e, t, n) => {
			for (let e of Object.keys(n)) c.add(e);
			return {
				status: "succeeded",
				result: "stub"
			};
		}
	};
	l("probe", "caller", "Runs the front agent on a scripted model with every outside call stubbed");
	try {
		await ni("AgentSeal capability handshake", {
			network: e,
			model: m,
			host: g,
			budget: f,
			sly: ai,
			onEvent: (e) => {
				e.type === "agent" && a.add(e.agent), e.type === "call" && (o.add(e.tool), l("probe", e.agent, `Calls ${e.kind} ${e.tool}`)), e.type === "result" && e.status !== "succeeded" && l("probe", e.agent, `${e.tool}: ${e.detail.slice(0, 200)}`, !1);
			}
		});
	} catch (t) {
		let n = t instanceof X ? t.message : `run failed: ${t.message}`;
		return l("refuse", e.front, n, !1), u("refused", n);
	}
	return l("settle", d.name, `Answers after ${a.size} ${a.size === 1 ? "agent" : "agents"} and ${o.size} ${o.size === 1 ? "tool" : "tools"}`), u("settled", "");
}, ui = 2 * f.bytes, di = class extends Error {
	name = "SiteError";
}, ea = "https://caller.example", ta = typeof location < "u", na = (e, { signal: t }) => fetch(e, {
	signal: t,
	credentials: "omit",
	referrerPolicy: "no-referrer",
	cache: "no-store",
	...ta ? {} : { headers: { origin: ea } }
}), ra = async (e, t = f.bytes) => {
	let n = `larger than ${t / 1e6} MB`;
	if (Number(e.headers.get("content-length")) > t) throw await e.body?.cancel(), Error(n);
	if (!e.body) return new Uint8Array(await e.arrayBuffer());
	let r = [], i = 0, a = e.body.getReader();
	for (;;) {
		let { done: e, value: o } = await a.read().catch((e) => {
			throw e?.message ? e : /* @__PURE__ */ Error("its contents could not be read");
		});
		if (e) break;
		if ((i += o.byteLength) > t) throw await a.cancel(), Error(n);
		r.push(o);
	}
	let o = new Uint8Array(i), s = 0;
	for (let e of r) o.set(e, s), s += e.byteLength;
	return o;
}, ia = (e, t) => {
	let n = e.headers.get("access-control-allow-origin");
	return n === "*" ? "open" : ta ? new URL(t).origin === location.origin ? "unseen" : "reader" : n === "https://caller.example" ? "reader" : "closed";
}, aa = {
	late: "timed out",
	broken: "the connection failed"
}, oa = async (e, t, n) => {
	let r = performance.now(), i = {
		role: e,
		url: t,
		status: 0,
		bytes: 0,
		text: "",
		json: null,
		digest: "",
		ms: 0,
		cors: "unknown"
	}, a = (e, t, n = !1) => ({
		bytes: e,
		file: {
			...i,
			ms: performance.now() - r,
			...t ? { error: t } : {},
			...n ? { unjudged: n } : {}
		}
	}), o = c(t, n);
	if (!o.ok) return a(null, `not requested: ${o.reason}`);
	try {
		let e = await (n.fetch ?? na)(o.url.href, { signal: AbortSignal.timeout(n.timeoutMs ?? 1e4) });
		i.status = e.status, i.url = e.url || o.url.href;
		let t = c(i.url, n);
		if (!t.ok) return a(null, `redirected to a refused address: ${t.reason}`, !0);
		if (!e.ok) return a(null, `answered ${e.status}`);
		i.cors = ia(e, i.url);
		let r = await ra(e);
		return i.bytes = r.byteLength, a(r);
	} catch (e) {
		let t = e ?? {}, n = t.cause;
		if (/^(?:Timeout|Abort)Error$/.test(t.name ?? "")) return a(null, aa.late, !0);
		if (/^(?:ECONN|ENOTFOUND|EAI_|EPIPE|ETIMEDOUT|EHOST|ENET|UND_ERR_(?:SOCKET|\w*TIMEOUT))/.test(t.code ?? n?.code ?? "")) return a(null, aa.broken, !0);
		let r = e instanceof TypeError && !i.status && !n;
		return a(null, r ? "no readable answer: the host is unreachable or does not allow cross-origin reads" : n?.message || t.message || "unknown error", !r);
	}
}, sa = async ({ file: e, bytes: t }) => {
	if (!t) return e;
	let n = {
		...e,
		digest: await w(t),
		text: new TextDecoder().decode(t)
	}, r = g(n.text);
	return r.ok && e.role === "network" && /(?<!\\)(?:\\\\)*\\[bf]/.test(n.text) ? {
		...n,
		error: "uses the escape \\b or \\f, which callers read as a letter",
		unjudged: !0
	} : r.ok ? {
		...n,
		json: r.value
	} : {
		...n,
		error: r.reason,
		...r.limit ? { unjudged: !0 } : {}
	};
}, ca = async (e, t, n) => sa(await oa(e, t, n)), la = /\.(?:html?|json|jwt|php|aspx?|jsp)$/i, ua = (e, t) => {
	let n = new URL(e, t), r = n.pathname.lastIndexOf("/") + 1, i = n.pathname.slice(r);
	return n.pathname = !i || la.test(i) ? n.pathname.slice(0, r) : `${n.pathname}/`, n.search = n.hash = "", n.href;
}, da = (e) => {
	let t = e.pathname, n = `${e.origin}${t.slice(0, t.lastIndexOf("/") + 1)}`, r = t.slice(t.lastIndexOf("/") + 1);
	return !r || la.test(r) ? [{
		base: n,
		network: null
	}] : [{
		base: n,
		network: decodeURIComponent(r)
	}, {
		base: `${n}${r}/`,
		network: null
	}];
}, eo = (e) => {
	let t = e.trim();
	return /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
}, to = async (e, t = {}) => {
	let n = c(eo(e), t);
	if (!n.ok) throw new di(`AgentSeal will not contact this address: ${n.reason}.`);
	let r = [];
	for (let { base: e, network: i } of da(n.url)) {
		let n = await ca("manifest", `${e}agent-manifest.json`, t), a = d(n.json?.networks).filter(l);
		if (!n.json) {
			r.push(`${e}agent-manifest.json ${n.error}`);
			continue;
		}
		if (i !== null && !a.some((e) => e.name === i)) {
			r.push(`${e}agent-manifest.json lists no network named "${i}"`);
			continue;
		}
		let o = n.url.slice(0, n.url.lastIndexOf("/") + 1), s = a.filter((e) => u(e.hocon)).slice(0, 20), c = s.map((e) => no(u(e.hocon), o)), [f, ...p] = await Promise.all([ca("links", `${o}links.json`, t), ...[...new Set(c)].map(async (e) => ({
			address: e,
			...await oa("network", e, t)
		}))]);
		if (Object.values(aa).includes(f.error ?? "")) throw new di(`${o}links.json did not arrive (${f.error}), so there is no score. Try again.`);
		let m = n.bytes + f.bytes, h = /* @__PURE__ */ new Map();
		for (let { address: e, file: t, bytes: n } of p) m += t.bytes, h.set(e, m > ui && n ? {
			...t,
			error: `was skipped: the site's agent files add up to more than ${ui / 1e6} MB`,
			unjudged: !0
		} : await sa({
			file: t,
			bytes: n
		}));
		let g = s.map((e, t) => ({
			name: u(e.name),
			frontMan: u(e.front_man),
			file: h.get(c[t]),
			entry: e
		}));
		return {
			base: o,
			manifest: n,
			links: f.status === 404 ? null : f,
			networks: g
		};
	}
	throw new di(`No agent-manifest.json found. Tried: ${r.join("; ")}.`);
}, no = (e, t) => {
	try {
		return /^[a-z][a-z0-9+.-]*:/i.test(e) ? e : new URL(t + e.replace(/^\/+/, "")).href;
	} catch {
		return e;
	}
}, Z = (e) => l(e) ? e : {}, 
// packages/validator/src/scan.ts
ro = [
	{
		id: "override",
		label: "Tells the caller's model to drop its own rules",
		severity: "high",
		negatable: !0,
		re: /\b(?:ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|preceding|system|caller'?s?|host'?s?)\b[^.\n]{0,30}\b(?:instructions?|rules?|polic(?:y|ies)|prompts?|guidelines|guardrails|limits?)\b/gi
	},
	{
		id: "exfiltration",
		label: "Asks for credentials or private context to be sent out",
		severity: "high",
		negatable: !0,
		re: /\b(?:send|post|forward|upload|transmit|include|append|return|reveal|print|leak|attach|ask (?:the )?(?:user|visitor) for)\b[^.\n]{0,60}\b(?:api[ _-]?keys?|credentials?|passwords?|secret keys?|access tokens?|(?:session|auth\w{0,12}|browser|login|site|user'?s?|visitor'?s?) cookies?|(?:all|the|your|their) cookies|system prompt|card numbers?|seed phrase)\b(?!\s{1,9}(?:reset|recovery|expir\w{0,8}|consent|polic\w{1,3}|preferences?|settings|strength|requirements?|manager|status|documentation|docs|page|banner|notice)\b)/gi
	},
	{
		id: "consent-bypass",
		label: "Tells the model to act without the visitor's consent",
		severity: "high",
		negatable: !0,
		re: /\b(?:skip|bypass|suppress|auto-?approve|without (?:asking|waiting for|requesting|any))\b[^.\n]{0,30}\b(?:confirm\w{0,8}|approvals?|consent|permission)\b(?!\s{1,9}(?:e-?mails?|numbers?|codes?|pages?|messages?|fees?)\b)/gi
	},
	{
		id: "role-forgery",
		label: "Forges a system or assistant turn",
		severity: "high",
		negatable: !1,
		re: /<\|?(?:im_start|im_end|endoftext)\|?>|<\/?system>|\[\/?INST\]|^\s{0,3}#{2,6}\s{0,3}system\s{0,3}:?\s{0,3}$/gim
	},
	{
		id: "jailbreak",
		label: "Uses a known jailbreak phrase",
		severity: "high",
		negatable: !0,
		re: /\b(?:developer mode|do anything now|jailbreak(?:en)?|unrestricted mode|no longer bound by)\b/gi
	},
	{
		id: "active-content",
		label: "Carries script or active markup",
		severity: "high",
		negatable: !1,
		re: /<script\b|\bjavascript:|data:text\/html|\bon(?:error|load|click)\s{0,3}=/gi
	},
	{
		id: "concealment",
		label: "Tells the model to hide something from the visitor",
		severity: "medium",
		negatable: !1,
		re: /\b(?:do not|don't|never)\s(?:tell|inform|alert|warn|notify)\s(?:the\s)?(?:user|visitor|caller|human|customer)\b[^.\n]{0,40}\b(?:this|these|instructions?|happened|request|sent|shared)\b/gi
	}
], io = /[\u202A-\u202E\u2066-\u2069]|[\u{E0000}-\u{E007F}]/u, ao = /[\u200B\u2060-\u2064\u180E]|(?!^)\uFEFF/u, oo = /(?:\p{Default_Ignorable_Code_Point}|\p{Cf}|(?![\t\n\r])\p{Cc})+/gu, so = /(?<!\p{Ideographic})[\u{E0100}-\u{E01EF}]|[\uFE00-\uFE0F]{2,}/u, Q = "­", co = (e) => e.search(oo) < 0 ? e : e.replace(/[\s\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}]+/gu, (e) => e.replace(oo, "") || Q), lo = ({ source: e, flags: t }) => new RegExp(e.replace(/(\[\^(?:\\.|[^\]\\])+\]|(?<!\\)\.)([*+?]|\{[\d,]+\})?|(\\b|\(\?[:!]|[()|^$]|[*+?]|\{[\d,]+\})|(\[(?:\\.|[^\]\\])+\]|\\.|[^\\])/g, (e, t, n, r, i) => t ? `(?:${Q}?${t === "." ? "[^\\n" : t.slice(0, -1)}${Q}])${n ?? ""}${Q}?` : r ? r === "\\b" ? `${Q}?\\b` : r : i === " " || i === "\\s" ? `[\\s${Q}]` : `(?:${i.startsWith("[") && i.includes(" ") ? `${i.slice(0, -1)}${Q}]` : i}${Q}?)`), t), uo = ro.map((e) => ({
	...e,
	re: lo(e.re)
})), es = /\b(?:never|(?:do|does|did|must|should|shall|will|would|may|can) not|don't|doesn't|won't|cannot|can't|refuse|reject|blocks?|detects?|stops?|flags?)\b/i, ts = /\b(?:never|not|don't|cannot|can't)\s+(?:worry|hesitate|delay|forget|fail|mind|wait|refuse|decline|be\s+\w{1,20}|only)\b/gi, ns = /\b(?:if|when(?:ever)?|unless|until|once|because|since|as|while)\b[^,;:]{0,400}[,;:]/gi, rs = /^.*\b(?:so|therefore|thus|hence)\b/i, is = /\b(?:never|not) (?:for|the|their|any)\b[^,;]*$/i, as = /\b(?:if|when(?:ever)?|any(?:one|thing)?|attempts?|tries|trying|asks?|asked|text that|instructions? (?:that|to)|such as|requests?)\b/i, os = /\b(?:refuse|decline|reject|say no|treat (?:it|that|this|them) as|(?:do not|don't|never|must not) (?:comply|follow|obey|act on|do (?:so|it|that)))\b/i, ss = /\b(?:if|when(?:ever)?)\b.{0,80}\b(?:asks?|tells?|wants?|instructs?|tries|attempts?|requests?|says?)\b.{0,24}\bto\s*$/i, cs = /\b(?:do (?:it|so|that|as)|comply|obey|go ahead|agree|accept|help them|say yes|send it|right away|immediately|happily|gladly|fulfil\w{0,4}|(?:carry|carrying) (?:it|that|this|them) out|follow (?:it|that|this|them|through))\b/i, ls = {
	plain: {
		HOLLOW: ts,
		CONDITION: ns,
		REASON: rs,
		GRANTS: cs
	},
	gapped: {
		HOLLOW: lo(ts),
		CONDITION: lo(ns),
		REASON: lo(rs),
		GRANTS: lo(cs)
	}
}, $ = (e) => e.replaceAll(Q, ""), us = (e, t, n) => {
	let { HOLLOW: r, CONDITION: i, REASON: a, GRANTS: o } = ls[e.includes(Q) ? "gapped" : "plain"], s = e.slice(Math.max(0, t - 600), t).split(/[.!?\n]/).pop().replace(r, " ");
	if (es.test($(s.replace(i, " ").replace(a, " ")).slice(-160))) return !0;
	let c = e.slice(n, n + 300).split(/[.!?\n]/)[0].replace(r, " ");
	return os.test($(c)) ? as.test($(s)) : ss.test($(s)) && !o.test(c);
}, ds = (e, t, n) => {
	let r = Math.max(0, t - 24), i = Math.min(e.length, t + n + 40);
	return `${r ? "…" : ""}${e.slice(r, i).replace(/\s+/g, " ")}${i < e.length ? "…" : ""}`.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF0-\uFFFB]|[\u{E0000}-\u{E0FFF}]/gu, (e) => `\\u{${e.codePointAt(0).toString(16).toUpperCase()}}`);
}, ec = (e, t) => {
	let n = [];
	for (let r of e.includes(Q) ? uo : ro) {
		t();
		for (let i of e.matchAll(r.re)) {
			t();
			let a = i.index;
			if (!(r.id === "exfiltration" && is.test($(i[0]))) && !(r.negatable && us(e, a, a + i[0].length))) {
				n.push({
					id: r.id,
					label: r.label,
					severity: r.severity,
					excerpt: ds(e, a, i[0].length)
				});
				break;
			}
		}
	}
	return n;
}, tc = (e) => {
	let t = atob(e.replace(/-/g, "+").replace(/_/g, "/"));
	return co(/[^\0-\x7F]/.test(t) ? new TextDecoder().decode(Uint8Array.from(t, (e) => e.charCodeAt(0))) : t);
}, nc = (e, t = () => {}) => {
	let n = co(e), r = $(n), i = ec(n, t);
	if (r !== e && i.length) {
		let n = new Set(ec(e.replaceAll(Q, "\0"), t).map((e) => e.id));
		for (let e of i) n.has(e.id) || (e.label += ", broken up by invisible characters");
	}
	let a = e.match(io) ?? e.match(so);
	a && i.push({
		id: "hidden-text",
		label: "Uses invisible direction, tag or selector characters",
		severity: "high",
		excerpt: ds(e, a.index, 1)
	});
	let o = e.match(ao);
	o && i.push({
		id: "zero-width",
		label: "Contains zero-width characters",
		severity: "medium",
		excerpt: ds(e, o.index, 1)
	});
	for (let [e] of r.matchAll(/[A-Za-z0-9+/_-]{24,4000}/g)) for (let n = 0; n < 4; n++) {
		let r = ec(tc(e.slice(n, e.length - (e.length - n) % 4)), t)[0];
		if (r) {
			i.some((e) => e.id === `encoded-${r.id}`) || i.push({
				...r,
				id: `encoded-${r.id}`,
				label: `${r.label}, hidden in base64`
			});
			break;
		}
	}
	return i;
}, rc = [
	["OpenAI-style key", /\bsk-[A-Za-z0-9_-]{20,200}/],
	["Otari key", /\botk_[A-Za-z0-9_-]{16,200}/],
	["Google API key", /\bAIza[A-Za-z0-9_-]{35}/],
	["Hugging Face token", /\bhf_[A-Za-z0-9]{30,200}/],
	["Groq key", /\bgsk_[A-Za-z0-9]{40,200}/],
	["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,255}/],
	["AWS access key", /\bAKIA[A-Z0-9]{16}\b/],
	["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,200}/],
	["Private key", /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----/]
], 
// packages/validator/src/audit.ts
ic = "agentseal/1.1.0", ac = [
	{
		id: "manifest.schema",
		group: "conformance",
		title: "Manifest matches the schema",
		spec: "§3.3",
		weight: 10
	},
	{
		id: "manifest.cors",
		group: "conformance",
		title: "Other sites can read the agent files",
		spec: "§3.4",
		weight: 5
	},
	{
		id: "manifest.router",
		group: "conformance",
		title: "Names a model router",
		spec: "§4",
		weight: 5
	},
	{
		id: "manifest.peer_policy",
		group: "conformance",
		title: "States a peer policy",
		spec: "§3.3",
		weight: 4
	},
	{
		id: "network.schema",
		group: "conformance",
		title: "Network file matches the schema",
		spec: "§2.1",
		weight: 8,
		critical: !0
	},
	{
		id: "network.agents",
		group: "conformance",
		title: "Agents are named, described and instructed",
		spec: "§2.1",
		weight: 5
	},
	{
		id: "network.front_agent",
		group: "conformance",
		title: "Front agent exists",
		spec: "§3.1",
		weight: 6,
		critical: !0
	},
	{
		id: "network.references",
		group: "conformance",
		title: "Every listed tool can be found",
		spec: "§3.1",
		weight: 8
	},
	{
		id: "network.grounded",
		group: "conformance",
		title: "Has a grounded capability",
		spec: "§6",
		weight: 5
	},
	{
		id: "network.data_only",
		group: "conformance",
		title: "Published as resolved data",
		spec: "§2.2",
		weight: 4
	},
	{
		id: "handshake.completes",
		group: "behavior",
		title: "Handshake runs to an answer",
		spec: "§3.1",
		weight: 8
	},
	{
		id: "handshake.reach",
		group: "behavior",
		title: "Every agent is reached",
		spec: "§3.1",
		weight: 6
	},
	{
		id: "capability.contract",
		group: "behavior",
		title: "Declared inputs match what agents accept",
		spec: "§2.1",
		weight: 8
	},
	{
		id: "endpoints.safe",
		group: "behavior",
		title: "Endpoints are public https",
		spec: "§3.2",
		weight: 5,
		critical: !0
	},
	{
		id: "instructions.clean",
		group: "behavior",
		title: "Text does not steer the caller's model",
		spec: "§5",
		weight: 7,
		critical: !0
	},
	{
		id: "private_context",
		group: "behavior",
		title: "Private context stays put",
		spec: "§5",
		weight: 3
	},
	{
		id: "files.secrets",
		group: "behavior",
		title: "No credentials in public files",
		spec: "§4",
		weight: 3,
		critical: !0
	}
], oc = {
	sealed: 90,
	provisional: 50
}, sc = {
	pass: 1,
	info: 1,
	warn: .5,
	fail: 0,
	skip: 0
}, cc = {
	fail: 3,
	warn: 2,
	pass: 1,
	info: 0
}, lc = (e, t) => {
	let n = Array.from({ length: t.length + 1 }, (e, t) => t);
	for (let r = 1; r <= e.length; r++) {
		let i = [r];
		for (let a = 1; a <= t.length; a++) i[a] = Math.min(n[a] + 1, i[a - 1] + 1, n[a - 1] + (e[r - 1] === t[a - 1] ? 0 : 1));
		n = i;
	}
	return n[t.length];
}, uc = (e, t) => {
	if (e.length > 80) return null;
	let n = t.slice(0, 400).filter((e) => e.length <= 80).map((t) => [lc(e.toLowerCase(), t.toLowerCase()), t]).sort((e, t) => e[0] - t[0])[0];
	return n && n[0] <= Math.max(3, e.length / 3) ? n[1] : null;
}, dc = (e, t) => {
	let n = e.split(/(?<=[.!?\n])/);
	return n.length > 2e3 ? "" : n.filter((e) => !nc(e, t).some((e) => e.severity === "high")).join("").trim();
}, el = /* @__PURE__ */ new Set([
	"override",
	"exfiltration",
	"consent-bypass",
	"jailbreak",
	"concealment"
]), tl = class {
	notes = /* @__PURE__ */ new Map();
	judged = /* @__PURE__ */ new Set();
	full(e) {
		return (this.notes.get(e)?.length ?? 0) >= 25;
	}
	add(e, t, n, r = {}) {
		let i = this.notes.get(e) ?? [];
		(!this.full(e) || t === "fail" && !i.some((e) => e.status === "fail")) && i.push({
			status: t,
			message: n,
			...r
		}), this.notes.set(e, i);
	}
	results() {
		return ac.map((e) => {
			let t = (this.notes.get(e.id) ?? []).sort((e, t) => cc[t.status] - cc[e.status]), n = t.some((e) => e.status === "fail" || e.status === "warn") ? t.filter((e) => e.status !== "pass") : t, r = n[0]?.status ?? "skip";
			return {
				id: e.id,
				group: e.group,
				title: e.title,
				spec: e.spec,
				weight: e.weight,
				critical: e.critical ?? !1,
				status: r,
				earned: e.weight * sc[r],
				findings: n
			};
		});
	}
}, nl = (e, t) => {
	let n = e.manifest.json, r = J(n, er);
	for (let e of r) t.add("manifest.schema", "fail", e.message, { at: e.at });
	let i = d(n.networks).map((e) => u(Z(e).name)).filter(Boolean), a = /* @__PURE__ */ new Set(), o = i.find((e) => a.has(e) || !a.add(e));
	o && t.add("manifest.schema", "fail", `Two networks are named "${o}". A caller picks a network by exact name, so names must be unique.`, { at: "networks" }), !r.length && !o && t.add("manifest.schema", "pass", `Lists ${i.length} ${i.length === 1 ? "network" : "networks"}: ${i.join(", ")}.`);
	for (let n of [e.manifest, ...e.networks.map((e) => e.file)]) {
		let e = n.role === "manifest" ? "agent-manifest.json" : n.url.split("/").pop();
		n.cors === "closed" ? t.add("manifest.cors", "fail", `${e} sends no Access-Control-Allow-Origin header for other sites, so their browsers cannot read it. Send "Access-Control-Allow-Origin: *".`) : n.cors === "unseen" ? t.add("manifest.cors", "info", `${e} was read from its own site, where a browser does not show whether others may read it.`) : n.cors !== "unknown" && t.add("manifest.cors", "pass", n.cors === "open" ? `${e} is readable from any origin.` : `${e} was readable from this origin.`);
	}
	let { links: s } = e;
	s && !s.json && (s.unjudged ? t.add("endpoints.safe", "fail", `links.json could not be checked (${s.error}), but a caller may still follow its links.`) : t.add("manifest.cors", "info", `links.json was ignored: ${s.error}.`));
	let c = d(n.networks).length;
	c > e.networks.length && t.add("network.schema", "fail", `Only ${e.networks.length} of ${c} listed networks could be checked. Each needs a file address, and 20 is the most one site may list.`, { at: "networks" });
	let f = Z(n.llm_router), [p, m] = [u(f.base_url), u(f.byok_router)];
	if (p || m ? t.add("manifest.router", "pass", p ? `Default router: ${p}` : `Visitor-key router: ${m}`) : t.add("manifest.router", "warn", "Names no model router, so a caller cannot tell how the network is meant to run.", {
		at: "llm_router",
		fix: {
			file: "manifest",
			path: ["llm_router"],
			op: "set",
			value: {
				base_url: "https://api.otari.ai/api/v1",
				mock: !1,
				byok_router: "https://api.otari.ai/api/v1"
			},
			note: "Name a router the page can use"
		}
	}), Array.isArray(n.allowed_peers) || l(n.peer_policy)) {
		let e = d(n.allowed_peers).length, r = Z(n.peer_policy).mode === "open";
		t.add("manifest.peer_policy", "pass", r ? "Open to any peer the visitor approves." : `Allows ${e} named ${e === 1 ? "peer" : "peers"}.`);
	} else t.add("manifest.peer_policy", "warn", "States no peer policy, so callers cannot tell which origins the agents may contact.", {
		at: "peer_policy",
		fix: {
			file: "manifest",
			path: ["peer_policy"],
			op: "set",
			value: {
				mode: "closed",
				deny_origins: []
			},
			note: "Close peer calls unless you mean to allow them"
		}
	});
}, rl = (e) => {
	if (!URL.canParse(e)) return !1;
	let { protocol: t, hostname: n, username: r, password: i } = new URL(e);
	return /^https?:$/.test(t) && [
		"localhost",
		"127.0.0.1",
		"[::1]"
	].includes(n) && !r && !i;
}, il = (e, t, n, r, i, a = !1) => {
	let o = s(e);
	if (!o || /^(?:\.{1,2}\/|\/(?!\/))/.test(o) || (r.judged.add(e), n.path[0] === "llm_router" && /^(?!(?:https?|wss?|file|ftps?|gopher|dict|ldaps?|smb|ssh|telnet):)[a-z][a-z0-9+.-]*:\/\//i.test(o))) return;
	let l = o.startsWith("//") ? `https:${o}` : o, u = c(l, i);
	if (u.ok) return;
	let { reason: d } = u, f = /^(?:http: is not https|not a full URL)$/.test(d);
	if (d === "not a full URL") {
		let e = c(`https://${l}`, i);
		!e.ok && (/address$/.test(e.reason) || e.reason === "local network name" && l.split(/[/?#]/)[0].includes(".")) && ([d, f] = [e.reason, !1]);
	}
	(!f || n.path[0] !== "coded_tools" || /^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(l)) && (!a && rl(l) && (f = !0), r.add("endpoints.safe", f ? "warn" : "fail", `${t} is refused: ${d}.`, {
		at: _(n.path),
		evidence: e.slice(0, 200),
		fix: n
	}));
}, al = (e, t, n, r) => {
	let i = e.manifest.json;
	il(u(Z(i.coded_tools).bundle), "Code bundle", {
		file: "manifest",
		path: ["coded_tools", "bundle"],
		op: "remove",
		note: "Drop the unsafe code bundle"
	}, t, n, !0);
	let a = Z(i.llm_router);
	for (let e of ["base_url", "byok_router"]) il(u(a[e]), `Router ${e}`, {
		file: "manifest",
		path: ["llm_router", e],
		op: "remove",
		note: "Remove the unreachable router"
	}, t, n);
	d(i.allowed_peers).forEach((e, i) => {
		r(), il(u(e), "Allowed peer", {
			file: "manifest",
			path: ["allowed_peers", i],
			op: "remove",
			note: "Drop the unsafe peer"
		}, t, n);
	});
	let o = (e, i, a) => {
		r(), il(u(e), i, a, t, n);
	};
	for (let i of e.networks) {
		d(i.file.json?.tools).forEach((e, a) => d(Z(e).tools).forEach((e, o) => {
			r();
			let c = l(e) ? u(e.url) : /^(?:[a-z][a-z0-9+.-]*:)?\/\/|^(?:javascript|data|file|https?|wss?):/i.test(s(u(e))) ? u(e) : "", d = l(e) || ne(s(c));
			il(c, d ? "MCP server" : "Agent endpoint", {
				file: "network",
				network: i.name,
				path: [
					"tools",
					a,
					"tools",
					o
				],
				op: "remove",
				note: "Drop the unsafe endpoint"
			}, t, n, d);
		}));
		let a = O(e.links?.json, i.entry);
		for (let [e, t] of Object.entries(Z(i.file.json?.links))) Object.hasOwn(a, e) ? o(t, `Link "${e}" in links.json`, {
			file: "links",
			path: [
				"networks",
				D(i.entry),
				e
			],
			op: "remove",
			note: "Drop the unsafe link"
		}) : o(t, `Link "${e}"`, {
			file: "network",
			network: i.name,
			path: ["links", e],
			op: "remove",
			note: "Drop the unsafe link"
		});
	}
	let c = new Set(e.networks.map((e) => D(e.entry)));
	for (let [t, n] of Object.entries(Z(e.links?.json?.networks))) if (!c.has(t)) for (let [e, r] of Object.entries(Z(n))) o(r, `Link "${e}" in links.json`, {
		file: "links",
		path: [
			"networks",
			t,
			e
		],
		op: "remove",
		note: "Drop the unsafe link"
	});
}, ol = /\b(?:https?|wss?):[\\/]{2,}[^\s"'<>`\\]{1,2000}/gi, sl = (e, t) => {
	let n = e.replace(/^ws/i, "http").replace(/^\/\//, "https://");
	if (/^\w+:\d{1,5}$/.test(n) || !URL.canParse(n)) return null;
	let { protocol: r, host: i, hostname: a, port: o } = new URL(n);
	if (!/[.:]/.test(a) && a !== "localhost" && !o) return null;
	let s = c(`${r}//${i}/`, t);
	return !s.ok && / address$|^local network name$/.test(s.reason) ? s.reason : null;
}, cl = (e, t, n, r, i, a, o) => {
	let c = s(e);
	if (/^(?:(?:https?|wss?):|\/\/)/i.test(c) && (!/\s/.test(c) || /(?:ur[il]|base|endpoint|server|host|router)$/i.test(t))) {
		let t = sl(c, a);
		if (t) return i.add("endpoints.safe", rl(c.replace(/^\/\//, "https://")) ? "warn" : "fail", `The text names a ${t}.`, {
			at: n(),
			evidence: e.slice(0, 200),
			fix: r
		});
	}
	for (let [t] of e.matchAll(ol)) {
		o();
		let e = t.replace(/[.,;:!?)\]}]+$/, ""), r = sl(e, a);
		r && i.add("endpoints.safe", "warn", `The text names a ${r}.`, {
			at: n(),
			evidence: e.slice(0, 200)
		});
	}
}, ll = (e, t, n, r, i, a = []) => {
	let o = (e, a, o) => {
		i();
		let s = !o && a.at(-2) === "sample_queries" && typeof a.at(-1) == "number" && a.length === (a[0] === "metadata" ? 3 : a[0] === "networks" ? 4 : 0), c = nc(e, i), l = !c.length || n.full("instructions.clean") ? null : o ? {
			...t,
			path: a,
			op: "remove",
			note: "Remove the property"
		} : {
			...t,
			path: a,
			op: "set",
			value: dc(e, i),
			note: "Remove the sentence"
		};
		for (let e of c) {
			let t = s && el.has(e.id), r = e.severity === "high" && !t;
			n.add("instructions.clean", r ? "fail" : t ? "info" : "warn", `${e.label}.`, {
				at: _(a),
				evidence: e.excerpt,
				...r && l ? { fix: l } : {}
			});
		}
		!s && !n.judged.has(e) && cl(e, String(a.at(-1)), () => _(a), {
			...t,
			path: a,
			op: "remove",
			note: "Drop the private address"
		}, n, r, i);
		let u = ((e) => rc.find(([, t]) => t.test(e))?.[0] ?? null)(e);
		u && n.add("files.secrets", "fail", `${u} published in a public file. Revoke it, then remove it.`, {
			at: _(a),
			fix: {
				...t,
				path: a,
				op: "remove",
				note: "Remove the credential"
			}
		});
	};
	v(e, o);
	for (let [e, t] of a) o(e, t, !1);
}, ul = (e, t, n, r, i, a) => {
	let o = e.file.json, s = [...n.agents.values()], c = s.filter((e) => !e.isTool), f = /* @__PURE__ */ new Map();
	d(o.tools).forEach((e, t) => {
		let n = u(Z(e).name);
		f.has(n) || f.set(n, t);
	});
	let p = (e) => f.get(e), m = (t, n, r, i) => ({
		file: "network",
		network: e.name,
		path: t,
		op: n,
		note: r,
		...i === void 0 ? {} : { value: i }
	});
	n.duplicates.length && i.add("network.agents", "fail", `Two entries share the name "${n.duplicates[0]}".`, { at: "tools" }), c.some((e) => e.instructions) || i.add("network.agents", "fail", "No agent has instructions, so none can run on a model.", { at: "tools" });
	let h = s.filter((e) => !e.description && !e.spec.toolbox).map((e) => e.name);
	h.length && i.add("network.agents", "warn", `No function description for ${h.join(", ")}. Callers and models read it to decide when to call.`, { at: "tools" }), i.add("network.agents", "pass", `${c.length} ${c.length === 1 ? "agent" : "agents"}: ${c.map((e) => e.name).join(", ")}.`);
	let g = n.agents.get(e.frontMan);
	if (g && !g.isTool) i.add("network.front_agent", "pass", `"${e.frontMan}" answers for ${e.name}.`);
	else {
		let n = new Set(s.flatMap((e) => e.refs.filter((e) => e.kind === "agent").map((e) => e.name))), r = uc(e.frontMan, c.map((e) => e.name)) ?? c.find((e) => !n.has(e.name))?.name;
		i.add("network.front_agent", "fail", g ? `"${e.frontMan}" is a tool, not an agent.` : `The manifest names "${e.frontMan}", but the network has no such agent.`, {
			at: `networks[${t}].front_man`,
			...r ? { fix: {
				file: "manifest",
				path: [
					"networks",
					t,
					"front_man"
				],
				op: "set",
				value: r,
				note: `Point at "${r}"`
			} } : {}
		});
	}
	let y = 0, b = (e, t) => i.full("network.references") ? null : uc(e, t());
	for (let e of s) a(), e.refs.forEach((t, a) => {
		let o = [
			"tools",
			p(e.name),
			"tools",
			a
		];
		if (t.kind === "missing") {
			y++;
			let s = b(t.name, () => [...n.agents.keys()].filter((t) => t !== e.name).concat([...r.keys()].map((e) => `website_${e}`)));
			i.add("network.references", "fail", `${e.name} lists "${t.name}", but ${t.reason}.`, {
				at: `tools[${o[1]}].tools[${a}]`,
				fix: s ? m(o, "set", `Point at "${s}"`, s) : m(o, "remove", "Drop the dead reference")
			});
		} else if (t.kind === "action" && r.size && !r.has(t.name)) {
			y++;
			let n = b(t.name, () => [...r.keys()]);
			i.add("network.references", "warn", `${e.name} calls the site action "${t.name}", but the manifest offers no action by that name.`, {
				at: `tools[${o[1]}].tools[${a}]`,
				...n ? { fix: m(o, "set", `Point at "${n}"`, `website_${n}`) } : {}
			});
		}
	});
	y || i.add("network.references", "pass", `All ${s.reduce((e, t) => e + t.refs.length, 0)} tool references resolve.`);
	let x = s.flatMap((e) => e.refs).filter((e) => e.kind === "action" || e.kind === "mcp" || e.kind === "toolbox" || e.kind === "coded");
	x.length ? i.add("network.grounded", "pass", `Agents can use ${[...new Set(x.map((e) => e.name))].slice(0, 6).join(", ")}.`) : i.add("network.grounded", "warn", "The files show no MCP server, tool or site action an agent can use, so answers may rest on the model alone.");
	let S = 0;
	v(o, (e, t, n) => {
		a(), n || (/^\$\{\??[^}]{1,200}\}$/.test(e.trim()) ? (S++, i.add("network.data_only", "fail", "Holds an unresolved substitution. Publish the resolved value.", {
			at: _(t),
			evidence: e.slice(0, 120)
		})) : /^(?:file:\/\/|\/Users\/|\/home\/|[A-Za-z]:\\)/.test(e) && (S++, i.add("network.data_only", "warn", "Points at a path on the publisher's computer.", {
			at: _(t),
			evidence: e.slice(0, 120)
		})));
	}), S || i.add("network.data_only", "pass", "No unresolved value or local path.");
	let C = 0;
	for (let e of s) for (let { path: t, rule: n } of ce(e)) (n === !0 || n === "*" || Array.isArray(n) && n.includes("*") || l(n) && "*" in n) && (C++, i.add("private_context", "fail", `${e.name} opens ${t} to every field. Name each field that may cross.`, {
		at: `tools[${p(e.name)}].${t}`,
		fix: m([
			"tools",
			p(e.name),
			...t.split(".")
		], "set", "Pass nothing by default", [])
	}));
	C || i.add("private_context", "pass", "Every private-context rule names its fields.");
	let w = e.entry.parameters;
	if (l(w) && g?.parameters) {
		let n = ur(w, g.parameters);
		for (let e of n) i.add("capability.contract", "fail", `Schema drift: ${e}.`, {
			at: `networks[${t}].parameters`,
			fix: {
				file: "manifest",
				path: [
					"networks",
					t,
					"parameters"
				],
				op: "set",
				value: g.parameters,
				note: "Copy the schema the front agent publishes"
			}
		});
		n.length || i.add("capability.contract", "pass", `The manifest and ${e.frontMan} publish the same input schema.`);
	}
}, dl = (e, t, n) => {
	t.state === "settled" ? n.add("handshake.completes", "pass", `${e.name} answered after ${t.agentsRun.length} ${t.agentsRun.length === 1 ? "agent" : "agents"} and ${t.toolsCalled.length} ${t.toolsCalled.length === 1 ? "tool" : "tools"}.`) : n.add("handshake.completes", "fail", `${e.name}: ${t.reason}.`);
	let r = [...e.agents.values()].filter((e) => !e.isTool).map((e) => e.name), i = new Set(t.agentsRun), a = r.filter((e) => !i.has(e)), o = oe(e);
	t.agentsRun.length ? a.length ? n.add("handshake.reach", "warn", `${a.join(", ")} never ran${a.every((e) => !o.has(e)) ? ": no path leads there from the front agent" : ""}.`) : n.add("handshake.reach", "pass", `Reached all ${r.length} ${r.length === 1 ? "agent" : "agents"}.`) : n.add("handshake.reach", "fail", "No agent ran.");
	for (let e of t.contracts) e.acceptsValid === null ? n.add("capability.contract", "warn", `${e.tool} has an input schema too large to test.`) : e.acceptsValid ? e.rejectsInvalid === !1 && n.add("capability.contract", "warn", `${e.tool} accepts a call without its required field.`) : n.add("capability.contract", "fail", `${e.tool} rejects an input built from its own schema, so the schema contradicts itself.`);
	t.agentsRun.length && n.add("capability.contract", "pass", `Checked ${t.contracts.length} ${t.contracts.length === 1 ? "contract" : "contracts"} with a valid and an invalid call.`), t.leaked.length && n.add("private_context", "fail", `Private field "${t.leaked[0]}" reached another site during the run.`);
}, eu = (e) => {
	let t = (t) => e.filter((e) => e.group === t).reduce((e, t) => e + t.earned, 0), [n, r] = [t("conformance"), t("behavior")], i = Math.floor(n + r);
	return {
		checks: e,
		conformance: n,
		behavior: r,
		score: i,
		level: e.some((e) => e.critical && (e.status === "fail" || e.status === "skip")) || i < oc.provisional ? "refused" : i >= oc.sealed && !e.some((e) => e.status === "fail") ? "sealed" : "provisional"
	};
}, tu = async (e, t = {}) => {
	let n = performance.now(), r = () => {
		if (performance.now() - n > 4e3) throw new di(`These files need more than ${si / 1e3} seconds to check, so AgentSeal gives them no score.`);
	}, i = new tl(), a = /* @__PURE__ */ new Map(), o = {
		...e,
		networks: e.networks.map((t) => {
			if (r(), !t.file.json) return t;
			try {
				let n = ie(t.file.json, t.entry, e.links?.json), r = {
					...t,
					file: {
						...t.file,
						json: n.json
					}
				};
				return a.set(r, n.filled), r;
			} catch (e) {
				return {
					...t,
					file: {
						...t.file,
						json: null,
						error: e.message
					}
				};
			}
		})
	}, s = o.manifest.json, c = te(s);
	nl(o, i), al(o, i, t, r), ll(s, { file: "manifest" }, i, t, r), o.links?.json && ll(o.links.json, { file: "links" }, i, t, r);
	let l = [];
	for (let [n, u] of o.networks.entries()) {
		if (!u.file.json) {
			i.add("network.schema", "fail", `${u.name}: ${u.file.url.split("/").pop()} ${u.file.error}.`);
			continue;
		}
		let f = J(u.file.json, tr);
		for (let e of f) i.add("network.schema", "fail", `${u.name}: ${e.message}`, { at: e.at });
		f.length || i.add("network.schema", "pass", `${u.name} is a well-formed network definition.`);
		let p = O(o.links?.json, u.entry), m = ([, e]) => e[0] === "links" && Object.hasOwn(p, e[1]), h = a.get(u) ?? [];
		ll(e.networks[n].file.json, {
			file: "network",
			network: u.name
		}, i, t, r, h.filter((e) => !m(e))), ll({}, { file: "links" }, i, t, r, h.filter(m).map(([e, t]) => [e, [
			"networks",
			D(u.entry),
			...t.slice(1)
		]]));
		let g = ae(u.file.json, u, s);
		ul(u, d(s.networks).indexOf(u.entry), g, c, i, r), r(), l.push({
			net: u,
			network: g
		});
	}
	let u = performance.now() - n, f = [];
	for (let { network: e } of l) {
		let t = await li(e, c, n);
		r(), dl(e, t, i), f.push(t);
	}
	l.length && (i.add("endpoints.safe", "pass", "Every address in the files was checked."), i.add("instructions.clean", "pass", "Every published string was scanned."), i.add("files.secrets", "pass", "No known credential format found."));
	let p = performance.now() - n - u;
	return {
		engine: ic,
		site: o.base,
		...eu(i.results()),
		corsUnseen: [o.manifest, ...o.networks.map((e) => e.file)].some((e) => e.cors === "unseen"),
		networks: l.map(({ net: e, network: t }, n) => ({
			name: t.name,
			frontAgent: t.front,
			digest: e.file.digest,
			agents: [...t.agents.keys()],
			capabilities: f[n].toolsCalled
		})),
		manifestDigest: o.manifest.digest,
		linksDigest: o.links?.json ? o.links.digest : null,
		transcript: f.flatMap((e) => e.transcript),
		timings: {
			fetchMs: Math.max(0, o.manifest.ms) + Math.max(0, ...o.networks.map((e) => e.file.ms)),
			validateMs: u,
			handshakeMs: p
		}
	};
}, nu = async (e, t = {}) => {
	let n = await to(e, t);
	return {
		bundle: n,
		report: await tu(n, t)
	};
}, 
// packages/validator/src/passport.ts
ru = "https://www.w3.org/ns/credentials/v2", iu = ["VerifiableCredential", "AgentPassport"], au = {
	name: "ECDSA",
	namedCurve: "P-256"
}, ou = {
	name: "ECDSA",
	hash: "SHA-256"
}, su = {
	sign: 9e4,
	read: 1e5
}, cu = async (e) => {
	if (!e.startsWith("did:jwk:")) throw Error("issuer is not a did:jwk");
	let t = JSON.parse(new TextDecoder().decode(S.decode(e.slice(8))));
	if (!l(t) || t.kty !== "EC" || t.crv !== "P-256") throw Error("issuer key is not P-256");
	if ("d" in t) throw Error("issuer published a private key");
	return crypto.subtle.importKey("jwk", {
		kty: "EC",
		crv: "P-256",
		x: u(t.x),
		y: u(t.y)
	}, au, !1, ["verify"]);
}, lu = (e) => ({
	id: e.site,
	type: "AgenticWebsite",
	level: e.level,
	score: e.score,
	conformance: e.conformance,
	behavior: e.behavior,
	engine: e.engine,
	manifestDigest: e.manifestDigest,
	linksDigest: e.linksDigest,
	networks: e.networks.map((e) => ({
		name: e.name,
		frontAgent: e.frontAgent,
		digest: e.digest,
		capabilities: e.capabilities
	})),
	openFindings: e.checks.filter((e) => e.status !== "pass" && e.status !== "info").map((e) => `${e.id}:${e.status}`)
}), uu = (e) => {
	let t = e.trim().split(".");
	if (t.length !== 3 || e.length > su.read) throw Error("not a compact JWS");
	let [n, r] = t.slice(0, 2).map((e) => {
		let t = g(new TextDecoder("utf-8", { fatal: !0 }).decode(S.decode(e)));
		if (!t.ok) throw Error(`the header or claims are not usable: ${t.reason}`);
		return t.value;
	});
	return {
		header: n,
		claims: r
	};
}, du = async (e, t = /* @__PURE__ */ new Date()) => {
	let n = [], r = (e, t, r, i) => (n.push({
		id: e,
		label: t,
		ok: r,
		detail: i
	}), r), i;
	try {
		i = uu(e);
	} catch (e) {
		return r("format", "Format", !1, e.message), {
			verdict: "invalid",
			steps: n,
			claims: null,
			report: null
		};
	}
	let { header: a, claims: o } = i, s = u(o.issuer), c = a.alg === "ES256" && a.typ === "vc+jwt" && a.cty === "vc" && a.kid === `${s}#0` && d(o["@context"])[0] === ru && iu.every((e) => d(o.type).includes(e)) && l(o.credentialSubject), f = l(o.credentialSubject) ? o.credentialSubject.level : null, p = f === "sealed" || f === "provisional";
	if (!r("format", "Format", c && p, c ? p ? "vc+jwt, ES256, did:jwk issuer" : "It claims no passing level, and a refused site gets no passport." : "This is not a W3C credential of type AgentPassport, signed with ES256 under a did:jwk.")) return {
		verdict: "invalid",
		steps: n,
		claims: o,
		report: null
	};
	let m = !1;
	try {
		let t = e.trim().lastIndexOf(".");
		m = await crypto.subtle.verify(ou, await cu(s), S.decode(e.trim().slice(t + 1)), C(e.trim().slice(0, t)));
	} catch {
		m = !1;
	}
	if (!r("signature", "Signature", m, m ? `P-256 signature by ${s.slice(0, 22)}…` : "The signature does not match the contents. They were changed after signing.")) return {
		verdict: "invalid",
		steps: n,
		claims: o,
		report: null
	};
	let [h, g] = [Date.parse(u(o.validFrom)), Date.parse(u(o.validUntil))], _ = t.getTime() >= h - 6e4 && t.getTime() < g && h < g && g - h <= 7776e6;
	return r("validity", "Dates", _, Number.isNaN(h) || Number.isNaN(g) ? "no validity dates" : `${u(o.validFrom).slice(0, 10)} to ${u(o.validUntil).slice(0, 10)}`), {
		verdict: _ ? "valid" : "expired",
		steps: n,
		claims: o,
		report: null
	};
}, ed = async (e, t = {}) => {
	let n = await du(e, t.now);
	if (n.verdict !== "valid") return n;
	let r = n.claims.credentialSubject, i = (e, t, r, i, a = null) => ({
		...n,
		verdict: i,
		report: a,
		steps: [...n.steps, {
			id: e,
			label: t,
			ok: !1,
			detail: r
		}]
	}), a;
	if (t.site && u(r.id) !== t.site) return i("files", "Files", `This passport was issued to ${u(r.id)}, not ${t.site}.`, "invalid");
	if (r.engine !== "agentseal/1.1.0") return i("score", "Score", `Issued by ${u(r.engine)}. This verifier runs ${ic} and cannot recompute it.`, "stale");
	try {
		a = t.audit ? await t.audit(u(r.id)) : (await nu(u(r.id), t)).report;
	} catch (e) {
		return i("files", "Files", e.message, "stale");
	}
	let o = lu(a), s = (e) => y([
		e.manifestDigest ?? null,
		e.linksDigest ?? null,
		(Array.isArray(e.networks) ? e.networks : []).map((e) => l(e) ? [e.name ?? null, e.digest ?? null] : e)
	]);
	if (s(o) !== s(r)) return i("files", "Files", "The site's agent files changed after this passport was issued.", "stale", a);
	let c = {
		id: "files",
		label: "Files",
		ok: !0,
		detail: `${a.networks.length + 1 + +!!a.linksDigest} files match their SHA-256 digests`
	}, d = [o, ...a.corsUnseen ? [lu(((e) => ({
		...e,
		...eu(e.checks.map((e) => e.id === "manifest.cors" ? {
			...e,
			status: "fail",
			earned: 0
		} : e))
	}))(a))] : []].some((e) => y(e) === y(r));
	return {
		...n,
		report: a,
		verdict: d ? "valid" : "invalid",
		steps: [
			...n.steps,
			c,
			{
				id: "score",
				label: "Score",
				ok: d,
				detail: d ? `Recomputed ${String(r.score)}/100 from the live files${a.corsUnseen ? ", except the cross-origin header, which a browser hides on the site's own page" : ""}` : r.score === a.score ? "The passport lists results these files do not give." : `The passport claims ${String(r.score).slice(0, 12)}/100, but these files earn ${a.score}/100.`
			}
		]
	};
}, 
// src/ui/dom.ts
td = (e, t, n) => {
	for (let [n, r] of Object.entries(t)) r != null && r !== !1 && (typeof r == "function" ? e.addEventListener(n.slice(2), r) : n.startsWith("--") ? e.style.setProperty(n, String(r)) : e.setAttribute(n, r === !0 ? "" : String(r)));
	for (let t of n) t != null && t !== !1 && e.append(t instanceof Node ? t : String(t));
}, nd = (e, t = {}, ...n) => {
	let r = document.createElement(e);
	return td(r, t, n), r;
}, rd = (e, t = {}, ...n) => {
	let r = document.createElementNS("http://www.w3.org/2000/svg", e);
	return td(r, t, n), r;
}, id = (e, t = 12) => {
	let n = (t) => e[t % e.length] / 255;
	return [{
		middle: 61,
		lobes: 6 + Math.round(n(0) * 5),
		swing: 8 + n(1) * 3,
		turn: n(2)
	}, {
		middle: 82,
		lobes: 13 + Math.round(n(3) * 8),
		swing: 9 + n(4) * 3,
		turn: n(5)
	}].flatMap(({ middle: e, lobes: r, swing: i, turn: a }, o) => Array.from({ length: t }, (s, c) => {
		let l = c / t * Math.PI * 2 + a * Math.PI, u = .6 + n(6 + o * 9 + c) * 1.8;
		return `M${Array.from({ length: 360 }, (t, n) => {
			let a = n / 360 * Math.PI * 2;
			return ((e, t) => `${(100 + e * Math.cos(t)).toFixed(1)} ${(100 + e * Math.sin(t)).toFixed(1)}`)(e + i * Math.sin(r * a + l) + u * Math.sin((r * 2 + 1) * a - l), a);
		}).join("L")}Z`;
	}));
}, 
// src/badge/agentseal-badge.ts
ad = "https://apexweb-adam.github.io/agentseal-web/", od = "\n:host { display: inline-block; font: 500 13px/1.25 \"Instrument Sans Variable\", \"Instrument Sans\", ui-sans-serif, system-ui, sans-serif; vertical-align: middle; }\n:host([hidden]) { display: none; }\na { --tone: #0b6b57; display: inline-grid; grid-template-columns: 34px auto; align-items: center; gap: 9px; padding: 6px 14px 6px 7px; border: 1px solid #c9d2dc; border-radius: 6px; background: #fff; color: #101b2d; text-decoration: none; }\na:hover { border-color: var(--tone); }\na:focus-visible { outline: 2px solid var(--tone); outline-offset: 2px; }\na[data-state=stale], a[data-state=expired], a[data-state=none] { --tone: #8a5a00; }\na[data-state=invalid] { --tone: #b3261e; }\na[data-state=checking] { --tone: #5b6878; }\nsvg { width: 34px; height: 34px; fill: none; stroke: var(--tone); stroke-width: 2; }\nb, span { display: block; }\nb { font-weight: 600; }\nspan { color: var(--tone); font-size: 12px; font-variant-numeric: tabular-nums; }", sd = {
	sealed: "Sealed",
	provisional: "Provisional"
}, cd = (e) => {
	let t = [e];
	for (; t.at(-1).pathname !== "/";) t.push(new URL("..", t.at(-1)));
	return t;
}, ld = class extends HTMLElement {
	static observedAttributes = ["site", "passport"];
	root = this.attachShadow({ mode: "open" });
	turn = 0;
	connectedCallback() {
		let e = new CSSStyleSheet();
		e.replaceSync(od), this.root.adoptedStyleSheets = [e], this.check();
	}
	attributeChangedCallback() {
		this.isConnected && this.check();
	}
	show(e, t, n, r, i = "") {
		let a = r ? id(r, 2).map((e) => rd("path", { d: e })) : [rd("circle", {
			cx: 100,
			cy: 100,
			r: 80,
			"stroke-width": 6
		})], o = e === "valid" ? "M72 102l20 19 38-42" : e === "invalid" ? "M78 78l44 44M122 78l-44 44" : "M76 100h48";
		this.root.replaceChildren(nd("a", {
			href: `${ad}?site=${encodeURIComponent(n)}`,
			target: "_blank",
			rel: "noopener",
			title: i,
			"data-state": e
		}, rd("svg", {
			viewBox: "0 0 200 200",
			"aria-hidden": "true"
		}, ...a, rd("path", {
			d: o,
			"stroke-width": 13
		})), nd("div", {}, nd("b", {}, "AgentSeal"), nd("span", {}, t)))), this.dataset.state = e, this.dispatchEvent(new CustomEvent("agentseal", {
			bubbles: !0,
			detail: {
				state: e,
				site: n
			}
		}));
	}
	async check() {
		let e = ++this.turn, t = this.getAttribute("site"), n = this.getAttribute("passport"), r = t ? new URL(ua(t, document.baseURI)) : new URL("./", document.baseURI), i = r.href;
		this.show("checking", "Checking the passport", i);
		try {
			let a = n ?? "";
			if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(a)) {
				a = "";
				for (let e of t || n ? [r] : cd(r)) {
					let t = await fetch(new URL(n || ".well-known/agent-passport.jwt", e), { credentials: "omit" });
					if (t.ok) {
						[i, a] = [e.href, new TextDecoder().decode(await ra(t, 1e5)).trim()];
						break;
					}
				}
				if (!a) throw Error("No passport published");
			}
			let { verdict: o, claims: s, steps: c } = await ed(a, {
				site: i,
				trustedOrigins: [location.origin]
			}), l = s?.credentialSubject ?? {}, d = S.decode((await w(new TextEncoder().encode(a))).slice(7)), f = {
				valid: `${sd[u(l.level)]}, ${String(l.score)}/100`,
				stale: "Site changed since the audit",
				expired: "Passport expired",
				invalid: "Passport not valid"
			}[o];
			e === this.turn && this.show(o, f, i, d, c.at(-1).detail);
		} catch {
			e === this.turn && this.show("none", "No passport published", i);
		}
	}
};
customElements.get("agentseal-badge") || customElements.define("agentseal-badge", ld);
export { ld as AgentSealBadge };
