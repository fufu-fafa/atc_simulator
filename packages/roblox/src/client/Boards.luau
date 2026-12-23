--!nocheck
-- The small screens on the desks and the boards over the windows: the radio, the wind, the runways, and who comes next.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local sim = require(ATC.Sim.index)
local rt = require(ATC.Sim.rt)
local Ui = require(script.Parent.Ui)

local C = Ui.C
local Boards = {}
Boards.__index = Boards

--- view: gives the shift that counts at a desk, by its name.
function Boards.new(tower: Instance, view: (string) -> any, parent: Instance)
	local self = setmetatable({ game = view("radar"), radio = {}, info = {}, over = {}, rest = 0 }, Boards)
	local function gui(part: BasePart, w: number, h: number)
		return Ui.make("SurfaceGui", { Adornee = part, Face = Enum.NormalId.Front, SizingMode = Enum.SurfaceGuiSizingMode.FixedSize, CanvasSize = Vector2.new(w, h), LightInfluence = 0, Brightness = 1.5, ZIndexBehavior = Enum.ZIndexBehavior.Sibling, ResetOnSpawn = false, MaxDistance = 90, Active = false }, parent)
	end
	for _, p in tower:GetDescendants() do
		if p:IsA("BasePart") and p:GetAttribute("Side") and not Ui.compact then
			local root = Ui.frame(gui(p, 660, 380), 0, 0, 660, 380, { BackgroundColor3 = C.deep })
			local head = Ui.label(root, 20, 12, 620, 26, { TextSize = 22, FontFace = Ui.bold, TextColor3 = C.soft })
			if p:GetAttribute("Side") == "left" then
				head.Text = "RADIO"
				local text = Ui.label(root, 20, 46, 620, 322, { TextSize = 21, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Bottom, RichText = true })
				local desk = p.Parent
				while not desk:GetAttribute("Position") do
					desk = desk.Parent
				end
				table.insert(self.radio, { text = text, game = view(desk:GetAttribute("Position")) })
			else
				head.Text = "WIND AND RUNWAYS"
				local lines = {}
				for i = 0, 6 do
					lines[i + 1] = { Ui.label(root, 20, 50 + i * 45, 240, 40, { TextSize = 24, TextColor3 = C.soft }), Ui.label(root, 250, 50 + i * 45, 396, 40, { TextSize = 26, FontFace = Ui.bold }) }
				end
				table.insert(self.info, lines)
			end
		elseif p:IsA("BasePart") and p:GetAttribute("Board") then
			local root = Ui.frame(gui(p, 960, 150), 0, 0, 960, 150, { BackgroundColor3 = Color3.fromRGB(8, 12, 14) })
			local cells = {}
			for i, v in { { 24, 300, "LOCAL TIME" }, { 340, 300, "WIND" }, { 640, 300, "RUNWAYS" } } do
				Ui.label(root, v[1], 16, v[2], 26, { Text = v[3], TextSize = 22, TextColor3 = C.soft })
				cells[i] = Ui.label(root, v[1], 46, v[2], 84, { TextSize = 54, FontFace = Ui.monoBold, TextColor3 = C.amber })
			end
			cells[3].TextSize = 38
			table.insert(self.over, cells)
		end
	end
	return self
end

local function escape(s: string): string
	return (string.gsub(string.gsub(string.gsub(s, "&", "&amp;"), "<", "&lt;"), ">", "&gt;"))
end

function Boards:draw(dt: number)
	self.rest += dt
	local g = self.game
	local s = g.sim
	if self.rest < 0.5 or not s or g:busy() then
		return
	end
	self.rest = 0
	for _, r in self.radio do
		local lines, log = {}, r.game.sim.log
		for i = math.max(1, #log - 6), #log do
			local l = log[i]
			local color = if l.from == "pilot" then "#FF7FAE" elseif l.from == "alert" then "#FF6F61" elseif l.from == "note" then "#FFC247" else "#EAF2EE"
			table.insert(lines, `<font color="#A0B4B8">{Ui.clock(math.max(0, l.time))}</font>  <font color="{color}">{escape(l.text)}</font>`)
		end
		Ui.set(r.text, { Text = table.concat(lines, "\n") })
	end
	local wind = g:wind()
	local from = math.floor(wind[1] + 0.5)
	local breeze = if wind[2] < 0.5 then "calm" else `{Ui.three(if from == 0 then 360 else from)}/{string.format("%02d", math.floor(wind[2] + 0.5))}`
	local lands, off = {}, {}
	if g.kind == "radar" then
		lands = s:get_runways()
		local d = g.data.departures
		if d then
			local c = g.data.change
			off = { if c and s:get_time() >= c.at then c.departures else d.runway }
			for _, r in d.byAirline or {} do
				if not table.find(off, r) then
					table.insert(off, r)
				end
			end
		end
	else
		for _, v in g.data.arrivals do
			if not table.find(lands, v.runway) then
				table.insert(lands, v.runway)
			end
		end
		for _, v in g.data.departures do
			if not table.find(off, v.runway) then
				table.insert(off, v.runway)
			end
		end
	end
	-- The next landing, and how many are on their way.
	local next, near, coming = "none", math.huge, 0
	for _, f in s.flights do
		local d = nil
		if g.kind == "radar" then
			if not f.exit and not sim.onGround(f.a) then
				coming += 1
				if sim.established(f.a) then
					d = s:frame(f).along
				end
			end
		elseif f.stage == "final" then
			coming += 1
			d = s:out(f)
		end
		if d and d < near then
			near, next = d, `{f.a.callsign}, {rt.toFixed(math.max(0, d), 1)} NM`
		end
	end
	local tower = if g.kind == "radar" then g.taxi else s
	local taxiing = #tower.traffic.movers
	local seen = if g.data.fog then "Fog, 600 m" elseif g.data.visibilityNm then `{g.data.visibilityNm} NM` else "10 km or more"
	local rows = { { "Wind", if breeze == "calm" then breeze else `{breeze} kt` }, { "Visibility", seen }, { "Landing", table.concat(lands, "  ") }, { "Take-off", if #off > 0 then table.concat(off, "  ") else "–" }, { "Next landing", next }, { "On the way in", tostring(coming) }, { "On the taxiways", tostring(taxiing) } }
	for _, set in self.info do
		for i, r in rows do
			Ui.set(set[i][1], { Text = r[1] })
			Ui.set(set[i][2], { Text = r[2] })
		end
	end
	local clock = game:GetService("Lighting").ClockTime + s:get_time() / 3600
	for _, c in self.over do
		Ui.set(c[1], { Text = string.format("%02d:%02d", math.floor(clock) % 24, math.floor(clock * 60) % 60) })
		Ui.set(c[2], { Text = breeze })
		Ui.set(c[3], { Text = table.concat(lands, " ") .. (if #off > 0 then "  ↑" .. table.concat(off, " ") else "") })
	end
end

return Boards
