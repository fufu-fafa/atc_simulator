--!nocheck
-- Walking around the tower, sitting down at a desk, and looking out of the window. In the chair the camera moves up to the screen until it
-- fills the view; from there the player can look outside and back without leaving the shift.

local Players = game:GetService("Players")
local UserInputService = game:GetService("UserInputService")
local GuiService = game:GetService("GuiService")
local ProximityPromptService = game:GetService("ProximityPromptService")
local StarterGui = game:GetService("StarterGui")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local TowerModel = require(ATC.World.TowerModel)
local Ui = require(script.Parent.Ui)

local C = Ui.C
local player = Players.LocalPlayer
local Walk = {}
Walk.__index = Walk

-- In front of the screen the camera is so near that not even the player's own hands are before it. The picture is flat, so the wide angle
-- does not bend it.
local WIDE, NARROW, SCREEN_FOV = 70, 15, 90

--- screens: the screen part of each position. on: sit(kind), stand(), speed(v), names(), pause(), send(), clear().
function Walk.new(screens, on)
	local self = setmetatable({ screens = screens, on = on, seat = nil, view = "walk", from = nil, t = 1, yaw = 0, pitch = 0, fov = WIDE, zoomed = false }, Walk)
	local function watch(character: Model)
		local human = character:WaitForChild("Humanoid")
		self.human = human
		if self.seat then -- the old character is gone, chair and all
			self.seat = nil
			self:stood()
		end
		human.Seated:Connect(function(active, seat)
			local kind = active and seat and seat:GetAttribute("Position")
			if kind then
				self:sit(kind, seat)
			elseif self.seat then
				self:stood()
			end
		end)
	end
	-- The room is small: from further away one would only see its roof.
	player.CameraMaxZoomDistance = 16
	player.CharacterAdded:Connect(watch)
	if player.Character then
		task.spawn(watch, player.Character)
	end
	self:keys()
	self:hud()
	return self
end

-- Keys. A context of its own takes them before the character does, so that Space pauses and does not jump off the chair.
function Walk:keys()
	local folder = Instance.new("Folder")
	folder.Name = "Inputs"
	local function context(name: string, priority: number, sink: boolean)
		local c = Instance.new("InputContext")
		c.Name, c.Priority, c.Sink = name, priority, sink
		c.Parent = folder
		return c
	end
	local function action(c, name: string, keys: { Enum.KeyCode }, run: () -> ())
		local a = Instance.new("InputAction")
		a.Name, a.Type = name, Enum.InputActionType.Bool
		for _, k in keys do
			local b = Instance.new("InputBinding")
			b.KeyCode = k
			b.Parent = a
		end
		a.Pressed:Connect(run)
		a.Parent = c
		return a
	end
	local K = Enum.KeyCode
	self.deskKeys = context("Desk", 3000, true)
	action(self.deskKeys, "Pause", { K.Space, K.ButtonX }, function()
		self.on.pause()
	end)
	action(self.deskKeys, "Send", { K.Return, K.KeypadEnter }, function()
		self.on.send()
	end)
	action(self.deskKeys, "Clear", { K.Backspace, K.Delete }, function()
		self.on.clear()
	end)
	action(self.deskKeys, "Look", { K.Tab, K.ButtonY }, function()
		self:look(self.view == "screen")
	end)
	action(self.deskKeys, "Stand", { K.ButtonB }, function()
		self:stand()
	end)
	self.deskKeys.Enabled = false
	self.roomKeys = context("Room", 2500, false)
	action(self.roomKeys, "Binoculars", { K.C, K.ButtonL1 }, function()
		self.zoomed = not self.zoomed
	end)
	action(self.roomKeys, "Names", { K.L, K.ButtonR1 }, function()
		self.on.names()
	end)
	folder.Parent = ReplicatedStorage
end

