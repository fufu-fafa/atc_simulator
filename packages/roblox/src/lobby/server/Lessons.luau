--!nocheck
-- The lessons. They are in the tower, so whoever picks one here goes to a tower of their own, where it begins by itself. The lobby offers them to
-- those who are new (see Welcome.luau on the player's side).
--
-- What everybody may know is kept in attributes, on a player:
--   New (has not finished a lesson or a shift yet, and has just come to the game), Lesson (the one they are on the way to, "L1")

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local ATC = ReplicatedStorage:WaitForChild("ATC")
local Places = require(ATC.Places)
local People = require(script.Parent.People)
local Towers = require(script.Parent.Towers)

local Lessons = {}

--- The lesson of this name, the airport it is at, and its desk. nil if there is none.
local function find(id: any)
	for _, place in Places.list do
		for _, l in place.lessons do
			if l.id == id then
				return l, place, (Places.shift(place, id))
			end
		end
	end
	return nil
end

--- folder: where the remotes are. notice: tells a player something.
function Lessons.new(folder: Folder, notice: RemoteEvent)
	local start = Instance.new("RemoteEvent")
	start.Name = "Lesson"
	start.Parent = folder
	start.OnServerEvent:Connect(function(player: Player, id)
		local lesson, place, desk = find(id)
		-- Whoever is in a crew room goes with that crew.
		if not lesson or player:GetAttribute("Lesson") or player:GetAttribute("Room") then
			return
		end
		player:SetAttribute("Lesson", id)
		Towers.go({ player }, { place = place.id, lesson = id, crew = { { user = player.UserId, desk = desk } }, host = player.UserId, removed = {}, access = "locked" }, function(why: string, again: boolean)
			player:SetAttribute("Lesson", nil)
			notice:FireClient(player, if again then why .. " Please try again." else why)
		end)
	end)

	local function meet(player: Player)
		-- Whoever comes back from a tower has had the choice before.
		if player:GetJoinData().SourceGameId ~= game.GameId and People.of(player).new then
			player:SetAttribute("New", true)
		end
	end
	Players.PlayerAdded:Connect(meet)
	for _, p in Players:GetPlayers() do
		task.spawn(meet, p)
	end
end

return Lessons
