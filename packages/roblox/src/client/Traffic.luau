--!nocheck
-- The aircraft outside the window. They follow the same simulation as the screens, a moment behind it, moving smoothly between its steps.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local Kit = require(ATC.World.Kit)
local PlaneModel = require(ATC.World.PlaneModel)
local AirportModel = require(ATC.World.AirportModel)
local Ui = require(script.Parent.Ui)
local AirportLayer = require(script.Parent.AirportLayer)

local C = Ui.C
local S = Kit.SCALE
local GROUND = 0.4 -- the wheels stand on the runway, which is this much above the grass
local SEEN = 9500 -- studs: about ten miles. Further out nobody could see them
local Traffic = {}
Traffic.__index = Traffic

function Traffic.new(game)
	local folder = Instance.new("Folder")
	folder.Name = "Traffic"
	folder.Parent = workspace
	return setmetatable({ game = game, folder = folder, planes = {}, spare = {}, labels = true, blink = 0 }, Traffic)
end

local function lights(model)
	local set = { Beacon = {}, Strobe = {}, Landing = {}, Gear = {} }
	for _, p in model:GetChildren() do
		if set[p.Name] then
			table.insert(set[p.Name], p)
		end
	end
	return set
end

function Traffic:take(kind: string, code: string)
	local key = `{kind} {code}`
	local list = self.spare[key]
	local p = list and table.remove(list)
	if not p then
		local model = PlaneModel.new(kind, code)
		p = { model = model, root = model.PrimaryPart, set = lights(model), key = key, tall = model:GetAttribute("Tall"), long = model:GetAttribute("Long") }
		-- The name over it, and a light that is seen long before the aircraft is.
		p.tag = Ui.make("BillboardGui", { Adornee = p.root, Size = UDim2.fromOffset(170, 38), SizeOffset = Vector2.new(0, 0.62), StudsOffsetWorldSpace = Vector3.new(0, p.tall, 0), AlwaysOnTop = false, LightInfluence = 0, MaxDistance = 2600, ResetOnSpawn = false }, model)
		p.name = Ui.make("TextLabel", { Size = UDim2.new(1, 0, 0, 20), TextXAlignment = Enum.TextXAlignment.Center, FontFace = Ui.monoBold, TextSize = 15, TextStrokeTransparency = 0.1, TextStrokeColor3 = Color3.fromRGB(10, 20, 25) }, p.tag)
		p.note = Ui.make("TextLabel", { Position = UDim2.fromOffset(0, 18), Size = UDim2.new(1, 0, 0, 16), TextXAlignment = Enum.TextXAlignment.Center, TextSize = 13, FontFace = Ui.bold, TextStrokeTransparency = 0.1, TextStrokeColor3 = Color3.fromRGB(10, 20, 25) }, p.tag)
		p.glow = Ui.make("BillboardGui", { Adornee = p.root, Size = UDim2.fromOffset(9, 9), AlwaysOnTop = false, LightInfluence = 0, Brightness = 3, MaxDistance = 0, Enabled = false, ResetOnSpawn = false }, model)
		local dot = Ui.make("Frame", { Size = UDim2.fromScale(1, 1), BackgroundColor3 = Color3.fromRGB(255, 250, 232) }, p.glow)
		Ui.make("UICorner", { CornerRadius = UDim.new(1, 0) }, dot)
	end
	return p
end
function Traffic:give(p)
	p.model.Parent = nil
	if p.tug then
		p.tug:Destroy()
		p.tug = nil
	end
	self.spare[p.key] = self.spare[p.key] or {}
	table.insert(self.spare[p.key], p)
end

local function mix(a: number, b: number, k: number): number
	return a + (b - a) * k
end
local function turned(a: number, b: number, k: number): number
	return a + ((b - a + 540) % 360 - 180) * k
end

local WORDS = { final = "on final", landing = "landed", ["taxi in"] = "to its gate", crossing = "crossing", around = "going around", ["taxi out"] = "to the runway", holding = "holding", stand = "at the gate", push = "pushing back", ["lining up"] = "lining up", ["lined up"] = "lined up", rolling = "taking off", airborne = "climbing", takeoff = "taking off", rollout = "landed", glide = "landing", flare = "landing" }

