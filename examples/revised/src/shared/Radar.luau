-- The owner constructs one TagIndex for the lifetime of the HUD.
local Radar = {}

function Radar.closest(index, position)
    local best, distance = nil, math.huge
    index:each(function(part)
        if part:IsA("BasePart") and part:IsDescendantOf(workspace) then
            local d = (part.Position - position).Magnitude
            if d < distance then
                best, distance = part, d
            end
        end
    end)
    return best
end

return Radar
