--!nocheck
-- Puts everything together on the player's side: the airport outside, the three screens, the traffic and the shift that is being played.
-- That is the one everyone in the tower works together (Team.luau), or one of the player's own (Game.luau). While there is neither, a recorded
-- shift runs, so that the airport is never empty.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TextChatService = game:GetService("TextChatService")
local UserInputService = game:GetService("UserInputService")

local ATC = ReplicatedStorage:WaitForChild("ATC")
local rt = require(ATC:WaitForChild("Sim"):WaitForChild("rt"))
local here = script.Parent
local Ui = require(here:WaitForChild("Ui"))
local Walk = require(here:WaitForChild("Walk"))
local Game = require(here:WaitForChild("Game"))
local Team = require(here:WaitForChild("Team"))
local Console = require(here:WaitForChild("Console"))
local Traffic = require(here:WaitForChild("Traffic"))
local Boards = require(here:WaitForChild("Boards"))
local CrewBar = require(here:WaitForChild("CrewBar"))
local Sounds = require(here:WaitForChild("Sounds"))
local Menu = require(here:WaitForChild("Menu"))
local Tags = require(here:WaitForChild("Tags"))
local part = require(here:WaitForChild("Frames"))
local Places = require(ATC.Places)
local Ranks = require(ATC.Ranks)
local Sky = require(ATC.World.Sky)
local Words = require(ATC.Words)
local AirportModel = require(ATC.World.AirportModel)
local TowerModel = require(ATC.World.TowerModel)

local remotes = ATC:WaitForChild("Remotes")
local playerGui = Players.LocalPlayer:WaitForChild("PlayerGui")
local tower = workspace:WaitForChild("ControlTower")

local session, team = Game.new(), Team.new(ATC:WaitForChild("Crew"), remotes)
--- What this player looks at: "team", "own", or "rest" for the recorded traffic.
local mode = "rest"
local consoles, walk = {}, nil
local seated: string? = nil
--- The shift that counts at a desk: the crew's as seen from there, or the player's own. Without a desk, the one the player is at.
local function current(desk: string?)
	return if mode == "team" then team.posts[desk or seated or "radar"] else session
end
--- The same as something to hold on to: whoever has this always sees the shift that counts now.
local function view(desk: string?)
	return setmetatable({}, {
		__index = function(_, k)
			return current(desk)[k]
		end,
		__newindex = function(_, k, v)
			current(desk)[k] = v
		end,
	})
end
local here_ = view() -- wherever the player is
local sounds = Sounds.new()
local traffic = Traffic.new(here_)
local state = { place = Places.list[1], realistic = false, best = {}, done = {}, team = team }

-- What was saved: best scores, finished lessons, and the rules chosen last.
task.spawn(function()
	local ok, saved = pcall(function()
		return remotes.Load:InvokeServer()
	end)
	if ok and type(saved) == "table" then
		state.best, state.done = saved.best or {}, saved.done or {}
		state.realistic = saved.realistic == true
		if seated then
			consoles[seated]:refresh()
		end
	end
end)

Sky.prepare()
-- The airport outside. The first one may be part of the place; another one is built when it is needed. Only this one and the one before are kept: all of
-- them together would be too much for a phone.
local built = {}
local first = AirportModel.saved()
if first then
	built[first:GetAttribute("Place")] = first
end
local shown = first and first:GetAttribute("Place")
local journey = 0
local function scenery(place, done: () -> ())
	journey += 1
	local mine = journey
	if shown == place.id then
		done()
		return
	end
	walk:cover(`Travelling to {place.airport.data.city}…`)
	task.spawn(function()
		if not built[place.id] then
			local model
			local job = coroutine.create(function()
				model = AirportModel.build(place)
			end)
			while not rt.work(job, 0.02) do
				task.wait()
			end
			built[place.id] = model
		end
		if journey ~= mine then
			return -- off to somewhere else in the meantime
		end
		if shown and built[shown] then
			built[shown].Parent = nil
		end
		traffic:clear()
		for id, model in built do
			if id ~= place.id and id ~= shown then
				model:Destroy()
				built[id] = nil
			end
		end
		shown = place.id
		built[place.id].Parent = workspace
		task.wait()
		done()
	end)