-- What lies over the picture while the player is not in front of a screen.
function Walk:hud()
	local gui = Ui.make("ScreenGui", { Name = "TowerHud", ResetOnSpawn = false, ZIndexBehavior = Enum.ZIndexBehavior.Sibling, IgnoreGuiInset = false }, player:WaitForChild("PlayerGui"))
	self.gui = gui
	local bar = Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 1), Position = UDim2.new(0.5, 0, 1, -14), Size = UDim2.fromOffset(620, 58), BackgroundColor3 = C.paper, BackgroundTransparency = 0.08, Visible = false }, gui)
	Ui.corner(bar, 10)
	Ui.stroke(bar, C.line)
	self.bar = bar
	self.barTitle = Ui.label(bar, 16, 7, 290, 24, { TextSize = 17, FontFace = Ui.bold, TextTruncate = Enum.TextTruncate.AtEnd })
	self.barText = Ui.label(bar, 16, 30, 290, 20, { TextSize = 14, TextColor3 = C.soft, TextTruncate = Enum.TextTruncate.AtEnd })
	self.barSpeeds = {}
	for i, v in { 0, 1, 2, 4 } do
		self.barSpeeds[v] = Ui.button(bar, if v == 0 then "Pause" else `{v}×`, { Position = UDim2.fromOffset(if i == 1 then 312 else 382 + (i - 2) * 48, 10), Size = UDim2.fromOffset(if i == 1 then 66 else 44, 38) }, function()
			self.on.speed(v)
		end)
	end
	self.backToScreen = Ui.button(bar, "Back", { Position = UDim2.fromOffset(530, 10), Size = UDim2.fromOffset(76, 38) }, function()
		self:look(false)
	end)
	self.backToScreen:style("main")
	local tools = Ui.make("Frame", { AnchorPoint = Vector2.new(1, 1), Position = UDim2.new(1, -14, 1, -14), Size = UDim2.fromOffset(292, 44), BackgroundTransparency = 1 }, gui)
	self.tools = tools
	self.zoomButton = Ui.button(tools, "Binoculars  C", { Size = UDim2.fromOffset(148, 44) }, function()
		self.zoomed = not self.zoomed
	end)
	self.namesButton = Ui.button(tools, "Names  L", { Position = UDim2.fromOffset(156, 0), Size = UDim2.fromOffset(136, 44) }, function()
		self.on.names()
	end)
	local hint = Ui.make("TextLabel", { AnchorPoint = Vector2.new(0.5, 0), Position = UDim2.new(0.5, 0, 0, 12), Size = UDim2.fromOffset(560, 58), BackgroundColor3 = C.paper, BackgroundTransparency = 0.12, TextSize = 17, TextWrapped = true, TextXAlignment = Enum.TextXAlignment.Center, Visible = false }, gui)
	Ui.corner(hint, 10)
	self.hint = hint
	local function keys()
		local typed = UserInputService.PreferredInput == Enum.PreferredInput.KeyboardAndMouse
		self.zoomButton:text(if typed then "Binoculars  C" else "Binoculars")
		self.namesButton:text(if typed then "Names  L" else "Names")
	end
	UserInputService:GetPropertyChangedSignal("PreferredInput"):Connect(keys)
	keys()
	local fade = Ui.make("Frame", { Size = UDim2.new(1, 0, 1, 80), Position = UDim2.fromOffset(0, -80), BackgroundColor3 = Color3.fromRGB(8, 14, 18), ZIndex = 50, Active = true }, gui)
	self.fade = fade
	self.fadeText = Ui.make("TextLabel", { Size = UDim2.fromScale(1, 1), TextXAlignment = Enum.TextXAlignment.Center, TextSize = 26, FontFace = Ui.bold, Text = "Climbing the tower…", ZIndex = 51 }, fade)
end
function Walk:say(words: string?, seconds: number?)
	self.hint.Visible = words ~= nil
	if words then
		self.hint.Text = words
		local mine = {}
		self.saying = mine
		if seconds then
			task.delay(seconds, function()
				if self.saying == mine then
					self.hint.Visible = false
				end
			end)
		end
	end
end
--- Covers the view while something large is being built.
function Walk:cover(words: string?)
	if words then
		self.fadeText.Text = words
		self.fade.Visible = true
		self.fade.BackgroundTransparency, self.fadeText.TextTransparency = 0, 0
		self.covered = true
	elseif self.covered then
		self.covered = false
		task.spawn(function()
			for i = 1, 24 do
				if self.covered then
					return
				end
				self.fade.BackgroundTransparency, self.fadeText.TextTransparency = i / 24, i / 24
				task.wait()
			end
			self.fade.Visible = false
		end)
	end
end

-- Sitting.
function Walk:sit(kind: string, seat: Seat)
	self.seat, self.kind = seat, kind
	self:go("screen")
	self.human:SetStateEnabled(Enum.HumanoidStateType.Jumping, false)
	self.deskKeys.Enabled = true
	self:say(nil)
	self.on.sit(kind)
end
--- Someone else has the chair: work at the same desk, on the spot behind it.
function Walk:beside(seat: Seat)
	local root = self.human and self.human.RootPart
	if self.seat or not root or self.human.Health <= 0 then
		return
	end
	self.standing = true
	root.CFrame = seat.CFrame * CFrame.new((math.random() - 0.5) * 4, 1.2, 4.2)
	root.Anchored = true -- or typing would make them walk away
	self:sit(seat:GetAttribute("Position"), seat)
end
function Walk:stand()
	if self.standing then
		self:stood()
	elseif self.human and self.seat then
		self.human:SetStateEnabled(Enum.HumanoidStateType.Jumping, true)
		self.human.Sit = false
		self.human.Jump = true
	end
