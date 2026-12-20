-- Synthetic review fixture. Show the closest tagged beacon.
local run = game:GetService("RunService")
local storage = game:GetService("ReplicatedStorage")
local radar = require(storage.Shared.Radar)
local aim = storage:WaitForChild("Aim")
local gui = game:GetService("Players").LocalPlayer.PlayerGui:WaitForChild("HUD")

run.PreRender:Connect(function()
    local camera = workspace.CurrentCamera
    if not camera then return end
    local beacon = radar.closest(camera.CFrame.Position)
    gui.Target.Text = if beacon then beacon.Name else "No signal"
    aim:FireServer(camera.CFrame.LookVector)
end)