end
local function mood(place, kind: string, data)
	local name = Sky.moodOf(kind, data)
	Sky.set(name, place.look.haze, 2.5)
	AirportModel.light(built[place.id], Sky.MOODS[name].lamps, Sky.MOODS[name].windows)
end

--- Traffic for the view, played from a recording.
local function background()
	mode = "rest"
	local place = state.place
	local demo = require(ATC.Data[`{place.id}_demo`])
	scenery(place, function()
		session:start(place, demo.shift, demo.seed, { quiet = true, script = { log = demo.log, p = 1 }, upTo = 2600, ready = function()
			session:setSpeed(1)
			walk:cover(nil)
		end })
		local kind, data = Places.shift(place, demo.shift)
		mood(place, kind, data)
	end)
end
--- To the shift that the others work. Whoever sits at a desk works there from now on.
local function join()
	local now = team:now()
	if not now then
		return
	end
	if mode == "own" then
		team:tell("solo", false)
	end
	mode, state.place = "team", now.place
	session.job, session.after, session.sim, session.loading = nil, nil, nil, nil
	scenery(now.place, function()
		mood(now.place, "radar", (Places.crewed(now.place, now.id)))
		if team.serial == now.serial and (team.crew or team.loading) then
			for _, c in consoles do
				c:load()
			end
			walk:cover(nil)
		else
			team:begin()
		end
	end)
	if seated then
		consoles[seated].menuOpen = false
		consoles[seated]:arrange()
	end
end
--- The player has no shift of their own any more: back to the others, if they work.
local function rest()
	if mode == "own" then
		team:tell("solo", false)
	end
	if team:now() then
		join()
	else
		background()
	end
end
--- A shift of the player's own.
local function begin(place, id: string, seed: number)
	if mode ~= "own" then
		team:tell("solo", true)
	end
	mode, state.place = "own", place
	local kind, data, lesson = Places.shift(place, id)
	scenery(place, function()
		session:start(place, id, seed, { realistic = state.realistic, ready = function()
			if not lesson then
				session:setSpeed(2)
			end
			walk:cover(nil)
		end })
		mood(place, kind, data)
	end)
end

--- Is this total better than any before? Keeps it if so.
local function best(key: string, s): string?
	if s.over ~= "complete" then
		return nil
	end
	local old, total = state.best[key], s:get_total()
	if old and total <= old then
		return nil
	end
	state.best[key] = total
	return if old then "best" else "first"
end

local warned = {}
local function screens_(what: string)
	for _, c in consoles do
		c[what](c)
	end
end
session.on = {
	loading = function()
		warned = {}
		state.career = nil
		screens_("arrange") -- a summary makes room for the replay, or for the next shift
	end,
	start = function()
		screens_("load")
	end,
	finish = function()
		if session.quiet then
			background()
			return
		end
		-- The server flies the shift again from its messages before it believes a score.
		local s = session.sim
		if s.over == "complete" and session.sent ~= s then
			session.sent = s
			remotes.Finished:FireServer({ place = session.place.id, id = session.data.id, seed = session.seed, realistic = session.realistic, log = s.playerLog, total = s:get_total() })
		end
		local record = if session.scored == s then nil else best(Menu.key(session.place, session.data.id, session.realistic), s)
		session.scored = s
		consoles[session.kind]:showSummary(record)
	end,
	replay = function()
		if seated then
			local map, g = consoles[seated].map, current()
			if g.replay and not g.replay.reached then
				map:home()
				map.watch, map.whole = true, false
			end
			consoles[seated]:showFollow()
		end
	end,
	said = function()
		sounds:sent()
	end,
	taught = function(id: string)
		if not state.done[id] then
			state.done[id] = true
			remotes.Taught:FireServer(id)
		end
	end,
}
team.on = {
	loading = session.on.loading,
	replay = session.on.replay,
	said = session.on.said,
	slowed = function(from: number, to: number)
		if seated then
			consoles[seated]:hear("", `This device cannot keep up with {from}×, so it has asked for {to}×.`)
		end
	end,
	start = function()
		if mode == "team" then
			screens_("load")
			walk:cover(nil)
		end
	end,
	finish = function()
		if mode ~= "team" then
			return
		end
		local c, record = team.crew, nil
		if team.scored ~= c then
			team.scored = c
			if seated then
				record = best(Menu.key(team.place, "crew" .. team.id, team.realistic), { over = c.over, get_total = function()
					return c:get_total()
				end })
			end
		end
		-- On all three screens, also at a desk that ran by itself or that someone has left.
		for _, v in consoles do
			v:showSummary(record)
		end
		if not seated then
			walk:say(`{team.data.name} is over: {Ui.number(c:get_total())} points together. The screens show how it went. Sit down to pick the next one.`, 12)
		end
	end,
}
local function usual()
	if seated and seated ~= "radar" then
		consoles[seated].desk:usual()
	end
