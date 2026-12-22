-- One cleanup owner per effect, screen or character. Call destroy on teardown.
local Scope = {}
Scope.__index = Scope

function Scope.new()
    return setmetatable({cleanups = {}}, Scope)
end

function Scope:add(cleanup)
    assert(type(cleanup) == "function", "cleanup required")
    if self.closed then cleanup() else self.cleanups[#self.cleanups + 1] = cleanup end
    return cleanup
end

function Scope:connect(signal, fn)
    assert(not self.closed, "scope is closed")
    local conn = signal:Connect(fn)
    self:add(function() conn:Disconnect() end)
    return conn
end

function Scope:destroy()
    if self.closed then return end
    self.closed = true
    for i = #self.cleanups, 1, -1 do
        local ok, err = pcall(self.cleanups[i])
        self.cleanups[i] = nil
        if not ok then warn("rocore cleanup failed", err) end
    end
end

return Scope
