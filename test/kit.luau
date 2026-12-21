local function fails(fn) assert(not pcall(fn), "Expected failure") end
do
    local ticks, elapsed = 0, 0
    local c = Cadence.new(10, function(dt) ticks += 1 elapsed += dt end)
    for i = 1, 600 do c:step(1/60) end
    assert(ticks == 100 and math.abs(elapsed - 10) < 1e-6)
    c:step(2.01)
    assert(ticks == 101)
    c:destroy()
    assert(not c:step(1))
    fails(function() c:step(-0.2) end)
    fails(function() Cadence.new(0, print) end)
end
do
    local q = FrameQueue.new(2)
    local seen = ""
    assert(q:push(function()
        seen ..= "A"
        assert(q:push(function() seen ..= "C" end))
    end))
    assert(q:push(function() seen ..= "B" error("job") end))
    assert(not q:push(print))
    local count, errors, left = q:step(1000, 2)
    assert(count == 2 and errors == 1 and left == 1 and seen == "AB")
    assert(q:step(100, 1) == 1 and seen == "ABC")
    q:push(function() q:step(100, 1) end)
    local _, reentrant = q:step(100, 2)
    assert(reentrant == 1)
    q:destroy()
    assert(not q:push(print) and q:step(1,1) == 0)
end
do
    local created, disposed = 0, 0
    local pool = Pool.new(2, function() created += 1 return {} end,
        function(item) assert(not item.broken) item.owner = nil end,
        function(item) assert(not item.disposed) item.disposed = true disposed += 1 end)
    local a, b = pool:acquire(), pool:acquire()
    assert(pool:acquire() == nil)
    a.owner = 5
    assert(pool:release(a) and not pool:release(a))
    assert(pool:acquire() == a and not a.owner)
    b.broken = true
    assert(not pool:release(b) and pool.count == 1 and disposed == 1)
    assert(pool:release(pool:acquire()) and created == 3)
    pool:destroy()
    pool:destroy()
    assert(disposed == 3 and pool.count == 0 and not pool:acquire() and not pool:release(a))
end
do
    local s, ev = Scope.new(), newSignal()
    local order = ""
    s:add(function() order ..= "A" end)
    s:add(function() error("cleanup") end)
    s:add(function() order ..= "B" end)
    local c = s:connect(ev, function() order ..= "C" end)
    ev:fire()
    s:destroy()
    s:destroy()
    ev:fire()
    s:add(function() order ..= "D" end)
    assert(order == "CBAD" and not c.Connected)
    fails(function() s:connect(ev, print) end)
end
assert(warnings == 4)
do
    local service = tags({1,2,3,3})
    local set = TagIndex.new(service, "Beacon")
    assert(set.size == 3)
    local seen = {}
    set:each(function(id)
        seen[id] = true
        if id == 1 then
            service.removed:fire(1)
            service.removed:fire(2)
            service.added:fire(4)
        end
    end)
    assert(seen[1] and seen[3] and not seen[2] and not seen[4] and set.size == 2)
    fails(function() set:each(function(id) service.removed:fire(id) error("visitor") end) end)
    assert(set.size == 1 and set.items[1] == 4 and set.positions[4] == 1)
    set:each(function() set:destroy() end)
    service.added:fire(9)
    assert(set.size == 0 and not set.added.Connected and not set.removed.Connected)
end
print("PASS · Cadence, FrameQueue, Pool, Scope and TagIndex")

