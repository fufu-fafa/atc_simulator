-- Runs in the command bar of an open Studio, which gets it from tools/build-roblox.mjs --serve. Puts the scripts as they are now into the
-- place, in the folders called ATC, and builds the tower and the first airport from them, so that they can be seen while editing.
local Http = game:GetService("HttpService")
local HOST = "http://localhost:8765"

local wanted = {}
for line in string.gmatch(Http:GetAsync(HOST .. "/list"), "[^\n]+") do
	local class, path = string.match(line, "^(%S+)\t(.+)$")
	table.insert(wanted, { class = class, path = path, source = Http:GetAsync(`{HOST}/script?path={Http:UrlEncode(path)}`) })
end
for _, where in { game.ReplicatedStorage, game.ServerScriptService, game.StarterPlayer.StarterPlayerScripts } do
	local old = where:FindFirstChild("ATC")
	if old then
		old:Destroy()
	end
end
for _, w in wanted do
	local parts = string.split(w.path, "/")
	local at = game:GetService(parts[1])
	for i = 2, #parts - 1 do
		local folder = at:FindFirstChild(parts[i])
		if not folder then
			folder = Instance.new("Folder")
			folder.Name = parts[i]
			folder.Parent = at
		end
		at = folder
	end
	local s = Instance.new(w.class)
	s.Name, s.Source = parts[#parts], w.source
	s.Parent = at
end

local ATC = game.ReplicatedStorage.ATC
local Places, AirportModel, TowerModel, Sky = require(ATC.Places), require(ATC.World.AirportModel), require(ATC.World.TowerModel), require(ATC.World.Sky)
for _, name in { "Airport", "ControlTower" } do
	local old = workspace:FindFirstChild(name)
	if old then
		old:Destroy()
	end
end
TowerModel.build().Parent = workspace
AirportModel.build(Places.list[1]).Parent = workspace
Sky.prepare()
Sky.set("day", Places.list[1].look.haze)
workspace.StreamingEnabled = false
game:GetService("StarterGui").ScreenOrientation = Enum.ScreenOrientation.LandscapeSensor
print(`{#wanted} scripts, the tower and the airport are up to date.`)
return #wanted
