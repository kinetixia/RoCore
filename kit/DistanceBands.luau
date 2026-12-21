-- Choose visual update frequency by distance in studs. Two thresholds
-- and a dead band prevent flicker when the camera sits near a boundary.
local DistanceBands = {}
DistanceBands.__index = DistanceBands

local function finite(n)
    return type(n) == "number" and n >= 0 and n < math.huge
end

function DistanceBands.new(near, far, margin, midHz, farHz)
    assert(finite(near) and finite(far) and finite(margin) and near > margin
        and near + 2 * margin < far, "invalid distance thresholds")
    assert(finite(midHz) and finite(farHz) and midHz > 0 and midHz >= farHz, "invalid rates")
    return setmetatable({
        near = near, far = far, margin = margin, states = {},
        midPeriod = 1 / midHz, farPeriod = if farHz == 0 then math.huge else 1 / farHz,
    }, DistanceBands)
end

-- Call once per tracked cosmetic object per step. The first return value
-- tells the caller to update. The second reports the current band.
function DistanceBands:step(key, distance, dt)
    assert(key ~= nil and key == key and finite(distance) and finite(dt), "invalid step")
    if self.closed then return false, "closed" end
    local state = self.states[key]
    local last = state and state.band
    local margin = self.margin
    local near = self.near + (if last == nil then 0 elseif last == "near" then margin else -margin)
    local far = self.far + (if last == nil then 0 elseif last == "far" then -margin else margin)
    local band = if distance <= near then "near" elseif distance <= far then "mid" else "far"
    if not state then
        state = {band = band, time = 0}
        self.states[key] = state
    end
    if last ~= band then
        state.band, state.time = band, 0
        return true, band
    end
    if band == "near" then return true, band end
    local period = if band == "mid" then self.midPeriod else self.farPeriod
    if period == math.huge then return false, band end
    state.time += dt
    if state.time + period * 1e-8 < period then return false, band end
    state.time = math.max(0, state.time - period * math.floor(state.time / period + 1e-8))
    return true, band
end

function DistanceBands:forget(key)
    self.states[key] = nil
end

function DistanceBands:destroy()
    self.closed = true
    self.states = {}
end

return DistanceBands
