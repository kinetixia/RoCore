-- Private, bounded pool for disposable cosmetics. Supply non-yielding,
-- non-reentrant factory, reset and dispose callbacks. Reset ALL mutable state.
local Pool = {}
Pool.__index = Pool

function Pool.new(limit, factory, reset, dispose)
    assert(limit > 0 and limit < math.huge and limit % 1 == 0, "integer limit required")
    assert(type(factory) == "function" and type(reset) == "function" and type(dispose) == "function")
    return setmetatable({
        limit = limit, factory = factory, reset = reset, dispose = dispose,
        free = {}, inUse = {}, count = 0
    }, Pool)
end

local function discard(self, item)
    self.count = self.count - 1
    local ok, err = pcall(self.dispose, item)
    if not ok then warn("RoCore disposal failed", err) end
end

function Pool:acquire()
    if self.closed then return nil end
    local item = table.remove(self.free)
    if not item then
        if self.count >= self.limit then return nil end
        item = self.factory()
        assert(item and not self.inUse[item], "factory must return a fresh object")
        self.count = self.count + 1
    end
    self.inUse[item] = true
    return item
end

function Pool:release(item)
    if self.closed or not self.inUse[item] then return false end
    self.inUse[item] = nil
    local ok, err = pcall(self.reset, item)
    if not ok or self.closed then
        discard(self, item)
        if not ok then warn("RoCore reset failed", err) end
        return false
    end
    self.free[#self.free + 1] = item
    return true
end

function Pool:destroy()
    if self.closed then return end
    self.closed = true
    for _, item in ipairs(self.free) do discard(self, item) end
    for item in pairs(self.inUse) do discard(self, item) end
    self.inUse = {}
    self.free = {}
end

return Pool
