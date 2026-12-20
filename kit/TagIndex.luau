-- Live set of tagged instances, including streamed additions and removals.
-- Call each with a non-yielding visitor. Order is unspecified. If the tag can
-- also appear outside Workspace, filter with IsDescendantOf in your visitor.
local TagIndex = {}
TagIndex.__index = TagIndex

local function add(self, item)
    if self.closed or self.positions[item] then return end
    local i = #self.items + 1
    self.items[i] = item
    self.positions[item] = i
    self.size = self.size + 1
end

local function remove(self, item)
    local i = self.positions[item]
    if not i then return end
    self.positions[item] = nil
    self.size = self.size - 1
    if self.iterating then
        self.items[i] = false
        self.dirty = true
    else
        local last = table.remove(self.items)
        if i <= #self.items then
            self.items[i] = last
            self.positions[last] = i
        end
    end
end

function TagIndex.new(service, tag)
    local self = setmetatable({items = {}, positions = {}, size = 0}, TagIndex)
    self.added = service:GetInstanceAddedSignal(tag):Connect(function(item) add(self, item) end)
    self.removed = service:GetInstanceRemovedSignal(tag):Connect(function(item) remove(self, item) end)
    for _, item in ipairs(service:GetTagged(tag)) do add(self, item) end
    return self
end

local function visit(self, fn)
    for i = 1, #self.items do
        if self.closed then return end
        local item = self.items[i]
        if item then fn(item) end
    end
end

function TagIndex:each(fn)
    assert(not self.iterating, "recursive traversal")
    self.iterating = true
    local ok, err = pcall(visit, self, fn)
    self.iterating = false
    if self.dirty then
        self.dirty = false
        local nextIndex = 1
        for i = 1, #self.items do
            local item = self.items[i]
            if item then
                self.positions[item] = nextIndex
                self.items[nextIndex] = item
                nextIndex = nextIndex + 1
            end
        end
        for i = #self.items, nextIndex, -1 do self.items[i] = nil end
    end
    if not ok then error(err, 0) end
end

function TagIndex:destroy()
    if self.closed then return end
    self.closed = true
    self.added:Disconnect()
    self.removed:Disconnect()
    self.items, self.positions, self.size = {}, {}, 0
end

return TagIndex