end
session.usual, team.usual = usual, usual
session.routeDone = function(): boolean
	return seated == "ground" and consoles.ground.desk:complete()
end

-- The desks.
local screens = {}
for _, p in tower:GetDescendants() do
	if p:IsA("BasePart") and p.Name == "Screen" then
		screens[p:GetAttribute("Position")] = p
	end
end
if Ui.compact then
	-- On a phone the big screens are as wide as the phone, for this player only. The small ones beside them make room.
	for _, screen in screens do
		local wide = screen.Size.Y * Ui.W / Ui.H
		for _, p in screen.Parent:GetChildren() do
			if p.Name == "Case" and p.Size.X > 6 then
				p.Size = Vector3.new(wide + 0.42, p.Size.Y, p.Size.Z)
			elseif p.Name == "Case" or p.Name == "Side" or p.Name == "Foot" and p.Size.X < 1 then
				p.Transparency, p.CanCollide, p.CanQuery = 1, false, false
			end
		end
		screen.Size = Vector3.new(wide, screen.Size.Y, screen.Size.Z)
	end
end
walk = Walk.new(screens, {
	sit = function(kind)
		seated = kind
		team:tell("desk", kind)
		consoles[kind]:seat(true)
		if mode == "team" and not team.crew then
			-- The shift that the others work is still on its way to this device, so there is nothing to pick.
			consoles[kind].menuOpen = false
			consoles[kind]:arrange()
		end
	end,
	stand = function()
		local was = seated
		seated = nil
		if was then
			team:tell("desk", nil)
			consoles[was]:seat(false)
			if mode == "own" and session.replay then
				session:endReplay()
			elseif mode == "own" and session.sim and session.sim.over and not consoles[session.kind].summary then
				rest() -- a lesson that has ended has no summary to leave on the screen
			elseif mode == "team" and team.replay then
				team:endReplay()
			end
		end
	end,
	speed = function(v)
		current():setSpeed(v)
	end,
	names = function()
		traffic.labels = not traffic.labels
		walk.namesButton:style(if traffic.labels then "on" else "plain")
	end,
	pause = function()
		if seated and consoles[seated]:mine() and not consoles[seated].menuOpen then
			local g = current()
			if g:allows(0) then
				g:setSpeed(if g.speed > 0 then 0 else 2)
			else
				g.no = "Nobody can stop the time while others are at work."
			end
		end
	end,
	send = function()
		if seated and consoles[seated]:mine() and not consoles[seated].menuOpen then
			current():send()
		end
	end,
	clear = function()
		if seated and not consoles[seated].menuOpen then
			consoles[seated]:clearDraft()
		end
	end,
})
walk:listen()
remotes:WaitForChild("Beside").OnClientEvent:Connect(function(seat)
	walk:beside(seat)
end)
walk.namesButton:style("on")
walk:cover("Climbing the tower…")

-- A crew that comes from the lobby has a host. Without a lobby there is none, and none of this.
local crewed = team.board:GetAttribute("Host") ~= nil
local crewBar = crewed and CrewBar.new(team.board, remotes:WaitForChild("Crew"))