end
function Walk:stood()
	local seat, root = self.seat, self.human.RootPart
	self.seat = nil
	if self.standing then
		self.standing = nil
		if root then
			root.Anchored = false
		end
	elseif seat and root and self.human.Health > 0 then
		-- Behind the chair, not between it and the desk.
		root.CFrame = seat.CFrame * CFrame.new(0, 1.2, 3.8)
		root.AssemblyLinearVelocity = Vector3.zero
	end
	self.deskKeys.Enabled = false
	self.human:SetStateEnabled(Enum.HumanoidStateType.Jumping, true)
	self:go("walk")
	self.on.stand()
end
--- Out of the window, or back to the screen.
function Walk:look(outside: boolean)
	if self.seat then
		self:go(if outside then "window" else "screen")
	end
end

function Walk:go(view: string)
	local camera = workspace.CurrentCamera
	self.from, self.fromFov, self.t = camera.CFrame, camera.FieldOfView, 0
	self.view, self.zoomed = view, false
	self:clearCorners(view == "screen")
	GuiService.TouchControlsEnabled = view == "walk"
	ProximityPromptService.Enabled = view == "walk"
	self.roomKeys.Enabled = view ~= "screen" -- at the desk those letters are for typing
	if view == "window" then
		self.yaw, self.pitch, self.fov = 0, -0.13, 58
	end
	if view == "walk" then
		camera.CameraType = Enum.CameraType.Custom
		camera.CameraSubject = self.human
		self.fov = WIDE
	else
		camera.CameraType = Enum.CameraType.Scriptable
	end
end

--- Straight in front of the screen, as near as it fits. The bar at the top belongs to Roblox, so the picture goes below it.
function Walk:screenView(): (CFrame, number)
	local camera, part = workspace.CurrentCamera, self.screens[self.kind]
	local size, inset = camera.ViewportSize, GuiService:GetGuiInset().Y
	local tan = math.tan(math.rad(SCREEN_FOV) / 2)
	local high = math.max(part.Size.Y * size.Y / math.max(1, size.Y - inset), part.Size.X / (size.X / size.Y)) * 1.006
	local f = part.CFrame
	local at = f.Position + f.LookVector * (high / 2 / tan + part.Size.Z / 2) + f.UpVector * (inset / 2 / size.Y * high)
	return CFrame.lookAlong(at, -f.LookVector, f.UpVector), SCREEN_FOV
end
function Walk:windowView(): (CFrame, number)
	local angle = 0
	for _, d in TowerModel.DESKS do
		if d.id == self.kind then
			angle = math.rad(d.angle)
		end
	end
	-- Just in front of the glass, where no post is in the way. Turning means going round the tower.
	angle -= self.yaw
	local out = Vector3.new(math.sin(angle), 0, -math.cos(angle))
	local at = out * (TowerModel.RADIUS + 3) + Vector3.new(0, TowerModel.FLOOR + 7.4, 0)
	return CFrame.lookAlong(at, out) * CFrame.Angles(self.pitch, 0, 0), self.fov
end

--- In the chair the camera is where the player's own head is, so they do not see themselves. In front of the screen they see nobody
--- else either: no one can stand in the picture, or in the way of the mouse.
function Walk:hide()
	local now = os.clock()
	if self.view == "walk" and not self.hidden then
		return
	end
	if not self.bodies or now - self.bodies.at > 1 or self.bodies.view ~= self.view then
		for d, was in self.bodies and self.bodies.list or {} do
			d.LocalTransparencyModifier = 0
			if was.other then
				d.CanCollide, d.CanQuery = was.collide, was.query
			end
		end
		self.bodies = { at = now, view = self.view, list = {} }
		for _, p in Players:GetPlayers() do
			if p.Character and (self.view == "screen" or self.view == "window" and p == player) then
				for _, d in p.Character:GetDescendants() do
					if d:IsA("BasePart") then
						self.bodies.list[d] = { other = p ~= player, collide = d.CanCollide, query = d.CanQuery }
						if p ~= player then
							d.CanCollide, d.CanQuery = false, false
						end
					elseif d:IsA("Decal") then
						self.bodies.list[d] = {}
					end
				end
			end
		end
	end
	for d in self.bodies.list do
		if d.LocalTransparencyModifier ~= 1 then
			d.LocalTransparencyModifier = 1
		end
	end
	self.hidden = self.view ~= "walk"
end

--- Roblox puts the chat and the list of players over the corners of the picture. They make room while someone works, and come back after.
function Walk:clearCorners(away: boolean)
	if away == (self.corners ~= nil) then
		return
	end
	if away then
		self.corners = {}
		pcall(function()
			self.corners.chat = StarterGui:GetCore("ChatActive")
			StarterGui:SetCore("ChatActive", false)
		end)
		pcall(function()
			self.corners.list = StarterGui:GetCoreGuiEnabled(Enum.CoreGuiType.PlayerList)
			StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.PlayerList, false)
		end)
	else
		local was = self.corners
		self.corners = nil
		pcall(function()
			if was.chat then
				StarterGui:SetCore("ChatActive", true)
			end
		end)
		pcall(function()
			if was.list then
				StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.PlayerList, true)
			end
		end)
	end
