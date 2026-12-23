--!nocheck
-- The crew rooms. Whoever walks into one belongs to its crew, and the first one there is the host. A desk is claimed by standing at its spot. When
-- everyone is ready, or the countdown has run out, the whole crew goes to a tower of its own.
--
-- What everybody may know is kept in attributes, which reach late-comers by themselves:
--   on a player:        Room, Since (1 for the first one there, 2 for the next), Desk, Ready, Pick ("cgk|4", where the crew votes), Ballot
--   on ATC.Rooms["3"]:  Host (a player's number), Access ("open", "friends" or "locked"), Votes (the crew votes for the shift), Shift ("cgk|4"),
--                       Rules, Ends (when they leave, in server time), Leaving, Note (why they are still here), Vote (see Vote.luau)

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local ATC = ReplicatedStorage:WaitForChild("ATC")
local Places = require(ATC.Places)
local LobbyModel = require(ATC.World.LobbyModel)
local Towers = require(script.Parent.Towers)
local Vote = require(script.Parent.Vote)

local Rooms = {}

--- Several can share a desk, so a crew can be twice as many as there are desks.
local MOST = 6
--- Seconds from the first one who is ready until they leave, once everyone is, and at least after someone has come in or the shift has changed.
local COUNT_S, READY_S, LATE_S = 30, 3, 10
--- How often it is looked where everyone stands, and how long one may step off a spot.
local LOOK_S, OFF_S = 0.2, 1
local ACCESS = { open = true, friends = true, locked = true }
local FIRST = `{Places.list[1].id}|{Places.list[1].shifts[1].id}`

--- folder: where the remotes are.
function Rooms.new(folder: Folder)
	local function remote(name: string)
		local r = Instance.new("RemoteEvent")
		r.Name = name
		r.Parent = folder
		return r
	end
	local tell, notice = remote("Tell"), remote("Notice")
	local boards = Instance.new("Folder")
	boards.Name = "Rooms"
	local rooms = {}
	--- For each player: since when they have been off their spot, when they were last shown out, when they picked, and whose friend they are.
	local known = {}
	local function of(player: Player)
		if not known[player] then
			known[player] = { shown = 0, friends = {} }
		end
		return known[player]
	end

	-- A room by itself.
	local function empty(room)
		room.crew, room.removed, room.count, room.first, room.full, room.trip = {}, {}, 0, nil, nil, nil
		for k, v in { Access = "open", Shift = FIRST, Rules = "relaxed" } do
			room.board:SetAttribute(k, v)
		end
		for _, k in { "Host", "Votes", "Ends", "Leaving", "Note" } do
			room.board:SetAttribute(k, nil)
		end
	end
	--- The shift with the most picks, and among those the one that was picked first.
	local function favourite(room): string?
		local votes, since, best = {}, {}, nil
		for _, p in room.crew do
			local pick = p:GetAttribute("Pick")
			if pick then
				votes[pick] = (votes[pick] or 0) + 1
				since[pick] = math.min(since[pick] or math.huge, of(p).picked)
			end
		end
		for pick, n in votes do
			if not best or n > votes[best] or n == votes[best] and since[pick] < since[best] then
				best = pick
			end
		end
		return best
	end
	--- Something is different for all of them, so they still have some seconds to think about it.
	local function later(room)
		local now = workspace:GetServerTimeNow()
		if room.first then
			room.first = math.max(room.first, now + LATE_S - COUNT_S)
		end
		if room.full and #room.crew > 1 then
			room.full = now + LATE_S - READY_S
		end
	end

	-- Off to the tower.

	--- They are still here: the room is as it was, and says why. Everyone has to be ready again, or it would try for ever.
	local function stay(room, words: string)
		room.trip, room.first, room.full = nil, nil, nil
		room.board:SetAttribute("Leaving", nil)
		room.board:SetAttribute("Note", words)
		for _, p in room.crew do
			p:SetAttribute("Ready", nil)
		end
	end
	local function go(room)
		local board, crew, trip = room.board, table.clone(room.crew), {}
		room.vote:stop()
		room.trip = trip
		board:SetAttribute("Leaving", true)
		board:SetAttribute("Ends", nil)
		board:SetAttribute("Note", nil)
		local shift = string.split(board:GetAttribute("Shift"), "|")
		local record = { place = shift[1], id = shift[2], realistic = board:GetAttribute("Rules") == "realistic", crew = {}, host = board:GetAttribute("Host"), removed = {}, access = board:GetAttribute("Access") }
		for i, p in crew do
			record.crew[i] = { user = p.UserId, desk = p:GetAttribute("Desk") }
		end
		for user in room.removed do
			table.insert(record.removed, user)
		end
		Towers.go(crew, record, function(why: string, again: boolean)
			-- This takes a while. If they have left the game in the meantime, the room may belong to others already.
			if room.trip == trip then
				stay(room, if again then why .. " Press Ready to try again." else why)
			end
		end)
	end
	--- Sets the countdown, and lets them go when it has run out.
	local function clock(room)
		if room.trip then
			return
		end
		local now, ready = workspace:GetServerTimeNow(), 0
		for _, p in room.crew do
			if p:GetAttribute("Ready") then
				ready += 1
			end
		end
		if ready == 0 then
			room.first, room.full = nil, nil
			room.board:SetAttribute("Ends", nil)
			return
		end
		room.first = room.first or now
		room.full = if ready == #room.crew then room.full or now else nil
		local ends = math.min(room.first + COUNT_S, if room.full then room.full + READY_S else math.huge)
		room.board:SetAttribute("Ends", ends)
		if now >= ends then
			task.spawn(go, room)
		end
	end
	local function changed(room)
		if room.board:GetAttribute("Votes") then
			local best = favourite(room)
			if best then
				room.board:SetAttribute("Shift", best)
			end
		end
		room.vote:count()
		clock(room)
	end

	-- Coming and going.

	--- Is this player a friend of the other one? nil while Roblox is being asked.
	local function friend(player: Player, other: number): boolean?
		local list = of(player).friends
		if list[other] == nil then
			list[other] = "asked"
			task.spawn(function()
				local ok, yes = pcall(player.IsFriendsWithAsync, player, other)
				list[other] = ok and yes
				task.wait(60)
				list[other] = nil -- they may have become friends in the meantime
			end)
		end
		return if list[other] == "asked" then nil else list[other]
	end
	--- Why this player cannot come in. nil: they can. false: that is not known yet.
	local function refuses(room, player: Player): (string | boolean)?
		local access, host = room.board:GetAttribute("Access"), room.board:GetAttribute("Host")
		if #room.crew == 0 then
			return nil
		elseif room.trip then
			return "This crew is on its way to the tower."
		elseif room.removed[player.UserId] then
			return "This crew has voted you out."
		elseif #room.crew >= MOST then
			return "This room is full."
		elseif access == "locked" then
			return "This room is locked."
		elseif access == "friends" then
			local yes = friend(player, host)
			if yes == nil then
				return false
			elseif not yes then
				local who = Players:GetPlayerByUserId(host)
				return `Only friends of {if who then who.DisplayName else "the host"} can come in here.`
			end
		end
		return nil
	end
	--- Puts someone in front of the door.
	local function show(room, player: Player, words: string?)
		local mine, now = of(player), os.clock()
		if now - mine.shown < 0.6 then
			return -- it takes a moment until the server sees them there
		end
		mine.shown = now
		if player.Character then
			player.Character:PivotTo(LobbyModel.before(room.n))
		end
		if words then
			notice:FireClient(player, words)
		end
	end
	local function join(room, player: Player)
		room.count += 1
		table.insert(room.crew, player)
		player:SetAttribute("Room", room.n)
		player:SetAttribute("Since", room.count)
		if #room.crew == 1 then
			room.board:SetAttribute("Host", player.UserId)
		else
			later(room)
		end
		changed(room)
	end
	local function leave(player: Player)
		local room = rooms[player:GetAttribute("Room")]
		if not room then
			return
		end
		table.remove(room.crew, table.find(room.crew, player))
		for _, k in { "Room", "Since", "Desk", "Ready", "Pick", "Ballot" } do
			player:SetAttribute(k, nil)
		end
		if #room.crew == 0 then
			room.vote:stop()
			empty(room)
			return
		end
		if room.board:GetAttribute("Host") == player.UserId then
			local next = room.crew[1] -- whoever has been here longest
			room.board:SetAttribute("Host", next.UserId)
			notice:FireClient(next, "You are the host now.")
		end
		changed(room)
	end
	for n = 1, LobbyModel.ROOMS do
		local room = { n = n, board = Instance.new("Configuration") }
		room.board.Name = tostring(n)
		room.board.Parent = boards
		room.vote = Vote.new(room.board, function()
			return room.crew
		end, function(player)
			room.removed[player.UserId] = true
			leave(player)
			of(player).shown = 0
			show(room, player, "Your crew has voted you out.")
		end, function(words)
			for _, p in room.crew do
				notice:FireClient(p, words)
			end
		end)
		empty(room)
		rooms[n] = room
	end

	--- Where someone stands decides which room they are in, and which desk they claim there.
	local function look(player: Player)
		local root = player.Character and player.Character:FindFirstChild("HumanoidRootPart")
		local room = rooms[player:GetAttribute("Room")]
		if room and room.trip then
			return
		end
		local n, desk = nil, nil
		if root then
			n, desk = LobbyModel.where(root.Position, room and room.n)
		end
		if room and n ~= room.n then
			leave(player)
			room = nil
		end
		if n and not room then
			local why = refuses(rooms[n], player)
			if why then
				show(rooms[n], player, why)
			elseif why == nil then
				room = rooms[n]
				join(room, player)
			end
		end
		if not room then
			return
		end
		local mine, now = of(player), os.clock()
		if desk then
			mine.off = nil
			if desk ~= player:GetAttribute("Desk") then
				player:SetAttribute("Desk", desk)
				changed(room)
			end
		elseif player:GetAttribute("Desk") then
			mine.off = mine.off or now
			if now - mine.off > OFF_S then
				player:SetAttribute("Desk", nil)
				player:SetAttribute("Ready", nil)
				changed(room)
			end
		end
	end

	-- What players do.
	local function hosts(room, player: Player): boolean
		return room.board:GetAttribute("Host") == player.UserId
	end
	local ACTS = {
		ready = function(room, player: Player, v)
			player:SetAttribute("Ready", if v == true and player:GetAttribute("Desk") then true else nil)
			room.board:SetAttribute("Note", nil)
		end,
		--- Chooses the shift, or votes for it.
		pick = function(room, player: Player, v)
			local votes = room.board:GetAttribute("Votes")
			if v == nil and votes then
				player:SetAttribute("Pick", nil)
			elseif type(v) == "string" and #v < 20 then
				local s = string.split(v, "|")
				local place = Places.find(s[1])
				if v ~= `{place.id}|{s[2]}` or not Places.crewed(place, s[2]) then
					return
				elseif votes then
					of(player).picked = os.clock()
					player:SetAttribute("Pick", v)
				elseif hosts(room, player) and v ~= room.board:GetAttribute("Shift") then
					room.board:SetAttribute("Shift", v)
					later(room)
				end
			end
		end,
		--- Only for the host: whether the crew votes for the shift, by which rules it works, and who can come in.
		votes = function(room, player: Player, v)
			if hosts(room, player) and type(v) == "boolean" then
				room.board:SetAttribute("Votes", if v then true else nil)
				for _, p in room.crew do
					p:SetAttribute("Pick", nil)
				end
			end
		end,
		rules = function(room, player: Player, v)
			local rules = if v == true then "realistic" else "relaxed"
			if hosts(room, player) and type(v) == "boolean" and rules ~= room.board:GetAttribute("Rules") then
				room.board:SetAttribute("Rules", rules)
				later(room)
			end
		end,
		access = function(room, player: Player, v)
			if hosts(room, player) and ACCESS[v] then
				room.board:SetAttribute("Access", v)
			end
		end,
		remove = function(room, player: Player, v)
			room.vote:start(player, v)
		end,
		ballot = function(room, player: Player, v)
			room.vote:cast(player, v)
		end,
		leave = function(room, player: Player)
			leave(player)
			show(room, player)
		end,
	}
	tell.OnServerEvent:Connect(function(player: Player, what, v)
		local act, room = ACTS[what], rooms[player:GetAttribute("Room")]
		if act and room and not room.trip then
			act(room, player, v)
			if #room.crew > 0 then
				changed(room)
			end
		end
	end)
	Players.PlayerRemoving:Connect(function(player: Player)
		leave(player)
		known[player] = nil
	end)

	task.spawn(function()
		while true do
			task.wait(LOOK_S)
			for _, p in Players:GetPlayers() do
				look(p)
			end
			for _, room in rooms do
				room.vote:count()
				clock(room)
			end
		end
	end)
	boards.Parent = ATC
end

return Rooms
