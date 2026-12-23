--!nocheck
-- The server's part: the tower itself, who sits where, and what is kept for each player. What everyone works together is in Team.luau. A shift
-- that a player works alone runs on their own computer. Its score is not taken on trust: the server flies the shift again from the messages the
-- player sent, and keeps what comes out.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local ATC = ReplicatedStorage:WaitForChild("ATC")
local rt = require(ATC.Sim.rt)
local Places = require(ATC.Places)
local TowerModel = require(ATC.World.TowerModel)
local Best = require(script.Parent.Best)
local Check = require(script.Parent.Check)
local Crew = require(script.Parent.Crew)
local Kept = require(script.Parent.Kept)
local Offer = require(script.Parent.Offer)
local Points = require(script.Parent.Points)
local Record = require(script.Parent.Record)
local Running = require(script.Parent.Running)
local Team = require(script.Parent.Team)

local remotes = Instance.new("Folder")
remotes.Name = "Remotes"
local function remote(class: string, name: string)
	local r = Instance.new(class)
	r.Name = name
	r.Parent = remotes
	return r
end
local load, finished, taught, chosen, beside = remote("RemoteFunction", "Load"), remote("RemoteEvent", "Finished"), remote("RemoteEvent", "Taught"), remote("RemoteEvent", "Chosen"), remote("RemoteEvent", "Beside")
local career = remote("RemoteEvent", "Career")

-- The place may come with the tower in it, to be seen while editing. Where it does not, it is built now.
local tower = workspace:FindFirstChild("ControlTower")
if not tower then
	tower = TowerModel.build()
	tower.Parent = workspace
end

-- Chairs. Nobody sits down by bumping into one: they are offered. Where someone already sits, others can work standing behind them: in the
-- crew's shift they share the desk, and in a shift of their own nobody is in anybody's way, since everyone sees their own on the screens.
local seats, given = {}, {}
--- Someone works standing. Their own device keeps them behind the chair, and once it has said so, they are held there on the server too: otherwise
--- everyone else would still see them where they came from.
local function hold(player: Player, root: BasePart, seat: Seat)
	local desk, since = seat:GetAttribute("Position"), os.clock()
	while player:GetAttribute("Desk") ~= desk do
		if os.clock() - since > 30 or not player.Parent then
			return
		end
		task.wait(0.1)
	end
	root.CFrame, root.Anchored = TowerModel.behind(seat, player.UserId), true
	while player:GetAttribute("Desk") == desk and player.Parent do
		task.wait(0.1)
	end
	root.Anchored = false
end
local function take(player: Player, seat: Seat)
	local human = player.Character and player.Character:FindFirstChildOfClass("Humanoid")
	if not human or human.Health <= 0 or not human.RootPart then
		return
	end
	if seat.Occupant or given[seat] then
		beside:FireClient(player, seat)
		task.spawn(hold, player, human.RootPart, seat)
	else
		given[seat] = true -- it takes a moment until the chair knows who sits in it
		task.delay(1, function()
			given[seat] = nil
		end)
		seat:Sit(human)
	end
end
for _, seat in tower:GetDescendants() do
	if seat:IsA("Seat") and seat:GetAttribute("Position") then
		seats[seat:GetAttribute("Position")] = seat
		local prompt = seat:FindFirstChildOfClass("ProximityPrompt")
		prompt.Triggered:Connect(function(player)
			take(player, seat)
		end)
		seat:GetPropertyChangedSignal("Occupant"):Connect(function()
			prompt.ActionText = if seat.Occupant then "Work here, standing" else "Sit down"
		end)
	end
end

-- What is kept for each player, as long as they are here (see Kept.luau).
local kept: { [Player]: any } = {}
local function read(player: Player)
	if kept[player] then
		return kept[player]
	end
	local mine = { best = {}, done = {}, realistic = false }
	kept[player] = mine
	local got, known = Kept.read(player)
	if got then
		mine.best = got.best or {}
		mine.done = got.done or {}
		mine.realistic = got.realistic == true
	end
	mine.lost = not known -- it must not be written over then, and only lasts for this visit
	return mine
end
local function write(player: Player)
	local mine = kept[player]
	if not mine or mine.lost or not mine.changed then
		return
	end
	mine.changed = false
	local ok, err = Kept.write(player, function(old)
		local best = old.best or {}
		for k, v in mine.best do
			best[k] = math.max(best[k] or -math.huge, v)
		end
		return { best = best, done = mine.done, realistic = mine.realistic }
	end)
	if not ok then
		mine.changed = true
		warn(`Scores of {player.Name} could not be saved: {err}`)
	end
end

local function keep(player: Player, name: string, total: number)
	local mine = read(player)
	if total > (mine.best[name] or -math.huge) then
		mine.best[name], mine.changed = total, true
		write(player)
	end
end

--- Points for a player's career. best: their crew was the best at this shift in the last days.
local function earn(player: Player, points: number, best: boolean?)
	points = math.max(0, points)
	local all = if points > 0 then Points.add(player, points) else player:GetAttribute("Points") or 0
	if player.Parent then
		career:FireClient(player, points, all, best == true)
	end
end

load.OnServerInvoke = function(player)
	local mine = read(player)
	player:SetAttribute("Rules", if mine.realistic then "realistic" else "relaxed")
	return { best = mine.best, done = mine.done, realistic = mine.realistic }
