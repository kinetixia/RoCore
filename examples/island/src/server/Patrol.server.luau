-- Synthetic review fixture. The patrol uses one ray per boat.
local run = game:GetService("RunService")
local boats = workspace:WaitForChild("Boats")

run.Heartbeat:Connect(function()
    for _, boat in ipairs(boats:GetChildren()) do
        local params = RaycastParams.new()
        params.FilterDescendantsInstances = {boat}
        local hit = workspace:Raycast(boat:GetPivot().Position, Vector3.new(0, -20, 0), params)
        if hit then
            print(hit.Instance.Name)
        end
    end
end)
