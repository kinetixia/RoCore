local function newSignal()
    local signal = {listeners = {}}
    function signal:Connect(fn)
        local conn = {Connected = true}
        function conn:Disconnect() self.Connected = false end
        self.listeners[conn] = fn
        return conn
    end
    function signal:fire(...)
        for conn, fn in pairs(self.listeners) do
            if conn.Connected then fn(...) end
        end
    end
    return signal
end

local function tags(items)
    local s = {added = newSignal(), removed = newSignal()}
    function s:GetInstanceAddedSignal() return self.added end
    function s:GetInstanceRemovedSignal() return self.removed end
    function s:GetTagged() return items end
    return s
end