end
taught.OnServerEvent:Connect(function(player, id)
	if id == "L1" or id == "L2" or id == "L3" then
		local mine = read(player)
		mine.done[id], mine.changed = true, true
	end
end)
chosen.OnServerEvent:Connect(function(player, realistic)
	if type(realistic) == "boolean" then
		local mine = read(player)
		if mine.realistic ~= realistic then
			mine.realistic, mine.changed = realistic, true
		end
		player:SetAttribute("Rules", if realistic then "realistic" else "relaxed")
	end
end)
Players.PlayerRemoving:Connect(function(player)
	write(player)
	kept[player] = nil
end)
task.spawn(function()
	while true do
		task.wait(90)
		for player in kept do
			write(player)
		end
	end
end)
game:BindToClose(function()
	for player in kept do
		task.spawn(write, player)
	end
	if not RunService:IsStudio() then
		task.wait(3)
	end
end)

-- The shift that everyone works together. A crew from the lobby has chosen it there, and its desks as well: whoever is ready to sit down is taken
-- to theirs, once. In the same way someone comes for a lesson, which their own device begins (ATC.Crew has it as Lesson, "cgk|L1"). Without a lobby
-- there is no record, and everyone picks and sits down as they like.
local arrived, record = remote("RemoteEvent", "Arrived"), Record.read()
local team = Team.new(remotes, function(people, shift)
	local total, names = shift.crew:get_total(), {}
	for _, v in people do
		task.spawn(keep, v.player, shift.key, total)
		table.insert(names, v.player.DisplayName)
	end
	local best = #people > 0 and Best.tell(Best.key(shift.place.id, shift.id, shift.realistic), total, names)
	for _, v in people do
		task.spawn(earn, v.player, shift.crew:points(v.desk), best)
	end
end, record)
if record then
	local removed = Crew.new(team.state, remotes, record)
	team.state:SetAttribute("Lesson", record.lesson and `{record.place}|{record.lesson}`)
	--- Where everyone is to work, by their numbers, until they are at work. Then, and for those who have no desk yet, it is true. And who has been
	--- taken there.
	local posts, taken = {}, {}
	for _, c in record.crew do
		posts[c.user] = c.desk or true
	end
	--- For someone who joins later the lobby holds a desk. This has to be known at once: their device may take longer than the desk is held.
	local function expect(player: Player)
		player:GetAttributeChangedSignal("Desk"):Connect(function()
			posts[player.UserId] = true
		end)
		if posts[player.UserId] == nil then
			local desk = not record.lesson and Running.held(record.server, player.UserId)
			posts[player.UserId] = posts[player.UserId] or desk or true
		end
	end
	Players.PlayerAdded:Connect(expect)
	for _, p in Players:GetPlayers() do
		task.spawn(expect, p)
	end
	Players.PlayerRemoving:Connect(function(player: Player)
		posts[player.UserId], taken[player.UserId] = nil, nil -- they may come back, to another desk
	end)
	arrived.OnServerEvent:Connect(function(player)
		while posts[player.UserId] == nil do
			task.wait()
		end
		local seat = seats[posts[player.UserId]]
		if seat and not taken[player.UserId] then
			taken[player.UserId] = true
			take(player, seat)
		end
	end)
	if not record.lesson then
		Offer.new(record.server, team.state, team.current, removed, posts)
	end
end
remotes.Parent = ATC

-- Checking the score of someone who has worked alone.
local queue = {}
finished.OnServerEvent:Connect(function(player, r)
	for _, q in queue do
		if q.player == player then
			return -- one at a time
		end
	end
	if type(r) ~= "table" or type(r.place) ~= "string" or type(r.id) ~= "string" or type(r.seed) ~= "number" or r.seed % 1 ~= 0 or math.abs(r.seed) > 1e6 or not Check.log(r.log) then
		return
	end
	local place = Places.find(r.place)
	local kind, _, lesson = Places.shift(place, r.id)
	if place.id == r.place and kind and not lesson then
		table.insert(queue, { player = player, place = place, r = r })
	end
end)

--- Flies it again. Whatever goes wrong in there only means that the score does not count.
local function fly(q)
	local made = Places.start(q.place, q.r.id, q.r.seed, q.r.realistic == true)
	local s, p, log = made.sim, 1, q.r.log
	while not s.over and s.ticks < 60000 do
		while log[p] and log[p].tick == s.ticks do
			s:command(log[p].callsign, log[p].instructions)
			p += 1
		end
		s:step()
		rt.breathe()
	end
	if s.over == "complete" then
		return s:get_total()
	end
	return nil
end
local job = nil
RunService.Heartbeat:Connect(function()
	if not job then
		local q = queue[1]
		if not q then
			return
		end
		job = { q = q, thread = coroutine.create(function()
			job.total = fly(q)
		end) }
	end
	local ok, done = pcall(rt.work, job.thread, 0.004)
	if ok and not done then
		return
	end
	local q, total = job.q, job.total
	job = nil
	table.remove(queue, 1)
	if ok and total and q.player.Parent then
		local name = `{q.place.id}-{q.r.id}-{if q.r.realistic == true then "realistic" else "relaxed"}`
		-- On one's own a shift counts once, with the best score: nobody else has seen it, and it could be sent again and again.
		local old = math.max(0, read(q.player).best[name] or 0)
		keep(q.player, name, total)
		if total > old then
			task.spawn(earn, q.player, total - old)
		end
	elseif not ok then
		warn(`A shift could not be checked: {done}`)
	end
end)
