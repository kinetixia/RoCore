-- Optional LocalScript for an empty Studio test place. Pair with studio.server.
local Run = game:GetService("RunService")
if not Run:IsStudio() or not Run:IsClient() then return end
local service = game:GetService("CollectionService")
local folder = assert(game:GetService("ReplicatedStorage"):WaitForChild("RoCoreKit", 15))
local function kit(name)
    return require(assert(folder:WaitForChild(name, 10)))
end
local index = kit("TagIndex").new(service, "RoCoreStudioFixture")
local scope = kit("Scope").new()
scope:add(function() index:destroy() end)
local function exercise()
    local Pool, Scope = kit("Pool"), kit("Scope")
    local queue = kit("FrameQueue").new(32)
    local budget = kit("FrameBudget").new(60, 2, 4)
    local latest = kit("LatestQueue").new(1)
    local bands = kit("DistanceBands").new(20, 100, 4, 10, 1)
    local ticks, newest, longest, slowest = 0, 0, 0, 0
    local timer = kit("Cadence").new(10, function() ticks += 1 end)
    local fail = false
    local pool = Pool.new(1, function()
        local p = Instance.new("Part")
        p.Anchored, p.CanCollide = true, false
        return p
    end, function(p)
        if fail then error("intentional reset failure") end
        p.Transparency, p.Parent, p.CFrame = 0, nil, CFrame.identity
        p:SetAttribute("Used", nil)
    end, function(p) p:Destroy() end)
    scope:add(function() pool:destroy() end)
    for i = 1, 200 do
        local p = assert(pool:acquire())
        assert(not pool:acquire() and not p.Parent and not p:GetAttribute("Used"))
        assert(p.Transparency == 0 and p.CFrame == CFrame.identity)
        p.Transparency, p.Parent, p.CFrame = 1, workspace, CFrame.new(12, 4, 0)
        p:SetAttribute("Used", true)
        assert(pool:release(p))
        local temporary = Scope.new()
        local conn = temporary:connect(Run.Heartbeat, function() end)
        temporary:destroy()
        temporary:destroy()
        assert(not conn.Connected)
        latest:put("marker", i)
    end
    fail = true
    local p = pool:acquire()
    assert(not pool:release(p) and pool.count == 0)
    latest:flush(1, function(_, value) newest = value end)
    assert(newest == 200 and latest.replaced == 199)
    for i = 1, 32 do
        local start = os.clock()
        assert(queue:push(function()
            local at = os.clock()
            longest = math.max(longest, at - start)
            timer:step(if i % 2 == 0 then 1 / 15 else 1 / 60)
            local _, band = bands:step("marker", if i % 2 == 0 then 3000 else 0, 0.2)
            assert(band == (if i % 2 == 0 then "far" else "near"))
            slowest = math.max(slowest, os.clock() - at)
        end))
    end
    assert(not queue:push(function() end))
    for _ = 1, 200 do
        local _, failures = budget:step(queue, Run.Heartbeat:Wait())
        assert(failures == 0)
        if queue.size == 0 then break end
    end
    assert(queue.size == 0 and ticks > 0)
    print("Queue max latency ms", longest * 1000, "max job ms", slowest * 1000)
    queue:destroy()
    latest:destroy()
    timer:destroy()
    bands:destroy()
    local phase = 1
    local expected = {1, 0, 1, 0}
    for _ = 1, 300 do
        task.wait(0.1)
        if index.size == expected[phase] then phase += 1 end
        if phase > #expected then break end
    end
    assert(phase > #expected, "Replication inconclusive. Run one client near spawn and repeat.")
end
local ok, failure = pcall(exercise)
scope:destroy()
assert(index.size == 0 and not index.added.Connected and not index.removed.Connected)
assert(ok, tostring(failure))
print("RoCore Studio smoke checks passed. StreamingEnabled", workspace.StreamingEnabled)
