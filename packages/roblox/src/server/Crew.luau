--!nocheck
-- What a crew from the lobby has besides its shift: a host, the vote to remove someone, and the way back.
--
-- Everyone sees it in attributes, as they do in Team.luau:
--   on a player:  Since (1 for the first one in the crew, 2 for the next), Home (wants to go back to the lobby), Ballot
--   on ATC.Crew:  Host (a player's number), Access ("open" if others can join from the lobby), Leaves (when those with Home go, in server time),
--                 Vote (see Vote.luau)

local Players = game:GetService("Players")
local Travel = require(script.Parent.Travel)
local Vote = require(script.Parent.Vote)

local Crew = {}

--- Those who go back go together, so many seconds after the first one has said so, or when there is nobody left to wait for.
local GATHER_S = 10
--- How long the host has to arrive here before someone else takes over, and how long a trip may take before it counts as failed.
local ARRIVE_S, STUCK_S = 60, 30

--- board: ATC.Crew. folder: where the remotes are. record: what the lobby has written down (see Record.luau). Returns those who have been voted
--- out, by their numbers.
function Crew.new(board: Configuration, folder: Folder, record): { [number]: boolean }
	local function remote(name: string)
		local r = Instance.new("RemoteEvent")
		r.Name = name
		r.Parent = folder
		return r
	end
	local act, notice = remote("Crew"), remote("Notice")
	local began, count = os.clock(), #record.crew
	--- By the players' numbers: who came first, who has been here, and who was voted out, here or in the lobby.
	local order, seen, removed = {}, {}, {}
	for i, c in record.crew do
		order[c.user] = i
	end
	for _, user in record.removed do
		removed[user] = true
	end
	board:SetAttribute("Access", record.access)
	--- Those who are on their way back, each with the trip they are on. They do not belong to the crew any more.
	local gone = {}
	local function crew(): { Player }
		local out = {}
		for _, p in Players:GetPlayers() do
			if not gone[p] then
				table.insert(out, p)
			end
		end
		return out
	end

	--- out: they have been voted out, so they cannot stay if the trip fails.
	local function bring(list: { Player }, out: boolean?)
		local trip = {}
		for _, p in list do
			gone[p] = trip
			p:SetAttribute("Home", nil)
		end
		local function lost(player: Player)
			if player.Parent ~= Players or gone[player] ~= trip then
				return
			elseif out then
				player:Kick("Your crew has voted you out.")
			else
				gone[player] = nil
				notice:FireClient(player, "The way back to the lobby did not work. Please try again.")
			end
		end
		if Travel.go(list, record.lobby, { data = { out = out }, lost = lost }) then
			task.wait(STUCK_S)
		end
		for _, p in list do
			lost(p)
		end
	end

	-- Who the host is. If they leave, it is whoever has been there longest.
	local function lead()
		local host, first = board:GetAttribute("Host") or record.host, nil
		if not seen[host] and os.clock() - began < ARRIVE_S then
			board:SetAttribute("Host", host) -- still on the way
			return
		end
		for _, p in crew() do
			if p.UserId == host then
				board:SetAttribute("Host", host)
				return
			elseif seen[p.UserId] and (not first or order[p.UserId] < order[first.UserId]) then
				first = p
			end
		end
		if first then
			board:SetAttribute("Host", first.UserId)
			notice:FireClient(first, "You are the host now.")
		end
	end

	local vote = Vote.new(board, crew, function(player: Player)
		removed[player.UserId] = true
		notice:FireClient(player, "Your crew has voted you out. You go back to the lobby.")
		task.spawn(bring, { player }, true)
	end, function(words: string)
		for _, p in crew() do
			notice:FireClient(p, words)
		end
	end)

	--- Takes those along who want to go back. Whoever leaves in the middle of a shift goes at once, since the others stay.
	local function home()
		local list, all, now = {}, crew(), workspace:GetServerTimeNow()
		for _, p in all do
			if p:GetAttribute("Home") then
				table.insert(list, p)
			end
		end
		if #list == 0 then
			board:SetAttribute("Leaves", nil)
			return
		end
		local leaves = board:GetAttribute("Leaves") or now + GATHER_S
		board:SetAttribute("Leaves", leaves)
		if #list == #all or now >= leaves or board:GetAttribute("Shift") and not board:GetAttribute("Over") then
			board:SetAttribute("Leaves", nil)
			task.spawn(bring, list)
		end
	end

	local function arrive(player: Player)
		if removed[player.UserId] then
			task.spawn(bring, { player }, true)
			return
		end
		if not order[player.UserId] then
			count += 1
			order[player.UserId] = count
			for _, p in crew() do
				if p ~= player then
					notice:FireClient(p, `{player.DisplayName} has joined your crew.`)
				end
			end
		end
		seen[player.UserId] = true
		player:SetAttribute("Since", order[player.UserId])
		lead()
	end
	local ACTS = {
		remove = function(player: Player, v)
			vote:start(player, v)
		end,
		ballot = function(player: Player, v)
			vote:cast(player, v)
		end,
		home = function(player: Player, v)
			player:SetAttribute("Home", if v == true then true else nil)
			home()
		end,
		--- Only for the host: whether others can join this crew from the lobby.
		access = function(player: Player, v)
			if board:GetAttribute("Host") == player.UserId and (v == "open" or v == "locked") then
				board:SetAttribute("Access", v)
			end
		end,
	}
	act.OnServerEvent:Connect(function(player: Player, what, v)
		if ACTS[what] and not gone[player] then
			ACTS[what](player, v)
		end
	end)
	Players.PlayerAdded:Connect(arrive)
	for _, p in Players:GetPlayers() do
		arrive(p)
	end
	lead()
	Players.PlayerRemoving:Connect(function(player: Player)
		gone[player] = {}
		lead()
		vote:count()
		home()
		task.defer(function()
			gone[player] = nil
		end)
	end)
	task.spawn(function()
		while true do
			task.wait(0.5)
			lead()
			vote:count()
			home()
		end
	end)
	local alone = record.late and Players:GetPlayerByUserId(record.host)
	if alone then
		notice:FireClient(alone, "That crew has left in the meantime, so you have this tower to yourself. You can go back to the lobby at any time.")
	end
	return removed
end

return Crew
