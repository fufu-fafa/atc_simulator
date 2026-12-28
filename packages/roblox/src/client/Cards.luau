--!nocheck
-- What there is to choose from, as cards: the airports, and the shifts of one of them.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local Places = require(ATC.Places)
local Ui = require(script.Parent.Ui)

local C = Ui.C
local Cards = {}

--- The airports side by side, each with its runways as they lie, north up and to the same scale. wide: the room there is for all of them. Returns what
--- lights the one that is chosen, and where the last card ends.
function Cards.airports(parent: Instance, x: number, y: number, wide: number, press: (any) -> ()): ((any) -> (), number)
	local cards, n, gap = {}, #Places.list, 12
	local cw = math.min(418, math.floor((wide - gap * (n - 1)) / n))
	-- Where there is little room, as on a phone, the picture is smaller, and the airport's full name is left out.
	local small = cw < 340
	local across, scale = if small then 78 else 96, if small then 23 else 28
	for i, p in Places.list do
		local b = Ui.button(parent, "", { Position = UDim2.fromOffset(x + (i - 1) * (cw + gap), y), Size = UDim2.fromOffset(cw, 84) }, function()
			press(p)
		end)
		local box = Ui.frame(b.gui, 10, 8, across, 68, { BackgroundTransparency = 1 })
		local lines, x0, x1, y0, y1 = {}, math.huge, -math.huge, math.huge, -math.huge
		for _, r in p.airport.data.runways do
			local a, c = p.airport.ends[r.ends[1].id].start, p.airport.ends[r.ends[2].id].start
			table.insert(lines, { a, c })
			for _, v in { a, c } do
				x0, x1, y0, y1 = math.min(x0, v.x), math.max(x1, v.x), math.min(y0, v.y), math.max(y1, v.y)
			end
		end
		local bars = {}
		for _, l in lines do
			local ax, ay = across / 2 + (l[1].x - (x0 + x1) / 2) * scale, 34 - (l[1].y - (y0 + y1) / 2) * scale
			local bx, by = across / 2 + (l[2].x - (x0 + x1) / 2) * scale, 34 - (l[2].y - (y0 + y1) / 2) * scale
			table.insert(bars, Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromOffset((ax + bx) / 2, (ay + by) / 2), Size = UDim2.fromOffset(math.sqrt((bx - ax) ^ 2 + (by - ay) ^ 2), 3), Rotation = math.deg(math.atan2(by - ay, bx - ax)), BackgroundColor3 = C.ink }, box))
		end
		local d, left = p.airport.data, across + 22
		local room = cw - left - 8
		local words = {
			Ui.label(b.gui, left, if room <= 170 then 14 elseif small then 7 else 5, room, if room <= 170 then 56 else 24, { Text = `{d.city}, {d.iata}`, TextSize = if small then 18 else 20, FontFace = Ui.bold, TextWrapped = room <= 170, TextTruncate = Enum.TextTruncate.AtEnd }),
			Ui.label(b.gui, left, 28, room, 18, { Text = d.name, TextSize = 14, TextTruncate = Enum.TextTruncate.AtEnd, Visible = not small }),
			Ui.label(b.gui, left, if small then 32 else 47, room, if small then 48 else 32, { Text = p.about, TextSize = 13, TextColor3 = C.soft, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Top, Visible = room > 170 }),
		}
		cards[p.id] = { b = b, bars = bars, words = words }
	end
	return function(place)
		for id, a in cards do
			local on = id == place.id
			a.b:style(if on then "on" else "quiet")
			for _, b in a.bars do
				b.BackgroundColor3 = if on then C.paper else C.ink
			end
			for i, w in a.words do
				w.TextColor3 = if on then C.paper elseif i == 3 then C.soft else C.ink
			end
		end
	end, x + n * (cw + gap) - gap
end
--- Beside the airports is the choice of the rules: this wide.
Cards.RULES = if Ui.compact then 230 else 362
--- What the rules say: below that choice, or on a phone in one line above everything.
function Cards.said(parent: Instance, x: number, y: number, W: number)
	return if Ui.compact
		then Ui.label(parent, 36, y - 27, W - 72, 20, { TextSize = 13, TextColor3 = C.soft, TextTruncate = Enum.TextTruncate.AtEnd })
		else Ui.label(parent, x, y + 43, W - x - 36, 50, { TextSize = 13, TextColor3 = C.soft, TextWrapped = true, TextYAlignment = Enum.TextYAlignment.Top })
end

--- Lays the shifts out in rows. top: what is above them already. fill: puts the words and the button on one of them; it gets the card, a
--- function that adds a line of words, the shift, and the card's width and height.
function Cards.deal(parent: ScrollingFrame, wide: number, high: number, list, top: number, fill)
	local columns = if #list > 5 then 4 elseif #list == 5 then 3 else 2
	local rows = math.ceil(#list / columns)
	local gap = 14
	local cw, ch = (wide - gap * (columns - 1)) / columns, math.max(176, (high - top - gap * (rows - 1)) / rows)
	local small = ch < 270
	parent.CanvasSize = UDim2.fromOffset(0, top + rows * (ch + gap) - gap)
	for i, s in list do
		local g = Ui.frame(parent, ((i - 1) % columns) * (cw + gap), top + (i - 1) // columns * (ch + gap), cw, ch, { BackgroundColor3 = C.deep })
		Ui.corner(g, 8)
		Ui.stroke(g, C.line)
		Ui.label(g, 16, 10, cw - 30, 26, { Text = `{s.id}. {s.name}`, TextSize = 19, FontFace = Ui.bold })
		local text = Ui.scroll(g, 16, 37, cw - 22, ch - 92, if small then 3 else 4, { ScrollBarThickness = 5 })
		fill(g, function(words: string, color: Color3, bold: boolean?)
			local first = #text:GetChildren() == 1
			Ui.make("TextLabel", { Size = UDim2.new(1, -10, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, TextWrapped = true, Text = words, TextColor3 = color, TextSize = if not small then 16 elseif first then 14 else 13.5, FontFace = if bold then Ui.bold else Ui.plain, LayoutOrder = #text:GetChildren() }, text)
		end, s, cw, ch)
	end
end

return Cards
