import { readBinary } from "../sim/binary.js";
const part = new Set(["Part", "MeshPart", "SpawnLocation", "UnionOperation", "WedgePart", "TrussPart", "Seat", "VehicleSeat", "CornerWedgePart"]);
const lights = new Set(["PointLight", "SpotLight", "SurfaceLight"]);
const scriptType = /^(LocalScript|ModuleScript|Script)$/;
function sourceText(raw) {
    const builtins = new Map(Object.entries({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }));
    const parts = [];
    if (raw.length > 2000000)
        throw new Error("Source too long");
    for (let i = 0; i < raw.length;) {
        if (raw.startsWith("<![CDATA[", i)) {
            const end = raw.indexOf("]]>", i + 9);
            if (end < 0)
                throw new Error("Incomplete source");
            parts.push(raw.slice(i + 9, end));
            i = end + 3;
        }
        else {
            const next = raw.indexOf("<", i);
            if (next === i)
                throw new Error("Unexpected markup in source");
            const end = next < 0 ? raw.length : next;
            parts.push(raw.slice(i, end).replace(/&(?:([a-z]+|#\d{1,7}|#x[\da-fA-F]{1,6});)?/g, (_, key) => {
                if (builtins.has(key))
                    return builtins.get(key);
                if (!key?.startsWith("#"))
                    throw new Error("Unsupported entity");
                const n = Number(key.slice(1).replace(/^x/, "0x"));
                if (!n || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff))
                    throw new Error("Invalid character");
                return String.fromCodePoint(n);
            }));
            i = end;
        }
    }
    const value = parts.join("").replace(/\r\n?/g, "\n");
    if (Buffer.byteLength(value) > 1000000)
        throw new Error("Oversized embedded script");
    return value;
}
const kept = ["Rate", "Enabled", "Shadows", "Anchored", "CastShadow", "Transparency", "CanCollide"];
const fail = () => { throw new Error("Unsupported, incomplete or oversized Roblox file."); };
function tally(file, embedded, most) {
    const sources = [];
    const scene = { file, instances: 0, parts: 0, unanchored: 0, shadows: 0, emitters: 0, particlesPerSecond: 0, lights: 0, scripts: 0, translucent: 0, invisibleColliders: 0 };
    const findings = [];
    let shadowLights = 0, dynamicAt = 0, shadowsAt = 0, lightsAt = 0, particlesAt = 0, translucentAt = 0, invisibleAt = 0;
    function count({ type, props, line }) {
        scene.instances++;
        if (scene.instances > most)
            fail();
        if (part.has(type)) {
            scene.parts++;
            if (props.get("Anchored") === "false") {
                scene.unanchored++;
                dynamicAt ||= line;
            }
            const transparency = Number(props.get("Transparency") ?? 0);
            if (transparency > 0 && transparency < 1) {
                scene.translucent++;
                translucentAt ||= line;
            }
            if (transparency === 1 && props.get("CanCollide") === "true") {
                scene.invisibleColliders++;
                invisibleAt ||= line;
            }
            if (props.get("CastShadow") === "true") {
                scene.shadows++;
                shadowsAt ||= line;
            }
        }
        if (scriptType.test(type)) {
            scene.scripts++;
            if (embedded && props.has("Source")) {
                if (sources.length >= 2000)
                    fail();
                sources.push({ kind: type, source: props.get("Source"), line });
            }
        }
        if (type === "ParticleEmitter" && props.get("Enabled") !== "false") {
            scene.emitters++;
            const n = Number(props.get("Rate") ?? 0);
            if (!Number.isFinite(n) || n < 0 || n > 1e7)
                fail();
            if (n > 0)
                particlesAt ||= line;
            scene.particlesPerSecond += n;
        }
        if (lights.has(type) && props.get("Enabled") !== "false") {
            scene.lights++;
            if (props.get("Shadows") === "true") {
                shadowLights++;
                lightsAt ||= line;
            }
        }
    }
    function done() {
        const flag = (rule, at, context) => findings.push({ rule, file, line: at, side: "scene", context });
        if (scene.unanchored >= 100)
            flag("dynamic-parts", dynamicAt, scene.unanchored + " marked unanchored");
        if (scene.shadows >= 500)
            flag("shadow-parts", shadowsAt, scene.shadows + " explicit shadow casters");
        if (shadowLights >= 8)
            flag("shadow-lights", lightsAt, shadowLights + " shadow lights");
        if (scene.particlesPerSecond >= 500)
            flag("particles", particlesAt, Math.round(scene.particlesPerSecond) + " configured particles/s");
        if (scene.translucent >= 100)
            flag("transparent-parts", translucentAt, scene.translucent + " partially transparent parts");
        if (scene.invisibleColliders >= 100)
            flag("unseen-colliders", invisibleAt, scene.invisibleColliders + " invisible colliders");
        return { scene, findings, sources };
    }
    return { count, done };
}
const binaryProps = new Set([...kept, "Source"]);
/** A .rbxl or .rbxm file. It has no lines, so what is found points at line 1. */
export function inspectBinary(file, bytes, embedded = false) {
    const { count, done } = tally(file, embedded, 400_000);
    const open = [...readBinary(bytes, binaryProps).roots];
    for (let node; (node = open.pop());) {
        const props = new Map();
        for (const name of kept)
            if (node.p?.[name] !== undefined)
                props.set(name, String(node.p[name]));
        if (embedded && node.source !== undefined) {
            if (Buffer.byteLength(node.source) > 1_000_000)
                fail();
            props.set("Source", node.source.replace(/\r\n?/g, "\n"));
        }
        count({ type: node.c, line: 1, props });
        for (let i = (node.k?.length ?? 0) - 1; i >= 0; i--)
            open.push(node.k[i]);
    }
    return done();
}
export function inspectScene(file, text, embedded = false) {
    const { count, done } = tally(file, embedded, 400_000);
    const tags = [], items = [];
    let pos = 0, line = 1, nodes = 0, root = false, prop = "", sourceAt = 0;
    function advance(end) {
        while (pos < end)
            if (text.charCodeAt(pos++) === 10)
                line++;
    }
    while (pos < text.length) {
        const start = text.indexOf("<", pos);
        const raw = text.slice(pos, start === -1 ? text.length : start);
        if (!tags.length && raw.trim())
            fail();
        if (start < 0)
            break;
        advance(start);
        if (++nodes > 8_000_000)
            fail();
        const skip = text.startsWith("<!--", pos) ? "-->" : text.startsWith("<![CDATA[", pos) ? "]]>" : text.startsWith("<?xml ", pos) ? "?>" : "";
        if (skip) {
            const end = text.indexOf(skip, pos + 2);
            if (end < 0)
                fail();
            advance(end + skip.length);
            continue;
        }
        const end = text.indexOf(">", pos);
        if (end < 0 || end - pos > 4096)
            fail();
        const tag = text.slice(pos + 1, end).trim();
        const name = /^\/?([\w:.-]+)(?:\s|\/?$)/.exec(tag)?.[1];
        if (!name || tag.includes("<"))
            return fail();
        if (tag.startsWith("/")) {
            if (tags.pop() !== name || tag !== "/" + name)
                fail();
            if (tags.at(-1) === "Properties" && prop) {
                const current = items.at(-1);
                if (embedded && prop === "Source" && current && scriptType.test(current.type)) {
                    if (current.props.has(prop))
                        fail();
                    current.props.set(prop, sourceText(text.slice(sourceAt, pos)));
                }
                if (kept.includes(prop) && raw.length < 50)
                    items.at(-1)?.props.set(prop, raw.trim());
                prop = "";
            }
            if (name === "Item")
                count(items.pop());
        }
        else {
            const empty = tag.endsWith("/");
            if (!tags.length) {
                if (root || name !== "roblox")
                    fail();
                root = true;
            }
            if (tags.length > 128)
                fail();
            if (name === "Item") {
                if (!["roblox", "Item"].includes(tags.at(-1) ?? ""))
                    fail();
                const type = /\sclass\s*=\s*["'](\w{1,64})["']/.exec(tag)?.[1];
                if (!type)
                    return fail();
                const item = { type, line, props: new Map() };
                if (empty)
                    count(item);
                else
                    items.push(item);
            }
            else if (tags.at(-1) === "Properties") {
                sourceAt = end + 1;
                prop = empty ? "" : /\sname\s*=\s*["'](\w+)["']/.exec(tag)?.[1] ?? "";
            }
            if (!empty)
                tags.push(name);
        }
        advance(end + 1);
    }
    if (!root || tags.length || items.length)
        fail();
    return done();
}
