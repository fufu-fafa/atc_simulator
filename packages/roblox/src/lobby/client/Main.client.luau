--!nocheck
-- Puts the lobby together on the player's side: the airport outside with a recorded shift, so that it is never empty, the signs and doors of the
-- crew rooms, the panel of the room that the player is in, Quick join, and the lessons for those who are new.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TeleportService = game:GetService("TeleportService")

local ATC = ReplicatedStorage:WaitForChild("ATC")
local rt = require(ATC:WaitForChild("Sim"):WaitForChild("rt"))
local here = script.Parent
local Ui = require(here:WaitForChild("Ui"))
local Notes = require(here:WaitForChild("Notes"))
local Game = require(here:WaitForChild("Game"))
local Traffic = require(here:WaitForChild("Traffic"))
local Sounds = require(here:WaitForChild("Sounds"))
local Crew = require(here:WaitForChild("Crew"))
local Rooms = require(here:WaitForChild("Rooms"))
local Doors = require(here:WaitForChild("Doors"))
local Signs = require(here:WaitForChild("Signs"))
local Panel = require(here:WaitForChild("Panel"))
local Chooser = require(here:WaitForChild("Chooser"))
local Quick = require(here:WaitForChild("Quick"))
local Tags = require(here:WaitForChild("Tags"))
local Welcome = require(here:WaitForChild("Welcome"))
local part = require(here:WaitForChild("Frames"))
local Places = require(ATC.Places)
local Sky = require(ATC.World.Sky)
local AirportModel = require(ATC.World.AirportModel)
local LobbyModel = require(ATC.World.LobbyModel)
local TowerModel = require(ATC.World.TowerModel)

local me = Players.LocalPlayer
local playerGui = me:WaitForChild("PlayerGui")
local remotes = ATC:WaitForChild("Remotes")
local terminal = workspace:WaitForChild("Terminal")
local function tell(what: string, v: any)
	remotes.Tell:FireServer(what, v)
end

local gui = Ui.make("ScreenGui", { Name = "Lobby", ResetOnSpawn = false, ZIndexBehavior = Enum.ZIndexBehavior.Sibling }, playerGui)
local notes = Notes.new(gui, "Opening the terminal…")
notes:cover("Opening the terminal…")
local sounds = Sounds.new()
me.CameraMaxZoomDistance = 24

-- The airport outside, always the same one, whichever the crews work at.
local place = Places.list[1]
local session = Game.new()
local traffic = Traffic.new(session)
local welcome = "Welcome. Press Quick join to work with others at once, or walk into a crew room with your friends and stand at the desk you want."
local function fly()
	local demo = require(ATC.Data[`{place.id}_demo`])
	session:start(place, demo.shift, demo.seed, { quiet = true, script = { log = demo.log, p = 1 }, upTo = 2600, ready = function()
		session:setSpeed(1)
		notes:cover(nil)
	end })
end
session.on = { finish = fly }
Sky.prepare()
local tower, airport
task.spawn(function()
	-- The place may come with both, to be seen while editing.
	tower = workspace:FindFirstChild("ControlTower")
	airport = AirportModel.saved()
	local job = coroutine.create(function()
		tower = tower or TowerModel.build(true)
		rt.breathe()
		airport = airport or AirportModel.build(place, LobbyModel.covers)
	end)
	while not rt.work(job, 0.02) do
		task.wait()
	end
	tower.Parent, airport.Parent = workspace, workspace
	local kind, data = Places.shift(place, require(ATC.Data[`{place.id}_demo`]).shift)
	local mood = Sky.moodOf(kind, data)
	Sky.set(mood, place.look.haze)
	AirportModel.light(airport, Sky.MOODS[mood].lamps, Sky.MOODS[mood].windows)
	fly()
	-- Teleport data comes through this device, so it is only good for something to say.
	local back = TeleportService:GetLocalPlayerTeleportData()
	notes:say(if type(back) == "table" and back.out then "Your crew has voted you out. You are back in the lobby." else welcome, 14)
end)

