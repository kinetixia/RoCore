local tween = game:GetService("TweenService")
local template = game:GetService("ReplicatedStorage"):WaitForChild("Wake")
local origin = Vector3.new(0, 0, 0)

local function pulse()
    local ring = template:Clone()
    ring.Position = origin
    ring.Parent = workspace
    local fade = tween:Create(ring, TweenInfo.new(0.5), {Transparency = 1})
    fade.Completed:Once(function() ring:Destroy() end)
    fade:Play()
end

game:GetService("RunService").Heartbeat:Connect(pulse)
