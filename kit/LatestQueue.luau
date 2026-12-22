-- Retain the newest value for each pending key. Use for disposable state
-- such as marker positions. Purchases, damage and events require separate delivery.
local LatestQueue = {}
LatestQueue.__index = LatestQueue

local function positive(n)
    return type(n) == "number" and n > 0 and n < math.huge and n % 1 == 0
end

function LatestQueue.new(capacity)
    assert(positive(capacity), "positive capacity required")
    return setmetatable({
        capacity = capacity, keys = {}, values = {}, head = 1, size = 0,
        replaced = 0, rejected = 0,
    }, LatestQueue)
end

function LatestQueue:put(key, value)
    assert(key ~= nil and key == key and value ~= nil, "invalid key or value")
    if self.closed then return false end
    if self.values[key] ~= nil then
        self.replaced += 1
    elseif self.size == self.capacity then
        self.rejected += 1
        return false
    else
        local slot = (self.head + self.size - 1) % self.capacity + 1
        self.keys[slot] = key
        self.size += 1
    end
    self.values[key] = value
    return true
end

-- Failed sends are counted and dropped. Reentrant puts for a key being
-- consumed wait until the next flush. Keep the consumer non-yielding.
function LatestQueue:flush(maxKeys, consume)
    assert(positive(maxKeys) and type(consume) == "function", "invalid flush")
    assert(not self.running, "recursive flush")
    local limit = math.min(self.size, maxKeys)
    local sent, errors = 0, 0
    self.running = true
    while not self.closed and sent + errors < limit do
        local key = self.keys[self.head]
        local value = self.values[key]
        self.keys[self.head] = nil
        self.values[key] = nil
        self.head = self.head % self.capacity + 1
        self.size -= 1
        local ok, err = pcall(consume, key, value)
        if ok then
            sent += 1
        else
            errors += 1
            warn("rocore consumer failed", err)
        end
    end
    self.running = false
    return sent, errors, self.size
end

function LatestQueue:destroy()
    self.closed = true
    self.keys, self.values, self.size = {}, {}, 0
end

return LatestQueue
