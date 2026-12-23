--!nocheck
-- What everyone can know about the crew rooms, read from the attributes that the server keeps (see Rooms.luau there).

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local Places = require(ATC.Places)
local LobbyModel = require(ATC.World.LobbyModel)
local Crew = require(script.Parent.Crew)

local boards = ATC:WaitForChild("Rooms")
local me = Players.LocalPlayer
local Rooms = {}

--- As many as a crew can have.
Rooms.MOST = 6
Rooms.ACCESS = { open = "Open", friends = "Friends only", locked = "Locked" }
--- What the lights round a door say about who can come in.
Rooms.COLORS = { free = Color3.fromRGB(196, 206, 212), open = Color3.fromRGB(88, 214, 112), friends = Color3.fromRGB(255, 194, 71), closed = Color3.fromRGB(255, 92, 80) }

local shifts = {}
--- The shift of this name, "cgk|4": its airport and what it is about.
function Rooms.shift(name: string)
	if not shifts[name] then
		local v = string.split(name, "|")
		local place = Places.find(v[1])
		shifts[name] = { place = place, id = v[2], data = Places.crewed(place, v[2]) }
	end
	return shifts[name]
end
--- Everyone in this room, in the order they came.
function Rooms.crew(n: number?): { Player }
	local out = {}
	for _, p in Players:GetPlayers() do
		if n and p:GetAttribute("Room") == n then
			table.insert(out, p)
		end
	end
	return Crew.sort(out)
end
--- The room this player is in.
function Rooms.mine(): number?
	return me:GetAttribute("Room")
end
function Rooms.board(n: number?): Configuration?
	return if n then boards:FindFirstChild(tostring(n)) else nil
end
--- All of it at once. state: free, open, friends or closed. status: the same in a word or two. left: seconds until they go.
function Rooms.look(n: number)
	local b, crew = Rooms.board(n), Rooms.crew(n)
	local shift = Rooms.shift(b:GetAttribute("Shift"))
	local room = { n = n, board = b, crew = crew, place = shift.place, id = shift.id, data = shift.data, realistic = b:GetAttribute("Rules") == "realistic", access = b:GetAttribute("Access"), votes = b:GetAttribute("Votes") == true, leaving = b:GetAttribute("Leaving") == true, seeks = b:GetAttribute("Seeks") == true, note = b:GetAttribute("Note"), host = b:GetAttribute("Host") }
	room.mine = room.host == me.UserId
	room.desks = { radar = 0, tower = 0, ground = 0 }
	for _, p in crew do
		local d = p:GetAttribute("Desk")
		if d then
			room.desks[d] += 1
		end
	end
	local ends = b:GetAttribute("Ends")
	room.left = if ends then math.ceil(Crew.left(ends)) else nil
	if #crew == 0 then
		room.state, room.status = "free", "Free"
	elseif room.leaving then
		room.state, room.status = "closed", "Leaving"
	elseif #crew >= Rooms.MOST then
		room.state, room.status = "closed", "Full"
	else
		room.state, room.status = if room.access == "locked" then "closed" else room.access, Rooms.ACCESS[room.access]
	end
	return room
end
function Rooms.all()
	local out = {}
	for n = 1, LobbyModel.ROOMS do
		out[n] = Rooms.look(n)
	end
	return out
end

local friends = {}
--- Can this player go in? The server decides, but the door should not let anyone run into it. For friends only, Roblox has to be asked first.
function Rooms.lets(room): boolean
	if room.n == Rooms.mine() or room.state == "free" or room.state == "open" then
		return true
	elseif room.state == "friends" then
		if friends[room.host] == nil then
			friends[room.host] = false
			task.spawn(function()
				local ok, yes = pcall(me.IsFriendsWithAsync, me, room.host)
				friends[room.host] = ok and yes
			end)
		end
		return friends[room.host]
	end
	return false
end

return Rooms
