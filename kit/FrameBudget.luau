-- Controller for one FrameQueue of short, optional, non-yielding jobs.
-- dt is the actual frame interval in seconds. A single job can overrun.
local FrameBudget = {}
FrameBudget.__index = FrameBudget

local function finite(n)
    return type(n) == "number" and n >= 0 and n < math.huge
end

function FrameBudget.new(targetHz, maxMs, maxJobs, maxPending)
    assert(finite(targetHz) and targetHz >= 15 and targetHz <= 240, "target must be 15..240 Hz")
    assert(finite(maxMs) and maxMs >= 0.01 and maxMs <= 500 / targetHz, "reserve at least half the target interval")
    assert(finite(maxJobs) and maxJobs >= 1 and maxJobs <= 10000 and maxJobs % 1 == 0, "integer job limit required")
    assert(maxPending == nil or (finite(maxPending) and maxPending % 1 == 0), "invalid backlog threshold")
    return setmetatable({
        target = 1000 / targetHz, ceiling = maxMs, jobs = maxJobs, maxPending = maxPending,
        budget = maxMs / 2, cost = 0, stable = 0, skipped = 0,
    }, FrameBudget)
end

-- Purely local feedback. The optional previous observation also lets
-- callers drive deterministic replays without a Roblox service or clock.
function FrameBudget:limits(dt, spentMs, completed, pending)
    assert(finite(dt) and dt > 0, "positive frame interval required")
    spentMs = if spentMs == nil then 0 else spentMs
    completed = if completed == nil then 0 else completed
    assert(finite(spentMs) and finite(completed) and completed % 1 == 0, "invalid previous sample")
    assert(pending == nil or (finite(pending) and pending % 1 == 0), "invalid queue depth")
    if completed > 0 then
        local cost = spentMs / completed
        -- React quickly to expensive jobs, decay gently after a burst.
        self.cost = math.max(cost, self.cost * 0.8 + cost * 0.2)
    end
    local ratio = dt * 1000 / self.target
    -- A deliberate backlog drain used the larger ceiling. Compare that
    -- sample to its actual allowance so it cannot suppress recovery forever.
    local previousLimit = self.drainLimit or self.budget
    self.drainLimit = nil
    if ratio > 1.08 or spentMs > previousLimit * 1.15 then
        self.budget = math.max(self.ceiling / 16, self.budget * 0.5)
        self.stable = 0
    elseif ratio <= 1.02 then
        self.stable += 1
        if self.stable >= 8 then
            self.budget = math.min(self.ceiling, self.budget + self.ceiling / 16)
            self.stable = 0
        end
    else
        self.stable = 0
    end
    -- Optional soft latency preference. Reclaim up to the original
    -- budget when draining excess demand. Never exceed the job cap.
    if self.maxPending and pending and pending > self.maxPending then
        self.skipped = 0
        local affordable = if self.cost > 0 then math.max(1, math.floor(self.ceiling / self.cost)) else 1
        local normal = if self.cost > 0 then math.floor(self.budget / self.cost) else 1
        local wanted = math.max(normal, pending - self.maxPending)
        self.drainLimit = self.ceiling
        return self.ceiling, math.min(self.jobs, affordable, wanted)
    end
    -- Give stressed frames room, with one progress opportunity every
    -- fourth frame. Keep the FIFO intact and never replay missed frames.
    if ratio >= 1.5 or self.cost > self.budget then
        self.skipped += 1
        if self.skipped < 4 then return 0, 0 end
        self.skipped = 0
        return self.budget, 1
    end
    self.skipped = 0
    local count = if self.cost > 0 then math.floor(self.budget / self.cost) else 1
    return self.budget, math.clamp(count, 1, self.jobs)
end

function FrameBudget:step(queue, dt)
    assert(not self.running, "recursive step")
    local ms, limit = self:limits(dt, self.lastMs, self.lastCount, queue.size)
    self.lastMs, self.lastCount = 0, 0
    if limit == 0 then return 0, 0, queue.size end
    self.running = true
    local start = os.clock()
    local ok, count, errors, left = pcall(queue.step, queue, ms, limit)
    self.running = false
    if not ok then error(count, 2) end
    if count > 0 then
        self.lastMs = (os.clock() - start) * 1000
        self.lastCount = count
    end
    return count, errors, left
end

return FrameBudget
