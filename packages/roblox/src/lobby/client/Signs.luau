--!nocheck
-- What is written in the terminal: the sign over each crew room, the board with all of them that hangs in the hall, the board on the wall of each
-- room, which says what its shift is about, and the best crews of the last days on the wall behind those who arrive.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local Places = require(ATC.Places)
local LobbyModel = require(ATC.World.LobbyModel)
local Crew = require(script.Parent.Crew)
local Rooms = require(script.Parent.Rooms)
local Ui = require(script.Parent.Ui)

local C = Ui.C
local Signs = {}
Signs.__index = Signs

local DESKS = { "radar", "tower", "ground" }
--- How long each page of the best crews stays.
local PAGE_S = 9
--- Like the signs that lead to the gates of an airport: black on yellow.
local YELLOW, BLACK, BACK = Color3.fromRGB(255, 200, 46), Color3.fromRGB(16, 18, 20), Color3.fromRGB(10, 14, 17)

local function gui(part: BasePart, parent: Instance, each: number, far: number): Frame
	local w, h = math.floor(part.Size.X * each + 0.5), math.floor(part.Size.Y * each + 0.5)
	local g = Ui.make("SurfaceGui", { Adornee = part, Face = Enum.NormalId.Front, SizingMode = Enum.SurfaceGuiSizingMode.FixedSize, CanvasSize = Vector2.new(w, h), LightInfluence = 0, Brightness = 1.3, ZIndexBehavior = Enum.ZIndexBehavior.Sibling, ResetOnSpawn = false, MaxDistance = far, Active = false }, parent)
	return Ui.frame(g, 0, 0, w, h, { BackgroundColor3 = BACK, ClipsDescendants = true })
