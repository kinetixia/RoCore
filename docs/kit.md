# Integrating the Luau kit

Run `kit --export` through the [CLI](guide.md#edits-and-reusable-modules) to stage all eight modules in `.rocore/kit/`. Existing copies are skipped. Review and copy the ones you need into a mapped directory, for example `src/shared`. The following snippets assume that directory becomes `ReplicatedStorage.Shared`. Give each resource an owner and test shutdown and repeated creation.

## FrameBudget and FrameQueue

Connect a single owner to Heartbeat. The following example permits at most 2 ms and 6 jobs per step at a target of 60 Hz. A soft backlog threshold of 36 jobs lets the queue reclaim its original time allowance when work accumulates. Choose the threshold from the delay your feature can tolerate. Omit the fourth argument if smoothness matters more than draining the backlog.

```luau
local shared = game:GetService("ReplicatedStorage"):WaitForChild("Shared")
local queue = require(shared.FrameQueue).new(96)
local budget = require(shared.FrameBudget).new(60, 2, 6, 36)
local connection = game:GetService("RunService").Heartbeat:Connect(function(dt)
    local completed, errors, remaining = budget:step(queue, dt)
    -- Track failures, backlog and the age of the oldest queued effect.
end)

local function enqueue(effect)
    return queue:push(effect) -- false means full or closed
end

local function destroy()
    connection:Disconnect()
    queue:destroy()
end
return {enqueue = enqueue, destroy = destroy}
```

Jobs must be short and non-yielding. A time check between jobs cannot interrupt one slow callback. The controller halves its allowance after a slow interval or job overrun and recovers in small steps after eight stable samples. It estimates cost per job with fast increases and slow decay. Under severe pressure it gives one progress opportunity every fourth frame unless the optional backlog threshold requests earlier work. Queue capacity and job limits remain in force. If input outpaces processing, respond to a failed push. Coalesce obsolete visual changes with LatestQueue when appropriate.

Keep simulation, hit checks, input, transactions and saves independent of this queue. Replay the same route with a fixed budget and compare p95, hitches, dropped jobs, oldest job age and final visual state. `npm run bench:budget` runs a synthetic replay with a standalone Luau interpreter.

## Cadence, Scope and TagIndex

A cosmetic HUD can update less often than the camera. Maintain a live set with CollectionService to avoid repeated full-tree enumeration. Tag each intended object in Studio or from authoritative game logic. Additions and removals are observed after initialization. For an existing UI controller, call this factory once and retain the returned cleanup function.

```luau
local shared = game:GetService("ReplicatedStorage"):WaitForChild("Shared")
local RunService = game:GetService("RunService")
local Scope = require(shared.Scope)
local TagIndex = require(shared.TagIndex)
local Cadence = require(shared.Cadence)

local function bindCounter(label)
    local owner = Scope.new()
    local beacons = TagIndex.new(game:GetService("CollectionService"), "Beacon")
    owner:add(function() beacons:destroy() end)

    local function refresh()
        local count = 0
        beacons:each(function(item)
            if item:IsDescendantOf(workspace) then count += 1 end
        end)
        local text = tostring(count)
        if label.Text ~= text then label.Text = text end
    end
    local timer = Cadence.new(10, refresh)
    owner:add(function() timer:destroy() end)
    owner:connect(RunService.Heartbeat, function(dt) timer:step(dt) end)
    refresh()
    return function() owner:destroy() end
end
```

`Cadence:step(dt)` takes seconds, coalesces missed ticks and passes the actual elapsed time to its callback. A long pause causes at most one call on resume. Keep simulation, damage, input, transactions and required messages independent. `Scope:destroy()` runs cleanups in reverse order, isolates failures and can be called twice. Connect the returned cleanup to the controller's teardown and rebind after respawn.

`TagIndex:each(fn)` visits current items in unspecified order. Removed entries are skipped if their turn has not arrived. Items added during traversal are visited on later traversals. Avoid recursive iteration and yielding visitors. `size` counts tags across the service. Filter by ancestry if only Workspace objects should count. Check duplicate tags, ties, streaming and destruction. See the [complete radar change](../examples/revised/src).

## FrameQueue

Stage a burst of independent work across several frames. This example starts up to 12 jobs per step with a soft 1.5 ms time budget. Keep the queue private to its owning controller.

```luau
local FrameQueue = require(shared.FrameQueue)
local jobs = FrameQueue.new(256)
owner:add(function() jobs:destroy() end)
owner:connect(RunService.Heartbeat, function()
    local started, errors, remaining = jobs:step(1.5, 12)
    -- Aggregate metrics outside this callback if needed.
end)

local function enqueueDecoration(apply)
    if not jobs:push(apply) then
        return false -- The caller can coalesce optional decoration updates.
    end
    return true
end
```

Jobs are FIFO and must be short, synchronous and independently safe to discard on teardown. The time limit is checked between jobs. One long job can exceed budget. New jobs added during a step wait until a later step. Check `push` and track depth and worst-case latency. Never discard inventory or save operations here.

## Pool

Limit reuse to disposable objects whose entire mutable state you own. Example for an anchored cosmetic part with no attached listeners or tweens and only CFrame and Parent changing during use.

```luau
local Pool = require(shared.Pool)
local markers = Pool.new(24, function()
    local marker = Instance.new("Part")
    marker.Anchored = true
    marker.CanCollide = false
    marker.CanTouch = false
    marker.CanQuery = false
    return marker
end, function(marker)
    marker.Parent = nil
    marker.CFrame = CFrame.identity
end, function(marker)
    marker:Destroy()
end)
owner:add(function() markers:destroy() end)

local function show(cframe)
    local marker = markers:acquire()
    if not marker then return nil end
    marker.CFrame = cframe
    marker.Parent = workspace
    local held = true
    return function()
        if held then
            held = false
            markers:release(marker)
        end
    end
end
```

Call the returned function exactly once when the marker expires. Handle exhaustion explicitly. The limit covers both checked-out and free items. Reset failures cause disposal. A pool retains unused objects until destruction. Inspect retained memory alongside allocation rate. Supply non-yielding, non-reentrant factory, reset and dispose callbacks. Isolate owners, cancel old work and remove any listeners, sound state, attributes or tweens before reuse.
## DistanceBands

Give near, middle and distant visual objects different update rates. For a cosmetic system that already iterates active objects, keep one controller for the lifetime of the system.

```luau
local DistanceBands = require(shared.DistanceBands)
local bands = DistanceBands.new(30, 100, 4, 10, 2)
owner:add(function() bands:destroy() end)

local function updateMarker(marker, distanceInStuds, dt)
    local due, band = bands:step(marker, distanceInStuds, dt)
    if due then
        -- Refresh this cosmetic marker from current state.
    end
    return band
end

local function removeMarker(marker)
    bands:forget(marker)
end
```

The first visit and band changes force a refresh. Nearby objects update every step. Middle and far objects target 10 Hz and 2 Hz in this example. A margin of four studs delays transitions when the camera moves near a threshold. A far rate of zero disables periodic distant refreshes. The controller coalesces missed ticks. It still needs one distance check per tracked item. Use `forget` when an object leaves and `destroy` at teardown. Keep collision, authoritative movement and essential UI independent.

## LatestQueue

Coalesce disposable updates before touching a label or sending cosmetic state. A pending key keeps its original place in the queue when its value is replaced. Overflow rejects new keys while allowing updates to existing ones. Use immutable values or copy mutable snapshots before passing them to `put`.

```luau
local LatestQueue = require(shared.LatestQueue)
local changes = LatestQueue.new(100)
owner:add(function() changes:destroy() end)

local function changed(label, text)
    return changes:put(label, text)
end

local function refreshLabels()
    return changes:flush(20, function(label, text)
        if label.Parent and label.Text ~= text then label.Text = text end
    end)
end
```

Call `refreshLabels` from a suitable visual timer. Its returns are successful, failed and remaining counts. Use `replaced` and `rejected` to inspect pressure. The consumer must be short and non-yielding. Failed callbacks are dropped. A key requeued while its own callback runs waits for a later flush. Keep transactions, purchases, damage and must-deliver events outside this queue.