-- The screens hang in the PlayerGui itself. Roblox empties the folders in there when a player starts again, and nobody would build them anew.
for _, d in TowerModel.DESKS do
	consoles[d.id] = Console.new(screens[d.id], d.id, d.color, view(d.id), playerGui, {
		state = function()
			return state
		end,
		start = begin,
		pick = function(place, id)
			if id and mode == "own" then
				-- To work together one has to be free for it.
				rest()
				consoles[seated]:openMenu()
			end
			team:tell("pick", if id then `{place.id}|{id}` else nil)
		end,
		join = join,
		word = function(n, id)
			team:tell("word", { n = n, id = id })
		end,
		home = crewed and function()
			crewBar:home(true)
		end,
		quit = rest,
		leave = function()
			walk:stand()
		end,
		look = function()
			walk:look(true)
		end,
		sound = function()
			local mode = sounds:next()
			for _, c in consoles do
				c.soundButton:text(if mode == "on" then "Sound on" elseif mode == "voices" then "+ Voices" else "Sound off")
			end
		end,
		browse = function(place)
			state.place = place
			if mode == "rest" or mode == "own" and session.sim and session.sim.over then
				rest()
			end
		end,
		rules = function(realistic: boolean)
			state.realistic = realistic
			remotes.Chosen:FireServer(realistic)
		end,
		idle = function(kind: string): string
			local name = Team.NAMES[kind]
			if mode == "own" then
				if session.sim and session.sim.over then
					return `Sit down to work at {name}`
				end
				return if kind == session.kind then "Your shift goes on. Sit down again" else "Automatic. Follows your shift"
			end
			local names = Team.who(kind)
			if #names > 0 then
				return `{table.concat(names, " and ")} {if #names > 1 then "work" else "works"} at {name}. Come and help`
			elseif mode == "team" then
				return if team.crew and team.crew.over then "Sit down to pick the next shift" else `{name} runs by itself. Sit down to take over`
			end
			return `Sit down to work at {name}`
		end,
	})
end
local boards = Boards.new(tower, view, playerGui)
Tags.new(playerGui)
sounds:set("on")

-- Typing goes to the line at the desk, whatever key it starts with.
local LETTERS = {}
for _, k in Enum.KeyCode:GetEnumItems() do
	local digit = table.find({ "Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine" }, k.Name)
	if #k.Name == 1 or digit then
		LETTERS[k] = if digit then tostring(digit - 1) else k.Name
	end
end
UserInputService.InputBegan:Connect(function(input, used)
	local c = seated and consoles[seated]
	if not c or walk.view ~= "screen" or not c:mine() or c.menuOpen then
		return
	end
	if c.lineBox:IsFocused() then
		if input.KeyCode == Enum.KeyCode.Up then
			c:history(-1)
		elseif input.KeyCode == Enum.KeyCode.Down then
			c:history(1)
		end
	elseif not used and LETTERS[input.KeyCode] then
		local before = c.lineBox.Text
		c.lineBox:CaptureFocus()
		-- The key that opens the line mostly ends up in it as well. Where it does not, it is put there.
		task.delay(0.05, function()
			if c.lineBox:IsFocused() and c.lineBox.Text == before then
				c.lineBox.Text = before .. LETTERS[input.KeyCode]
				c.lineBox.CursorPosition = #c.lineBox.Text + 1
			end
		end)
	end
end)

