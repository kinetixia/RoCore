-- The cosmetic direction indicator accepts a 10 Hz refresh in this example.
local run = game:GetService("RunService")
local storage = game:GetService("ReplicatedStorage")
local shared = storage:WaitForChild("Shared")
local radar = require(shared.Radar)
local aim = storage:WaitForChild("Aim")
local gui = game:GetService("Players").LocalPlayer.PlayerGui:WaitForChild("HUD")
local label = gui:WaitForChild("Target")
local scope = require(shared.Scope).new()
local index = require(shared.TagIndex).new(game:GetService("CollectionService"), "Beacon")
local timer = require(shared.Cadence).new(10, function()
    local camera = workspace.CurrentCamera
    if not camera then return end
    local beacon = radar.closest(index, camera.CFrame.Position)
    local text = if beacon then beacon.Name else "No signal"
    if label.Text ~= text then label.Text = text end
    aim:FireServer(camera.CFrame.LookVector)
end)
scope:add(function() index:destroy() end)
scope:add(function() timer:destroy() end)
scope:connect(run.Heartbeat, function(dt) timer:step(dt) end)
scope:connect(gui.Destroying, function() scope:destroy() end)
scope:connect(script.Destroying, function() scope:destroy() end)
