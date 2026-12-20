-- Bounded FIFO. Jobs must be short and non-yielding. The time limit is
-- checked between jobs and cannot interrupt a single expensive callback.
local FrameQueue = {}
FrameQueue.__index = FrameQueue

local function positive(n)
    return type(n) == "number" and n > 0 and n < math.huge and n % 1 == 0
end

function FrameQueue.new(capacity)
    assert(positive(capacity), "integer capacity required")
    return setmetatable({items = {}, capacity = capacity, head = 1, size = 0}, FrameQueue)
end

function FrameQueue:push(job)
    assert(type(job) == "function", "job must be a function")
    if self.closed or self.size == self.capacity then return false end
    local k = (self.head + self.size - 1) % self.capacity + 1
    self.items[k] = job
    self.size = self.size + 1
    return true
end

function FrameQueue:step(milliseconds, maxJobs)
    assert(milliseconds > 0 and milliseconds < math.huge and positive(maxJobs), "positive limits required")
    assert(not self.running, "recursive step")
    local stop = os.clock() + milliseconds/1000
    local count, errors = 0, 0
    local limit = math.min(self.size, maxJobs)
    self.running = true
    while not self.closed and count < limit and (count == 0 or os.clock() < stop) do
        local job = self.items[self.head]
        self.items[self.head] = nil
        self.head = self.head % self.capacity + 1
        self.size = self.size - 1
        count = count + 1
        local ok, err = pcall(job)
        if not ok then
            errors = errors + 1
            warn("RoCore job failed", err)
        end
    end
    self.running = false
    return count, errors, self.size
end

function FrameQueue:destroy()
    self.closed = true
    self.items = {}
    self.size = 0
end

return FrameQueue