local side, studio, running, delta = "client", true, true, 1/60
local camera = {ViewportSize = {X = 1600, Y = 900}, CFrame = {Position = 0, LookVector = 1}}
workspace.CurrentCamera = camera
local run = {PreRender = newSignal(), Heartbeat = newSignal()}
function run:IsStudio() return studio end
function run:IsRunning() return running end
function run:IsClient() return side == "client" end
function run:IsServer() return side == "server" end
function run.PreRender:Wait() return delta end
function run.Heartbeat:Wait() return delta end
local services = {
    RunService = run, Stats = {GetTotalMemoryUsageMb = function() return 205.72 end, RenderGPUFrameTime = 0.012},
    HttpService = {JSONEncode = function(_, data) return data end},
}
function game:GetService(key) return assert(services[key]) end
local a = clientProbe()
assert(a.v == 1 and a.side == "client" and a.width == 1600 and a.beforeMb == 205.7)
assert(#a.ms >= 300 and #a.ms <= 301 and a.ms[1] == 16.7 and a.gpuMs == 12 and a.cpuMs == nil)
fails(serverProbe)
side = "server"
delta = 1/120
services.Stats = {HeartbeatTime = 7.5}
local b = serverProbe()
assert(b.side == "server" and not b.width and not b.afterMb and #b.ms >= 600 and #b.ms <= 601 and b.cpuMs == 7.5)
fails(clientProbe)
delta = 0.25
assert(#serverProbe().ms == 30)
delta = 11
fails(serverProbe)
delta, studio = 0.02, false
fails(serverProbe)
studio, running = true, false
fails(serverProbe)
side, running = "client", true
function run.PreRender:Wait() camera.ViewportSize.X += 1 return delta end
fails(clientProbe)
print("PASS · Studio probe contracts with mock services")

-- Replay both HUDs with the same tag changes. Timing and engine services are simulated.
local function beacon(name, x)
    return {
        Name = name, Position = setmetatable({}, {__sub = function() return {Magnitude = x} end}),
        HasTag = function() return true end, IsA = function() return true end,
        IsDescendantOf = function() return true end,
    }
end
local far, near = beacon("Harbor", 50), beacon("Pier", 4)
local scene = {far}
function workspace:GetDescendants() return scene end
local function play(start, radar)
    local sent = 0
    run.PreRender, run.Heartbeat = newSignal(), newSignal()
    local hud = {Destroying = newSignal(), Target = {}}
    script.Destroying = newSignal()
    local storage = {Shared = {Radar = radar, Scope = Scope, Cadence = Cadence, TagIndex = TagIndex},
        Aim = {FireServer = function() sent += 1 end}}
    local function waitForChild(self, id) return assert(self[id]) end
    storage.WaitForChild, hud.WaitForChild = waitForChild, waitForChild
    services.Players = {LocalPlayer = {PlayerGui = {HUD = hud, WaitForChild = waitForChild}}}
    services.ReplicatedStorage = storage
    scene = {far}
    local service = tags(scene)
    services.CollectionService = service
    start(function(m) return m end)
    local evaluated = {}
    for i = 1, 600 do
        if i == 121 then table.insert(scene, near) service.added:fire(near) end
        if i == 301 then table.remove(scene, 2) service.removed:fire(near) end
        run.PreRender:fire(1/60)
        run.Heartbeat:fire(1/60)
        if i % 6 == 0 then table.insert(evaluated, hud.Target.Text) end
    end
    hud.Destroying:fire()
    run.Heartbeat:fire(1)
    return sent, table.concat(evaluated,",")
end
local before, textA = play(initialClient, initialRadar)
local after, textB = play(revisedClient, revisedRadar)
assert(before == 600 and after == 100 and textA == textB and string.find(textB, "Pier"))
print("PASS · radar replay, 100 matched HUD samples, 600 vs 100 cosmetic sends")
do
    local q = LatestQueue.new(2)
    assert(q:put("A", 1) and q:put("B", false))
    assert(q:put("A", 3) and not q:put("C", 4))
    assert(q.size == 2 and q.replaced == 1 and q.rejected == 1)
    local seen = {}
    local sent, errors, left = q:flush(4, function(key, value)
        table.insert(seen, key)
        if key == "A" then assert(value == 3 and q:put(key, 9)) else assert(value == false) end
    end)
    assert(table.concat(seen) == "AB" and sent == 2 and errors == 0 and left == 1)
    q:flush(1, function(key,value) assert(key == "A" and value == 9) end)
    assert(q:put(1,1))
    local _, failed = q:flush(1,function() error("dropped") end)
    assert(failed == 1)
    q:destroy()
    assert(not q:put(1,2))
end
do
    local bands = DistanceBands.new(20,100,3,10,0)
    local function step(d,dt) return bands:step("object",d,dt or 0) end
    local function check(d,expected,band,dt)
        local ok,actual = step(d,dt)
        assert(ok == expected and band == actual)
    end
    check(19,true,"near")
    check(22,true,"near")
    check(24,true,"mid")
    check(19,false,"mid",0.05)
    check(18,true,"mid",0.05)
    check(104,true,"far")
    check(98,false,"far",3)
    check(90,true,"mid")
    check(16,true,"near")
    bands:forget("object")
    check(22,true,"mid")
    bands:destroy()
    check(10,false,"closed")
    fails(function() DistanceBands.new(5,6,2,10,0) end)
end
print("PASS · LatestQueue and DistanceBands")
do
    local budget = FrameBudget.new(60, 2, 6)
    fails(function() FrameBudget.new(0, 1, 1) end)
    fails(function() FrameBudget.new(60, 10, 1) end)
    fails(function() budget:limits(0/0) end)
    fails(function() budget:limits(0.01, -1, 1) end)
    local ms, jobs = budget:limits(1/60, 0.5, 2)
    assert(ms == 1 and jobs == 4)
    for i=1,7 do ms, jobs = budget:limits(1/60, 0.5, 2) end
    assert(ms > 1 and jobs <= 6)
    local reduced = budget:limits(1/45, 0.5, 2)
    assert(reduced == ms / 2)
    for i=1,200 do ms, jobs = budget:limits(1/60, 0.01, 1) end
    assert(ms == 2 and jobs == 6)
    assert(budget:limits(1/60, 8, 1) == 0)
    local q = FrameQueue.new(4)
    local order = ""
    for i=1,4 do assert(q:push(function() order ..= tostring(i) end)) end
    local bounded = FrameBudget.new(60, 2, 6, 12)
    local limit, cap = bounded:limits(1/30, 0.6, 2, 15)
    assert(limit == 2 and cap == 3)
    limit, cap = bounded:limits(1/30, 0.6, 2, 100)
    assert(limit == 2 and cap == 6)
    for i=1,128 do bounded:limits(1/60,0.9,3,15) end
    assert(bounded.budget == 2, "backlog drain must not prevent recovery")
    fails(function() bounded:limits(1/60, 1, 1, -1) end)
    fails(function() FrameBudget.new(60, 2, 6, -1) end)
    local slow = FrameBudget.new(60, 1, 4)
    for i=1,16 do
        local count, errors, left = slow:step(q, 1/24)
        assert(count == (if i%4 == 0 then 1 else 0))
        assert(errors == 0 and left == 4 - math.floor(i/4))
    end
    assert(order == "1234")
    q:destroy()
    assert(slow:step(q, 1/60) == 0)
    print("PASS · FrameBudget recovery, bounds, overload progress and FIFO order")
end