--- What has been said since the last time: a tone when someone calls, voices, warnings.
local ASKS = { "request to cross", "ready to taxi", "miles ahead, request" }
local heard, written = nil, 0
local function listen()
	local g = current()
	local s = g.sim
	if g.quiet or not s then
		return
	end
	local log, radio = s.log, g.place.airport.data.radio
	if log ~= heard then -- another frequency: what was said there before is no news
		heard, written, warned = log, #log, {}
	end
	while written < #log do
		written += 1
		local l = log[written]
		local calls = false
		for _, name in radio do
			calls = calls or rt.str.startsWith(l.text, name)
		end
		for _, a in ASKS do
			calls = calls or string.find(l.text, a, 1, true) ~= nil
		end
		if g.team and not seated then
			continue -- those who only walk around hear nothing of it
		end
		if calls then
			sounds:checkIn()
		end
		if l.from == "pilot" then
			if rt.str.startsWith(l.text, "Storm just ahead") then
				sounds:amber()
			end
			if l.callsign and g.speed <= 4 then
				sounds:say(l.callsign, l.text)
			end
		elseif l.from == "alert" and g.kind ~= "radar" then
			sounds:red()
		end
	end
	if g.kind == "radar" and (seated or not g.team) then
		local now, red, amber = {}, false, false
		for _, a in s.alerts do
			local key = `{a.level} {a.a} {a.b}`
			now[key] = true
			if not warned[key] then
				if a.level == "red" then
					red = true
				else
					amber = true
				end
			end
		end
		warned = now
		if red then
			sounds:red()
		elseif amber then
			sounds:amber()
		end
	end
end

-- What happens in every frame.
local failures = 0
part("Shift", function(dt)
	if mode == "team" then
		team:update(dt, if team.loading then 0.016 else 0.006)
	else
		session:update(dt, if session.loading then 0.016 else 0.006)
	end
end, function()
	-- A simulation that stopped halfway through a step cannot go on. The crew's is worked out again from what was said; after a shift of
	-- one's own it is back to the menu, with other traffic outside.
	failures += 1
	if mode == "team" then
		team:stop()
		if failures < 4 then
			join()
			return
		end
	end
	session.job, session.after, session.loading, session.sim, session.coach, session.replay = nil, nil, nil, nil, nil, nil
	if failures < 4 then
		background()
	end
	if seated then
		consoles[seated]:openMenu()
	end
end)
part("Traffic", function(dt)
	traffic:draw(dt)
end)
part("Trains", function()
	if shown and built[shown] then
		AirportModel.move(Places.find(shown), built[shown], workspace:GetServerTimeNow())
	end
end)
part("Radio", function()
	if not current():busy() then
		listen()
	end
end)
for kind, c in consoles do
	part(`Screen {kind}`, function(dt)
		if seated then
			if kind == seated and walk.view == "screen" then
				c:draw(dt, true)
			end
		else
			c:draw(dt, (workspace.CurrentCamera.CFrame.Position - screens[kind].Position).Magnitude < 90)
		end
	end)
end
part("Boards", function(dt)
	boards:draw(dt)
end)
part("View", function(dt)
	walk:update(dt, here_)
end)
if crewed then
	part("Crew", function(dt)
		crewBar:update(dt)
	end)
	remotes:WaitForChild("Notice").OnClientEvent:Connect(function(words: string)
		if seated then
			consoles[seated]:hear("", words)
		else
			walk:say(words, 8)
		end
		sounds:checkIn()
	end)
end
local rotor = tower:FindFirstChild("Rotor", true)
if rotor then
	local hub, turn = rotor:GetPivot(), 0
	part("Rotor", function(dt)
		turn = (turn + dt * 90) % 360
		rotor:PivotTo(hub * CFrame.Angles(0, math.rad(turn), 0))
	end)
end

-- What a finished shift has brought: points for the player's career, and perhaps a new rank.
remotes:WaitForChild("Career").OnClientEvent:Connect(function(points: number, all: number, best: boolean)
	local rank, next_ = Ranks.of(all)
	local new = rank ~= Ranks.of(all - points)
	local words = {}
	if best then
		table.insert(words, "The best crew at this shift in seven days!")
	end
	if points > 0 then
		table.insert(words, `{Ui.number(points)} points for your career, {Ui.number(all)} in all.`)
		table.insert(words, if new then `You are a {rank.name} now!` elseif next_ then `{Ui.number(next_.from - all)} more to {next_.name}.` else nil)
	end
	if #words == 0 then
		return
	end
	state.career = { words = table.concat(words, " "), color = if best or new then rank.color else Ui.C.soft }
	screens_("showCareer")
	if not seated then
		task.delay(8, function() -- after how the shift went
			walk:say(state.career and state.career.words, 9)
		end)
	end
end)