-- The crew rooms.
local signs, doors = Signs.new(terminal, playerGui), Doors.new(terminal)
Tags.new(playerGui)
local chooser
local panel = Panel.new(gui, { tell = tell, choose = function()
	chooser:show(true)
end })
chooser = Chooser.new(playerGui, tell)
local lessons = Welcome.new(playerGui, {
	start = function(id: string)
		remotes.Lesson:FireServer(id)
	end,
	later = function()
		notes:say(welcome, 14)
	end,
})
local quick = Quick.new(gui, function(desk: string?)
	remotes.Quick:FireServer(desk)
end)
-- What the crew has to decide stands at the top, below what is said there.
local column = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0), Size = UDim2.fromOffset(400, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1 }, gui)
Ui.list(column, 8).HorizontalAlignment = Enum.HorizontalAlignment.Center
notes.hint.TextSize = if Ui.compact then 15 else 17
local ballot = Crew.ballot(column, {
	board = function()
		return Rooms.board(Rooms.mine())
	end,
	members = function()
		return Rooms.crew(Rooms.mine())
	end,
	ballot = function(yes: boolean)
		tell("ballot", yes)
	end,
})
remotes:WaitForChild("Notice").OnClientEvent:Connect(function(words: string)
	if lessons.open then
		lessons:say(words)
	else
		notes:say(words, 6)
	end
	sounds:checkIn()
end)

-- One key each, so that nobody has to look for the button: one in a crew room, and one in the hall.
local function key(name: string, codes: { Enum.KeyCode }, press: () -> ()): InputContext
	local keys = Ui.make("InputContext", { Name = name, Priority = 2500, Sink = false, Enabled = false })
	local action = Ui.make("InputAction", { Name = name, Type = Enum.InputActionType.Bool }, keys)
	for _, k in codes do
		Ui.make("InputBinding", { KeyCode = k }, action)
	end
	action.Pressed:Connect(press)
	keys.Parent = ReplicatedStorage
	return keys
end
local readyKey = key("Ready", { Enum.KeyCode.R, Enum.KeyCode.ButtonX }, function()
	if Rooms.mine() and not chooser.open then
		panel:toggle()
	end
end)
local quickKey = key("Quick", { Enum.KeyCode.Q, Enum.KeyCode.ButtonY }, function()
	quick:go()
end)

-- Quick join takes the player to a desk, and whoever cannot stay in a room is put in front of its door. The server only says where to. At a desk the
-- picture turns as well, since they still look where they looked before.
remotes:WaitForChild("Take").OnClientEvent:Connect(function(to: CFrame, desk: boolean)
	local character = me.Character or me.CharacterAdded:Wait()
	if character:WaitForChild("HumanoidRootPart", 20) then
		character:PivotTo(to)
		if desk then
			workspace.CurrentCamera.CFrame = CFrame.lookAt(to.Position - to.LookVector * 11 + Vector3.new(0, 5, 0), to.Position + Vector3.new(0, 1.5, 0))
		end
	end
end)

-- What happens in every frame.
part("Shift", function(dt)
	session:update(dt, if session.loading then 0.016 else 0.006)
end)
part("Traffic", function(dt)
	traffic:draw(dt)
end)
part("Trains", function()
	if airport and airport.Parent then
		AirportModel.move(place, airport, workspace:GetServerTimeNow())
	end
end)
local rooms, rest, was = Rooms.all(), 1, nil
part("Rooms", function(dt)
	rest += dt
	if rest < 0.1 then
		return
	end
	rest = 0
	rooms = Rooms.all()
	local room = rooms[Rooms.mine()]
	readyKey.Enabled, quickKey.Enabled = room ~= nil, room == nil
	panel:update(room)
	-- Beside the panel there is less room for what stands at the top.
	local free = gui.AbsoluteSize.X - (if room then panel.box.AbsoluteSize.X + 12 else 0)
	Ui.set(notes.hint, { Position = UDim2.fromOffset(free / 2, 12), Size = UDim2.fromOffset(math.min(560, free - 24), 58) })
	Ui.set(column, { Position = UDim2.fromOffset(free / 2, 78) })
	chooser:update()
	local open = lessons.open
	lessons:update(not notes.covered, room ~= nil)
	if lessons.open and not open then
		notes:say(nil) -- one thing at a time
	end
	quick:update(room == nil and not notes.covered and not lessons.open)
	ballot()
	if room and was and room.n == was.n and #room.crew > #was.crew then
		sounds:checkIn() -- someone has come in
	elseif room and not was then
		if notes.hint.Text == welcome then
			notes:say(nil)
		end
	end
	was = room
end)
part("Doors", function(dt)
	doors:update(dt, rooms)
end)
part("Signs", function(dt)
	signs:update(dt, rooms)
end)
local rotor, angle = nil, 0
part("Rotor", function(dt)
	if tower and tower.Parent then
		rotor = rotor or { model = tower:FindFirstChild("Rotor", true), hub = tower:FindFirstChild("Rotor", true):GetPivot() }
		angle = (angle + dt * 90) % 360
		rotor.model:PivotTo(rotor.hub * CFrame.Angles(0, math.rad(angle), 0))
	end
end)
