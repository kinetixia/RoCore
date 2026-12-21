-- Empty Studio test place only. Each character gets one short-lived cosmetic marker.
local Run = game:GetService("RunService")
if not Run:IsStudio() or not Run:IsServer() then return end
local players = game:GetService("Players")
local tags = game:GetService("CollectionService")
local function spawnMarker(character)
    local root = character:WaitForChild("HumanoidRootPart", 10)
    if not root then return end
    task.wait(4)
    local p = Instance.new("Part")
    p.Name, p.Anchored, p.CanCollide, p.Transparency = "RoCoreStudioFixture", true, false, 1
    p.Position, p.Parent = root.Position + Vector3.new(0, 5, 0), workspace
    game:GetService("Debris"):AddItem(p, 18)
    tags:AddTag(p, "RoCoreStudioFixture")
    task.wait(5)
    tags:RemoveTag(p, "RoCoreStudioFixture")
    task.wait(2)
    tags:AddTag(p, "RoCoreStudioFixture")
    task.wait(4)
    p:Destroy()
end
local function watch(player)
    player.CharacterAdded:Connect(spawnMarker)
    if player.Character then task.spawn(spawnMarker, player.Character) end
end
players.PlayerAdded:Connect(watch)
for _, player in players:GetPlayers() do watch(player) end
