-- Call step(dt) from one Heartbeat listener for noncritical UI or effects.
-- Coalesces missed ticks. Do not use for physics integration or transactions.
local Cadence = {}
Cadence.__index = Cadence

function Cadence.new(hz, callback)
    assert(type(hz) == "number" and hz > 0 and hz < math.huge, "positive finite frequency required")
    assert(type(callback) == "function", "callback required")
    return setmetatable({period = 1/hz, phase = 0, elapsed = 0, callback = callback}, Cadence)
end

function Cadence:step(dt)
    assert(type(dt) == "number" and dt >= 0 and dt < math.huge, "invalid delta")
    if not self.callback then return false end
    self.elapsed = self.elapsed + dt
    self.phase = self.phase + dt
    if self.phase + self.period * 1e-8 < self.period then return false end
    local elapsed = self.elapsed
    self.elapsed = 0
    self.phase = math.max(0, self.phase - self.period * math.floor(self.phase / self.period + 1e-8))
    self.callback(elapsed)
    return true
end

function Cadence:destroy()
    self.callback = nil
end

return Cadence