end
local function number(parent: Frame, n: number, size: number, x: number, y: number)
	local box = Ui.frame(parent, x, y, size, size, { BackgroundColor3 = YELLOW })
	Ui.corner(box, size // 10)
	Ui.make("TextLabel", { Size = UDim2.fromScale(1, 1), Text = tostring(n), TextSize = math.floor(size * 0.86), FontFace = Ui.bold, TextColor3 = BLACK, TextXAlignment = Enum.TextXAlignment.Center }, box)
end
local function rules(room): string
	return if room.realistic then "realistic" else "relaxed"
end

--- The best crew at a shift: their points, and their names. nil if there has been none in the last seven days (see Records.luau).
local bests = ATC:WaitForChild("Best")
local function best(place, id: string, realistic: boolean): (number?, string?)
	local v = bests:GetAttribute(`{place.id}_{id}_{if realistic then "realistic" else "relaxed"}`)
	local points, names = string.match(v or "", "^(%d+)|(.*)$")
	return tonumber(points), names
end

--- The shifts for a crew at each airport. Putting them together takes a moment, so it is done once.
local lists = {}
local function shifts(place)
	lists[place] = lists[place] or Places.crews(place)
	return lists[place]
end

function Signs.new(terminal: Model, parent: Instance)
	local self = setmetatable({ signs = {}, rows = {}, briefs = {}, rest = 1 }, Signs)
	for _, p in terminal:GetDescendants() do
		if p:GetAttribute("Sign") then
			local n = p:GetAttribute("Sign")
			local root = gui(p, parent, 100, 170)
			number(root, n, 214, 28, 28)
			local s = { title = Ui.label(root, 276, 18, 640, 72, { TextSize = 66, FontFace = Ui.bold, TextTruncate = Enum.TextTruncate.AtEnd }), sub = Ui.label(root, 276, 92, 640, 52, { TextSize = 44, TextColor3 = C.soft, TextTruncate = Enum.TextTruncate.AtEnd }), chips = {} }
			s.status = Ui.label(root, 900, 24, 232, 56, { TextSize = 44, FontFace = Ui.bold, TextXAlignment = Enum.TextXAlignment.Right })
			s.time = Ui.label(root, 860, 96, 272, 150, { TextSize = 128, FontFace = Ui.monoBold, TextColor3 = C.amber, TextXAlignment = Enum.TextXAlignment.Right })
			for i, desk in DESKS do
				local chip = Ui.make("TextLabel", { Position = UDim2.fromOffset(276 + (i - 1) * 194, 166), Size = UDim2.fromOffset(184, 74), BackgroundTransparency = 0, TextSize = 42, FontFace = Ui.bold, TextXAlignment = Enum.TextXAlignment.Center }, root)
				Ui.corner(chip, 14)
				s.chips[desk] = { label = chip, edge = Ui.stroke(chip, Crew.COLORS[desk], 4) }
			end
			self.signs[n] = s
		elseif p:GetAttribute("Board") then
			local root = gui(p, parent, 50, 200)
			local w, h = root.Size.X.Offset / 2, root.Size.Y.Offset / 4
			for n = 1, LobbyModel.ROOMS do
				local g = Ui.frame(root, (n - 1) // 4 * w, (n - 1) % 4 * h, w, h, { BackgroundTransparency = 1 })
				Ui.frame(g, 24, h - 2, w - 48, 2, { BackgroundColor3 = C.line, Visible = n % 4 ~= 0 })
				number(g, n, h - 18, 24, 8)
				local r = { title = Ui.label(g, 118, 0, 500, h, { TextSize = 46, FontFace = Ui.bold, TextTruncate = Enum.TextTruncate.AtEnd }), city = Ui.label(g, 628, 0, 90, h, { TextSize = 40, FontFace = Ui.mono, TextColor3 = C.soft }), dots = {} }
				for i, desk in DESKS do
					local dot = Ui.frame(g, 730 + (i - 1) * 42, h / 2 - 15, 30, 30)
					Ui.corner(dot, 15)
					r.dots[desk] = { frame = dot, edge = Ui.stroke(dot, Crew.COLORS[desk], 3) }
				end
				r.status = Ui.label(g, 850, 0, w - 874, h, { TextSize = 42, FontFace = Ui.bold, TextXAlignment = Enum.TextXAlignment.Right })
				self.rows[n] = r
			end
		elseif p:GetAttribute("Brief") then
			local root = gui(p, parent, 60, 60)
			local w, h = root.Size.X.Offset, root.Size.Y.Offset
			local b = { root = root, title = Ui.label(root, 28, 16, 330, 96, { TextSize = 42, FontFace = Ui.bold, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Top }), sub = Ui.label(root, 28, 112, 330, 56, { TextSize = 24, TextColor3 = C.amber, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Top }), teaches = Ui.label(root, 28, 164, 330, 62, { TextSize = 24, TextColor3 = C.soft, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Top }), best = Ui.label(root, 28, h - 70, 330, 60, { TextSize = 21, TextColor3 = C.good, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Bottom }), lines = {} }
			local each = (h - 24) / 3
			for i, desk in DESKS do
				local y = 12 + (i - 1) * each
				Ui.frame(root, 378, y + 6, 6, each - 12, { BackgroundColor3 = Crew.COLORS[desk] })
				b.lines[i] = Ui.label(root, 398, y, w - 418, each, { TextSize = 23, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Center })
			end
			self.briefs[p:GetAttribute("Brief")] = b
		elseif p:GetAttribute("Best") then
			local root = gui(p, parent, 40, 120)
			local w = root.Size.X.Offset
			Ui.label(root, 36, 14, 900, 64, { Text = "Best crews of the last seven days", TextSize = 48, FontFace = Ui.bold })
			self.best = { page = Ui.label(root, w - 536, 14, 500, 64, { TextSize = 42, FontFace = Ui.bold, TextColor3 = C.amber, TextXAlignment = Enum.TextXAlignment.Right }), rows = {} }
			for i = 1, 8 do
				local y = 88 + (i - 1) * 63
				Ui.frame(root, 36, y, w - 72, 2, { BackgroundColor3 = C.line })
				number(root, i, 46, 36, y + 9)
				self.best.rows[i] = { name = Ui.label(root, 104, y, 380, 63, { TextSize = 36, FontFace = Ui.bold, TextTruncate = Enum.TextTruncate.AtEnd }), who = Ui.label(root, 500, y, 700, 63, { TextSize = 32, TextTruncate = Enum.TextTruncate.AtEnd }), points = Ui.label(root, w - 236, y, 200, 63, { TextSize = 38, FontFace = Ui.bold, TextColor3 = C.good, TextXAlignment = Enum.TextXAlignment.Right }) }
			end
		end
	end
	return self
end

--- Shows the best crews of one airport and one set of rules after the other, but only those where there is one.
function Signs:turn()
	local pages = {}
	for _, place in Places.list do
		for _, realistic in { false, true } do
			for _, s in shifts(place) do
				if best(place, s.id, realistic) then
					table.insert(pages, { place = place, realistic = realistic })
					break
				end
			end
		end
	end
	local page = pages[os.clock() // PAGE_S % math.max(1, #pages) + 1] or { place = Places.list[1], realistic = false }
	Ui.set(self.best.page, { Text = `{page.place.airport.data.city}, {if page.realistic then "realistic" else "relaxed"}` })
	for i, row in self.best.rows do
		local s = shifts(page.place)[i]
		local points, names = nil, nil
		if s then
			points, names = best(page.place, s.id, page.realistic)
		end
		Ui.set(row.name, { Text = if s then s.name else "" })
		Ui.set(row.who, { Text = names or (if s then "Nobody yet" else ""), TextColor3 = if points then C.ink else C.soft })
		Ui.set(row.points, { Text = if points then Ui.number(points) else "" })
	end
end

--- A few times a second. rooms: what Rooms.all() says.
function Signs:update(dt: number, rooms)
	self.rest += dt
	if self.rest < 0.25 then
		return
	end
	self.rest = 0
	if self.best then
		self:turn()
	end
	for n, room in rooms do
		local free, color = room.state == "free", Rooms.COLORS[room.state]
		local title = if free then "Nobody here yet" else `{room.id}. {room.data.name}`
		local time = if room.left and not room.leaving then Ui.clock(room.left) else ""
		local s = self.signs[n]
		if s then
			Ui.set(s.title, { Text = title, TextColor3 = if free then C.soft else C.ink })
			Ui.set(s.sub, { Text = if free then "Walk in to start a crew" else `{room.place.airport.data.city}, {rules(room)}` })
			Ui.set(s.status, { Text = room.status, TextColor3 = color })
			Ui.set(s.time, { Text = time })
			for desk, chip in s.chips do
				local k = room.desks[desk]
				Ui.set(chip.label, { Text = Crew.NAMES[desk] .. (if k > 1 then ` {k}` else ""), BackgroundColor3 = if k > 0 then Crew.COLORS[desk] else BACK, TextColor3 = if k > 0 then BLACK else Crew.COLORS[desk] })
				Ui.set(chip.edge, { Transparency = if free then 0.6 else 0 })
				Ui.set(chip.label, { TextTransparency = if free then 0.5 else 0 })
			end
		end
		local r = self.rows[n]
		if r then
			Ui.set(r.title, { Text = if free then "Free" else room.data.name, TextColor3 = if free then C.soft else C.ink })
			Ui.set(r.city, { Text = if free then "" else string.upper(room.place.airport.data.iata) })
			Ui.set(r.status, { Text = if time ~= "" then time elseif free then "" else room.status, TextColor3 = if time ~= "" then C.amber else color })
			for desk, dot in r.dots do
				Ui.set(dot.frame, { BackgroundColor3 = if room.desks[desk] > 0 then Crew.COLORS[desk] else BACK, Visible = not free })
			end
		end
		local b = self.briefs[n]
		if b then
			Ui.set(b.title, { Text = `{room.id}. {room.data.name}` })
			Ui.set(b.sub, { Text = `{room.place.airport.data.city}, {rules(room)}` })
			Ui.set(b.teaches, { Text = room.data.teaches })
			local points, names = best(room.place, room.id, room.realistic)
			Ui.set(b.best, { Text = if points then `To beat: {Ui.number(points)}, by {names}` else "" })
			for i, desk in DESKS do
				Ui.set(b.lines[i], { Text = `{Crew.NAMES[desk]}: {room.data.brief[i]}`, TextColor3 = C.ink })
			end
		end
	end
end

return Signs
