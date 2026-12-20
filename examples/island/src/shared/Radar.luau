local Radar = {}

function Radar.closest(position)
    local best, distance = nil, math.huge
    for _, part in ipairs(workspace:GetDescendants()) do
        if part:IsA("BasePart") and part:HasTag("Beacon") then
            local d = (part.Position - position).Magnitude
            if d < distance then
                best, distance = part, d
            end
        end
    end
    return best
end

return Radar
