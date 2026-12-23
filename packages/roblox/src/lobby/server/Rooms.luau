--!nocheck
-- The crew rooms. Whoever walks into one belongs to its crew, and the first one there is the host. A desk is claimed by standing at its spot. When
-- everyone is ready, or the countdown has run out, the whole crew goes to a tower of its own.
--
-- What everybody may know is kept in attributes, which reach late-comers by themselves:
--   on a player:        Room, Since (1 for the first one there, 2 for the next), Desk, Ready, Pick ("cgk|4", where the crew votes), Ballot
--   on ATC.Rooms["3"]:  Host (a player's number), Access ("open", "friends" or "locked"), Votes (the crew votes for the shift), Shift ("cgk|4"),
--                       Rules, Ends (when they leave, in server time), Leaving, Note (why they are still here), Vote (see Vote.luau),
--                       Seeks (opened by Quick join: it waits for others, and then leaves by itself)

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local ATC = ReplicatedStorage:WaitForChild("ATC")
local Places = require(ATC.Places)
local LobbyModel = require(ATC.World.LobbyModel)
local Desks = require(script.Parent.Desks)
local Towers = require(script.Parent.Towers)
local Vote = require(script.Parent.Vote)

local Rooms = {}

--- Several can share a desk, so a crew can be twice as many as there are desks.
local MOST = 6
--- Seconds from the first one who is ready until they leave, once everyone is, and at least after someone has come in or the shift has changed.
local COUNT_S, READY_S, LATE_S = 30, 3, 10
--- How often it is looked where everyone stands, how long one may step off a spot, and how long a device has to take its player somewhere.
local LOOK_S, OFF_S, TAKE_S = 0.2, 1, 20
local ACCESS = { open = true, friends = true, locked = true }
local FIRST = `{Places.list[1].id}|{Places.list[1].shifts[1].id}`
--- For those who are new: the first shifts of each airport.
local EASY = { ["1"] = true, ["2"] = true }
Rooms.MOST, Rooms.EASY = MOST, EASY

--- folder: where the remotes are. Returns what Quick join needs.
function Rooms.new(folder: Folder)
	local function remote(name: string)
		local r = Instance.new("RemoteEvent")
		r.Name = name
		r.Parent = folder
		return r
	end
	local tell, notice, taken = remote("Tell"), remote("Notice"), remote("Take")
	local boards = Instance.new("Folder")
	boards.Name = "Rooms"
	local rooms = {}
	--- For each player: since when they have been off their spot, where they are being taken and until when, when they picked, and whose friend they
	--- are.
	local known = {}
	local function of(player: Player)
		if not known[player] then
			known[player] = { friends = {} }
		end
		return known[player]
	end

	-- A room by itself.
	local function empty(room)
		room.crew, room.removed, room.count, room.first, room.full, room.trip, room.seeks = {}, {}, 0, nil, nil, nil, nil
		for k, v in { Access = "open", Shift = FIRST, Rules = "relaxed" } do
			room.board:SetAttribute(k, v)
		end
		for _, k in { "Host", "Votes", "Ends", "Leaving", "Note", "Seeks" } do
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
		room.trip, room.first, room.full, room.seeks = nil, nil, nil, nil
		room.board:SetAttribute("Leaving", nil)
		room.board:SetAttribute("Seeks", nil)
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
		if ready == 0 and not room.seeks then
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
	--- Takes someone into a room, or out into the hall (n is nil). Their own device moves them, because it is the one that says where they are: if the
	--- server did it, a slow device would pull them back for some seconds. Until they are there, it does not matter where they stand.
	local function take(player: Player, to: CFrame, n: number?)
		local mine = of(player)
		mine.to, mine.till, mine.off = n, os.clock() + TAKE_S, nil
		taken:FireClient(player, to, n ~= nil)
	end
	--- Puts someone in front of the door.
	local function show(room, player: Player, words: string?)
		take(player, LobbyModel.before(room.n), nil)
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
		local room, mine, now = rooms[player:GetAttribute("Room")], of(player), os.clock()
		if room and room.trip then
			return
		end
		local n, desk = nil, nil
		if root then
			n, desk = LobbyModel.where(root.Position, room and room.n)
		end
		if mine.till then
			if n ~= mine.to and now < mine.till then
				return
			end
			mine.till = nil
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

	-- Quick join.

	--- How many work at each desk.
	local function count(room): { [string]: number }
		local n = { radar = 0, tower = 0, ground = 0 }
		for _, p in room.crew do
			local desk = p:GetAttribute("Desk")
			if desk then
				n[desk] += 1
			end
		end
		return n
	end
	--- Asks Roblox who is a friend, if it comes to that, but not for long.
	local function lets(room, player: Player): boolean
		local since, why = os.clock(), refuses(room, player)
		while why == false and os.clock() - since < 3 do
			task.wait(0.1)
			why = refuses(room, player)
		end
		return why == nil
	end
	local quick = {}

	--- The room that one of a party is in, if the rest of it can go there as well.
	function quick.with(party: { Player }, group: { Player })
		for _, p in party do
			local room = rooms[p:GetAttribute("Room")]
			if room and #room.crew + #group <= MOST then
				local all = true
				for _, g in group do
					all = all and lets(room, g)
				end
				if all and #room.crew > 0 and #room.crew + #group <= MOST then
					return room
				end
			end
		end
		return nil
	end
	--- An open room with work for them, where all of them fit. want: the desk that the first one would like, nil for any. easy: only the first shifts,
	--- by the relaxed rules. The fullest one, so that crews come together, and among those the one that leaves first.
	function quick.find(group: { Player }, want: string?, easy: boolean)
		local best, most, soon = nil, 0, 0
		for _, room in rooms do
			local n, ends = count(room), room.board:GetAttribute("Ends") or math.huge
			local fits = #room.crew > 0 and not room.trip and room.board:GetAttribute("Access") == "open" and #room.crew + #group <= MOST and Desks.free(n, want)
			if easy and (room.board:GetAttribute("Rules") ~= "relaxed" or not EASY[string.split(room.board:GetAttribute("Shift"), "|")[2]]) then
				fits = false
			end
			for _, p in group do
				fits = fits and not room.removed[p.UserId]
			end
			if fits and (#room.crew > most or #room.crew == most and ends < soon) then
				best, most, soon = room, #room.crew, ends
			end
		end
		return best
	end
	--- Puts them into this room, each at a desk.
	function quick.enter(room, group: { Player }, want: string?)
		local there = count(room)
		local at = Desks.share(table.clone(there), group, want)
		for _, p in group do
			local desk, character = at[p], p.Character
			if p.Parent and character and character:FindFirstChild("HumanoidRootPart") and not rooms[p:GetAttribute("Room")] then
				join(room, p)
				p:SetAttribute("Desk", desk)
				take(p, LobbyModel.spot(room.n, desk, there[desk]), room.n)
				there[desk] += 1
			end
		end
		if #room.crew == 0 then
			empty(room)
		else
			changed(room)
		end
	end
	--- Opens a room for them, which leaves by itself even if nobody else comes. Returns whether there was one left.
	function quick.open(group: { Player }, want: string?, shift: string, realistic: boolean): boolean
		for _, room in rooms do
			if #room.crew == 0 and not room.trip then
				room.seeks = true
				room.board:SetAttribute("Seeks", true)
				room.board:SetAttribute("Shift", shift)
				room.board:SetAttribute("Rules", if realistic then "realistic" else "relaxed")
				quick.enter(room, group, want)
				return true
			end
		end
		return false
	end
	return quick
end

return Rooms