function Traffic:draw(dt: number)
	local g = self.game
	local place = g.place
	if not place or not g.sim then
		return
	end
	self.blink = (self.blink + dt) % 1.2
	local flash, strobe = self.blink < 0.1, self.blink > 0.6 and self.blink < 0.66
	local a, b, k = g:moment()
	local seen = {}
	if a then
		for key, q in b.by do
			local p0 = a.by[key]
			-- Two that swapped names, or one that has just appeared, do not slide across the airport.
			if not p0 or math.abs(p0.x - q.x) + math.abs(p0.y - q.y) > 400 then
				p0 = q
			end
			local x, y, up = mix(p0.x, q.x, k), mix(p0.y, q.y, k), mix(p0.up, q.up, k)
			local at = AirportModel.at(place, x, y, GROUND + up * 0.3048 * S)
			if at.Magnitude > SEEN then
				continue
			end
			local p = self.planes[key]
			local code = string.sub(q.id, 1, 3)
			if p and p.key ~= `{q.kind} {code}` then
				self:give(p)
				self.planes[key] = nil
				p = nil
			end
			if not p then
				p = self:take(q.kind, code)
				p.wasUp = up > 5
				self.planes[key] = p
				p.model.Parent = self.folder
			end
			seen[key] = true
			local heading, bank, vs, fast = turned(p0.heading, q.heading, k), mix(p0.bank, q.bank, k), mix(p0.vs, q.vs, k), mix(p0.fast, q.fast, k)
			-- Nose up a little on the way down, more when it flares, and lifted before it leaves the runway.
			local pitch = 0
			if q.air then
				pitch = math.deg(math.atan2(vs / 60 * 0.3048, math.max(30, fast * 0.514))) + (if vs < -100 then 5 else 3.5)
				if up < 60 and vs < 0 then
					pitch = mix(pitch, 5.5, 1 - up / 60)
				end
			elseif q.phase == "takeoff" then
				pitch = math.clamp((fast - q.perf.approachKt + 8) / 12, 0, 1) * 7
			end
			p.pitch = (p.pitch or pitch) + (pitch - (p.pitch or pitch)) * (1 - math.exp(-dt * 3))
			p.root.CFrame = CFrame.new(at) * CFrame.Angles(0, -math.rad(heading), 0) * CFrame.Angles(math.rad(p.pitch), 0, 0) * CFrame.Angles(0, 0, -math.rad(bank))
			p.at = at

			-- Lights and wheels.
			local moving = q.air or fast > 1 or q.note ~= "stand"
			if p.flash ~= (flash and moving) then
				p.flash = flash and moving
				for _, l in p.set.Beacon do
					l.Transparency = if p.flash then 0 else 1
				end
			end
			local quick = q.air or q.phase == "takeoff" or q.phase == "rollout" or q.note == "lined up" or q.note == "landing" or q.note == "rolling"
			if p.strobe ~= (strobe and quick) then
				p.strobe = strobe and quick
				for _, l in p.set.Strobe do
					l.Transparency = if p.strobe then 0 else 1
				end
			end
			local gear = up < (if vs > 0 then 350 else 2200)
			if p.gear ~= gear then
				p.gear = gear
				for _, l in p.set.Gear do
					l.Transparency = if gear then 0 else 1
				end
			end
			if p.bright ~= quick then
				p.bright = quick
				p.glow.Enabled = quick
				for _, l in p.set.Landing do
					l.Transparency = if quick then 0 else 1
				end
			end
			-- Smoke from the tyres.
			if p.wasUp and up <= 2 and vs <= 0 then
				self:puff(p, at, heading)
			end
			p.wasUp = up > 5

			-- A tug in front of whoever is being pushed back.
			if q.push and not p.tug then
				p.tug = PlaneModel.tug()
				p.tug.Parent = self.folder
			elseif not q.push and p.tug then
				p.tug:Destroy()
				p.tug = nil
			end
			if p.tug then
				p.tug:PivotTo(CFrame.new(at) * CFrame.Angles(0, -math.rad(heading), 0) * CFrame.new(0, -0.1, -p.long * 0.37 - 3.4))
			end

			local mine = not g.quiet and q.id == g.selected
			local words = if q.air and q.note ~= "final" and up >= 50 then `{Ui.number(math.floor(up / 100 + 0.5) * 100)} ft` else WORDS[q.note or q.phase] or ""
			Ui.set(p.tag, { Enabled = self.labels })
			Ui.set(p.name, { Text = q.id, TextColor3 = if mine then C.mag else C.ink })
			Ui.set(p.note, { Text = `{q.kind}, {words}`, TextColor3 = if mine then C.mag else C.ink })
		end
	end
	-- Those at the gates stand still.
	local tower = if g.kind == "radar" then g.taxi else g.sim
	if not g:busy() then
		self.parked = tower.parked
	end
	for _, rec in self.parked or {} do
		seen[rec] = true
		local p = self.planes[rec]
		local code = string.sub(rec.callsign, 1, 3)
		if p and p.key ~= `{rec.type} {code}` then
			self:give(p)
			p = nil
		end
		if not p then
			p = self:take(rec.type, code)
			local x, y, heading = AirportLayer.parked(place, rec)
			p.root.CFrame = CFrame.new(AirportModel.at(place, x, y, 0.2)) * CFrame.Angles(0, -math.rad(heading), 0)
			p.at = p.root.Position
			for name, list in p.set do
				for _, l in list do
					l.Transparency = if name == "Gear" then 0 else 1
				end
			end
			p.flash, p.strobe, p.gear, p.bright, p.pitch = false, false, true, false, 0
			p.glow.Enabled, p.tag.Enabled = false, false
			p.model.Parent = self.folder
			self.planes[rec] = p
		end
	end
	for key, p in self.planes do
		if not seen[key] then
			self.planes[key] = nil
			self:give(p)
		end
	end
end

function Traffic:puff(p, at: Vector3, heading: number)
	local spot = Kit.box(self.folder, Vector3.new(3, 0.2, 0.4), CFrame.new(at) * CFrame.Angles(0, -math.rad(heading), 0), { color = Color3.new(1, 1, 1), clear = 1 })
	local smoke = Instance.new("ParticleEmitter")
	smoke.Texture = "rbxasset://textures/particles/smoke_main.dds"
	smoke.Color = ColorSequence.new(Color3.fromRGB(226, 228, 230))
	smoke.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 1.2), NumberSequenceKeypoint.new(1, 6) })
	smoke.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.35), NumberSequenceKeypoint.new(1, 1) })
	smoke.Lifetime, smoke.Speed, smoke.SpreadAngle, smoke.Rate = NumberRange.new(1.2, 2), NumberRange.new(2, 4), Vector2.new(40, 40), 0
	smoke.Parent = spot
	smoke:Emit(16)
	task.delay(2.4, function()
		spot:Destroy()
	end)
end

--- Gives everything back, before another airport is shown.
function Traffic:clear()
	for key, p in self.planes do
		self.planes[key] = nil
		self:give(p)
	end
	self.parked = nil
end

return Traffic