end

--- Once a frame, before it is drawn.
function Walk:update(dt: number, game)
	local camera = workspace.CurrentCamera
	self:hide()
	if self.view == "walk" then
		local want = if self.zoomed then NARROW else WIDE
		self.fov += (want - self.fov) * (1 - math.exp(-dt * 10))
		if math.abs(camera.FieldOfView - self.fov) > 0.05 then
			camera.FieldOfView = self.fov
		end
		UserInputService.MouseDeltaSensitivity = if self.zoomed then 0.3 else 1
	else
		if self.view == "window" and self.zoomed ~= self.wasZoomed then
			self.fov = if self.zoomed then NARROW else 58
		end
		self.wasZoomed = self.zoomed
		local want, fov
		if self.view == "screen" then
			want, fov = self:screenView()
		else
			want, fov = self:windowView()
		end
		self.t = math.min(1, self.t + dt / 0.55)
		local k = 1 - (1 - self.t) ^ 3
		camera.CFrame = if k < 1 then self.from:Lerp(want, k) else want
		camera.FieldOfView = if k < 1 then self.fromFov + (fov - self.fromFov) * k else fov + (camera.FieldOfView - fov) * math.exp(-dt * 12)
	end
	-- The bar with the shift, where the screen cannot be seen.
	local away = self.view ~= "screen"
	local playing = game.sim ~= nil and not game.quiet
	Ui.set(self.bar, { Visible = away and (playing or self.view == "window") })
	-- On a touch screen the lower corners are for walking and jumping, so all this goes to the top; in a narrow window the bar needs the room.
	local touch = UserInputService.TouchEnabled and Ui.compact
	local high = touch and self.view == "walk"
	Ui.set(self.bar, { AnchorPoint = Vector2.new(0.5, if high then 0 else 1), Position = if high then UDim2.new(0.5, 0, 0, 8) else UDim2.new(0.5, 0, 1, -14) })
	if self.bar.Visible then
		self.hint.Visible = false
	end
	local down = if self.hint.Visible or high and self.bar.Visible then 78 else 12
	local up = if self.bar.Visible and camera.ViewportSize.X < 1260 then 82 else 14
	Ui.set(self.tools, { Visible = away, AnchorPoint = Vector2.new(1, if touch then 0 else 1), Position = if touch then UDim2.new(1, -14, 0, down) else UDim2.new(1, -14, 1, -up) })
	self.zoomButton:style(if self.zoomed then "on" else "plain")
	self.backToScreen:show(self.view == "window")
	if playing then
		Ui.set(self.barTitle, { Text = `{game.data.name}, {Ui.number(game.sim:get_total())} points` })
		Ui.set(self.barText, { Text = if game:busy() then self.barText.Text else `{Ui.clock(game.sim:get_time())}, {game:progress()}` })
	elseif self.bar.Visible then
		Ui.set(self.barTitle, { Text = "Looking outside" })
		Ui.set(self.barText, { Text = "Drag to turn, scroll to zoom in" })
	end
	for v, b in self.barSpeeds do
		b:show(playing and game:allows(v))
		b:style(if game.speed == v then "on" else "plain")
	end
end

--- Turning the head at the window: with the mouse button held down or a finger.
function Walk:listen()
	local held = nil
	UserInputService.InputBegan:Connect(function(input, used)
		if self.view == "window" and not used and (input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.MouseButton2 or input.UserInputType == Enum.UserInputType.Touch) then
			held = input.Position
		end
	end)
	UserInputService.InputEnded:Connect(function(input)
		if input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.MouseButton2 or input.UserInputType == Enum.UserInputType.Touch then
			held = nil
		end
	end)
	UserInputService.InputChanged:Connect(function(input, used)
		if self.view ~= "window" then
			return
		end
		if input.UserInputType == Enum.UserInputType.MouseWheel and not used then
			self.fov = math.clamp(self.fov * 0.86 ^ input.Position.Z, 8, 75)
		elseif held and (input.UserInputType == Enum.UserInputType.MouseMovement or input.UserInputType == Enum.UserInputType.Touch) then
			local k = math.rad(self.fov) / workspace.CurrentCamera.ViewportSize.Y
			self.yaw += (input.Position.X - held.X) * k
			self.pitch = math.clamp(self.pitch + (input.Position.Y - held.Y) * k, -0.9, 0.6)
			held = input.Position
		end
	end)
end

return Walk
