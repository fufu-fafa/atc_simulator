--!nocheck
-- The doors of the crew rooms, for this player: they slide apart for whoever can go in, and stay shut for everyone else. The lights round a door
-- show from afar who that is, and the ring round a spot is bright once its desk is taken.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local LobbyModel = require(ATC.World.LobbyModel)
local Crew = require(script.Parent.Crew)
local Rooms = require(script.Parent.Rooms)

local me = Players.LocalPlayer
local Doors = {}
Doors.__index = Doors

--- How near someone has to be, how far each leaf slides, and how many times a second it could do so.
local NEAR, SLIDE, FAST = 9, 3.1, 4

function Doors.new(terminal: Model)
	local self = setmetatable({ list = {} }, Doors)
	for _, m in terminal:GetChildren() do
		local n = m:GetAttribute("Room")
		if n then
			local door = { n = n, at = LobbyModel.room(n), leaves = {}, lights = {}, rings = {}, open = 0 }
			for _, p in m:GetChildren() do
				if p.Name == "Door" then
					table.insert(door.leaves, { part = p, shut = p.CFrame, side = p:GetAttribute("Side") })
				elseif p.Name == "Light" then
					table.insert(door.lights, p)
				elseif p:GetAttribute("Desk") then
					door.rings[p:GetAttribute("Desk")] = p
				end
			end
			table.insert(self.list, door)
		end
	end
	return self
end

--- Is anybody at the door who may go through it? `lets`: whether this player may.
local function wanted(door, room, lets: boolean): boolean
	for _, p in Players:GetPlayers() do
		local root = p.Character and p.Character:FindFirstChild("HumanoidRootPart")
		if root and (root.Position - door.at.Position).Magnitude < NEAR then
			if p == me and lets or p ~= me and (p:GetAttribute("Room") == room.n or room.state == "free" or room.state == "open") then
				return true
			end
		end
	end
	return false
end

--- Once a frame. rooms: what Rooms.all() says.
function Doors:update(dt: number, rooms)
	for _, door in self.list do
		local room = rooms[door.n]
		local lets = Rooms.lets(room)
		local open = math.clamp(door.open + (if wanted(door, room, lets) then dt else -dt) * FAST, 0, 1)
		for _, l in door.leaves do
			-- Only this player's own body minds the door here, so it is shut for them alone.
			l.part.CanCollide = not lets
			if open ~= door.open then
				l.part.CFrame = l.shut * CFrame.new(l.side * SLIDE * open * open * (3 - 2 * open), 0, 0)
			end
		end
		door.open = open
		local color = Rooms.COLORS[room.state]
		if color ~= door.color then
			door.color = color
			for _, p in door.lights do
				p.Color = color
			end
		end
		for desk, ring in door.rings do
			local c = if room.desks[desk] > 0 then Crew.COLORS[desk] else Crew.COLORS[desk]:Lerp(Color3.new(), 0.55)
			if ring.Color ~= c then
				ring.Color = c
			end
		end
	end
end

return Doors
