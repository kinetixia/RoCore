const part = new Set(["Part", "MeshPart", "SpawnLocation", "UnionOperation", "WedgePart", "TrussPart", "Seat", "VehicleSeat", "CornerWedgePart"]);
const lights = new Set(["PointLight", "SpotLight", "SurfaceLight"]);
export function inspectScene(file, text) {
    const scene = { file, instances: 0, parts: 0, unanchored: 0, shadows: 0, emitters: 0, particlesPerSecond: 0, lights: 0, scripts: 0 };
    const findings = [];
    const fail = () => { throw new Error("Unsupported, incomplete or oversized Roblox XML."); };
    const tags = [], items = [];
    let pos = 0, line = 1, nodes = 0, root = false, prop = "", shadowLights = 0;
    let dynamicAt = 0, shadowsAt = 0, lightsAt = 0, particlesAt = 0;
    function advance(end) {
        while (pos < end)
            if (text.charCodeAt(pos++) === 10)
                line++;
    }
    function count({ type, props, line }) {
        scene.instances++;
        if (scene.instances > 100000)
            fail();
        if (part.has(type)) {
            scene.parts++;
            if (props.get("Anchored") === "false") {
                scene.unanchored++;
                dynamicAt ||= line;
            }
            if (props.get("CastShadow") === "true") {
                scene.shadows++;
                shadowsAt ||= line;
            }
        }
        if (/^(LocalScript|ModuleScript|Script)$/.test(type))
            scene.scripts++;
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
    while (pos < text.length) {
        const start = text.indexOf("<", pos);
        const raw = text.slice(pos, start === -1 ? text.length : start);
        if (!tags.length && raw.trim())
            fail();
        if (start < 0)
            break;
        advance(start);
        if (++nodes > 600000)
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
                if (["Rate", "Enabled", "Shadows", "Anchored", "CastShadow"].includes(prop) && raw.length < 50)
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
                prop = empty ? "" : /\sname\s*=\s*["'](\w+)["']/.exec(tag)?.[1] ?? "";
            }
            if (!empty)
                tags.push(name);
        }
        advance(end + 1);
    }
    if (!root || tags.length || items.length)
        fail();
    const flag = (rule, at, context) => findings.push({ rule, file, line: at, side: "scene", context });
    if (scene.unanchored >= 100)
        flag("dynamic-parts", dynamicAt, scene.unanchored + " marked unanchored");
    if (scene.shadows >= 500)
        flag("shadow-parts", shadowsAt, scene.shadows + " explicit shadow casters");
    if (shadowLights >= 8)
        flag("shadow-lights", lightsAt, shadowLights + " shadow lights");
    if (scene.particlesPerSecond >= 500)
        flag("particles", particlesAt, Math.round(scene.particlesPerSecond) + " configured particles/s");
    return { scene, findings };
}