-- What the server and the others do.
local function crewChanged()
	local now = team:now()
	-- Whoever has got up after a shift of their own is free for that of the others.
	if now and (mode ~= "own" or not seated and session.sim and session.sim.over) then
		join()
	elseif now then
		local words = `The others begin {Places.crewed(now.place, now.id).name}. You can join them from the menu.`
		walk:say(words, 8)
		if seated then
			consoles[seated]:hear("", words)
		end
	elseif mode == "team" then
		team:stop()
		background()
		if seated then
			consoles[seated]:openMenu()
		end
	end
	if seated then
		consoles[seated]:refresh()
	end
end
team.board:GetAttributeChangedSignal("Shift"):Connect(crewChanged)
for _, name in { "Next", "Over" } do
	team.board:GetAttributeChangedSignal(name):Connect(function()
		if seated then
			consoles[seated]:refresh()
		end
	end)
end
local function meet(p: Player)
	for _, name in { "Desk", "Solo", "Away" } do
		p:GetAttributeChangedSignal(name):Connect(function()
			if seated then
				consoles[seated]:refresh()
			end
		end)
	end
	p:GetAttributeChangedSignal("Pick"):Connect(function()
		local pick = p:GetAttribute("Pick")
		if seated then
			consoles[seated]:refresh()
		elseif pick and p ~= Players.LocalPlayer then
			local v = string.split(pick, "|")
			local place = Places.find(v[1])
			walk:say(`{p.DisplayName} has picked {Places.crewed(place, v[2]).name} at {place.airport.data.city}. Sit down at a desk to work together.`, 8)
		end
	end)
end
for _, p in Players:GetPlayers() do
	meet(p)
end
Players.PlayerAdded:Connect(meet)
Players.PlayerRemoving:Connect(function()
	task.defer(function()
		if seated then
			consoles[seated]:refresh()
		end
	end)
end)
-- What the others say: over the intercom, or in the chat, which is folded away while someone looks at a screen.
local COLORS = {}
for _, d in TowerModel.DESKS do
	COLORS[d.id] = d.color
end
remotes:WaitForChild("Word").OnClientEvent:Connect(function(who: Player, desk: string, n: number, id: string?)
	local words = Words.say(desk, n, id)
	if words and who and seated and mode == "team" then
		consoles[seated]:hear(`{Team.NAMES[desk]}, {if who == Players.LocalPlayer then "you" else who.DisplayName}`, words, COLORS[desk])
		if who ~= Players.LocalPlayer then
			sounds:checkIn()
		end
	end
end)
TextChatService.MessageReceived:Connect(function(message: TextChatMessage)
	local from = message.TextSource
	if from and seated and from.UserId ~= Players.LocalPlayer.UserId then
		local who = Players:GetPlayerByUserId(from.UserId)
		consoles[seated]:hear(if who then who.DisplayName else from.Name, message.Text)
	end
end)
-- A sign of life now and then, or the desk runs by itself.
local alive = 0
UserInputService.InputBegan:Connect(function()
	if seated and os.clock() - alive > 30 then
		alive = os.clock()
		team:tell("here")
	end
end)
task.spawn(function()
	while true do
		team:roll()
		task.wait(1)
	end
end)

local lesson = string.split(team.board:GetAttribute("Lesson") or "", "|")
if team:now() then
	join()
elseif lesson[2] then
	begin(Places.find(lesson[1]), lesson[2], 1) -- this is what they have come for
else
	background()
end
if crewed then
	-- In the lobby they have claimed a desk. The server takes them there, once there is someone to take.
	task.spawn(function()
		while not walk.human do
			task.wait()
		end
		remotes.Arrived:FireServer()
	end)
end
task.delay(3, function()
	if not seated and mode ~= "own" then
		walk:say(if team:now() and not team.board:GetAttribute("Over") then "Welcome to the tower. The others are at work: sit down at a desk to help them, or take one that runs by itself. The door behind you leads to the balcony." else "Welcome to the tower. Sit down at a desk and pick a shift: whoever sits at the other desks works it with you. The door behind you leads to the balcony.", 14)
	end
end)
