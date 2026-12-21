import { parseLuauNumber } from "./lexer.js";
export const signal = /^(Heartbeat|RenderStepped|PreRender|PreSimulation|PostSimulation|Stepped|PreAnimation|FixedHeartbeat)$/;
/** Only fold literal property reads. Do not tokenize arbitrary string data as code. */
export function properties(input) {
    const tokens = [];
    for (let i = 0; i < input.length; i++) {
        const t = input[i], key = input[i + 1], prev = input[i - 1];
        if (t.type === "op" && t.value === "[" && (prev?.type === "name" || prev?.value === ")") &&
            key?.type === "string" && (signal.test(key.value) || key.value === "GetDescendants") &&
            input[i + 2]?.type === "op" && input[i + 2].value === "]") {
            tokens.push({ ...t, value: "." }, { ...key, type: "name" });
            i += 2;
        }
        else
            tokens.push(t);
    }
    return tokens;
}
const assign = new Set(["=", "+=", "-=", "*=", "/=", "^=", "//=", "..=", "%="]);
/** Conservatively discard a name with multiple writes or a shadow anywhere
 * in this script. Only retain a declaration while its block is in scope. */
export function localFacts(tokens, v) {
    const writes = new Map();
    const uses = new Map();
    const invalid = new Set();
    const facts = new Map();
    const names = [];
    const id = (i) => tokens[i]?.type === "name";
    const member = (i) => [".", ":"].includes(v(i - 1));
    const numeric = (i) => tokens[i]?.type === "number" ? parseLuauNumber(v(i)) ?? undefined : undefined;
    const boundary = (i) => !v(i) || v(i) === ";" || id(i) ||
        (tokens[i]?.type === "keyword" && !["and", "or"].includes(v(i)));
    for (let i = 0; i < tokens.length; i++) {
        if (v(i) === "function") {
            let j = i + 1;
            while (j < i + 18 && (id(j) || v(j) === "." || v(j) === ":")) {
                invalid.add(v(j));
                j++;
            }
            if (v(j) === "(") {
                for (let k = j + 1; k < tokens.length && v(k) !== ")" && v(k) !== "function"; k++) {
                    if (id(k))
                        invalid.add(v(k));
                }
            }
        }
        if (!id(i) || member(i))
            continue;
        const key = v(i);
        uses.set(key, (uses.get(key) ?? 0) + 1);
        if (assign.has(v(i + 1)))
            writes.set(key, (writes.get(key) ?? 0) + 1);
        if (v(i - 1) === "for" || (v(i - 1) === "local" && v(i + 1) !== "="))
            invalid.add(key);
        // Multiple assignment and generic loop bindings.
        if (v(i + 1) === "=" || v(i + 1) === "in") {
            for (let j = i; id(j) && v(j - 1) === "," && id(j - 2); j -= 2) {
                invalid.add(v(j));
                invalid.add(v(j - 2));
            }
        }
    }
    const lookup = (key) => writes.get(key) === 1 && !invalid.has(key) ? facts.get(key) : undefined;
    function declare(i, depth) {
        const key = v(i + 1);
        if (invalid.has(key))
            return;
        const value = numeric(i + 3);
        const fact = { depth };
        if (value !== undefined && boundary(i + 4))
            fact.numeric = value;
        else if (id(i + 3) && v(i + 4) === "." && boundary(i + 6)) {
            const field = v(i + 5);
            if (signal.test(field))
                fact.event = field;
            else if (field === "GetDescendants" && v(i + 3) === "workspace") {
                fact.method = field;
                fact.receiver = v(i + 3);
            }
            else
                return;
        }
        else
            return;
        (names[depth] ??= []).push(key);
        facts.set(key, fact);
    }
    function exit(depth) {
        for (const key of names[depth] ?? [])
            facts.delete(key);
        names[depth] = [];
    }
    const period = (i) => numeric(i) ?? lookup(v(i))?.numeric;
    // Match only a persistent local zero clock, one addition of the callback
    // delta, one threshold test and one unconditional reset. Leave all work
    // before the test hot. An extra use/write invalidates this narrow proof.
    function gate(i, dt, depth) {
        const clock = v(i + 1), decl = facts.get(clock);
        if (!dt || dt === clock || writes.has(dt) || !decl || decl.depth >= depth || decl.numeric !== 0 ||
            writes.get(clock) !== 3 || v(i + 4) !== "then" || (period(i + 3) ?? 0) < .1)
            return;
        const end = v(i - 1) === ";" ? i - 2 : i - 1;
        if (v(end) !== dt)
            return;
        const short = v(end - 1) === "+=" && v(end - 2) === clock && !member(end - 2);
        const full = v(end - 1) === "+" && v(end - 2) === clock && v(end - 3) === "=" && v(end - 4) === clock && !member(end - 4);
        if ((!short && !full) || uses.get(clock) !== (short ? 4 : 5))
            return;
        let j = i + 5;
        const tail = ["<", "<="].includes(v(i + 2));
        if (tail) {
            if (v(j++) !== "return")
                return;
            if (v(j) === ";")
                j++;
            if (v(j++) !== "end")
                return;
        }
        else if (![">", ">="].includes(v(i + 2)))
            return;
        // Allow straight-line work before the reset. Any path past a branch,
        // a return or a nested callback needs control-flow analysis.
        for (; j < i + 80 && j < tokens.length; j++) {
            if (v(j) === clock) {
                if (member(j) || v(j + 1) !== "=" || numeric(j + 2) !== 0 || !boundary(j + 3))
                    return;
                return tail ? "tail" : "branch";
            }
            if (tokens[j]?.type === "keyword" && !["local", "true", "false", "nil"].includes(v(j)))
                return;
        }
    }
    return { lookup, declare, exit, period, gate };
}
