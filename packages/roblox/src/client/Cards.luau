--!nocheck
-- What there is to choose from, as cards: the airports, and the shifts of one of them.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local Places = require(ATC.Places)
local Ui = require(script.Parent.Ui)

local C = Ui.C
local Cards = {}

--- The airports side by side, each with its runways as they lie, north up and to the same scale. Returns what lights the one that is chosen.
function Cards.airports(parent: Instance, x: number, y: number, press: (any) -> ()): (any) -> ()
	local cards = {}
	for i, p in Places.list do
		local b = Ui.button(parent, "", { Position = UDim2.fromOffset(x + (i - 1) * 430, y), Size = UDim2.fromOffset(418, 84) }, function()
			press(p)
		end)
		local box = Ui.frame(b.gui, 10, 8, 96, 68, { BackgroundTransparency = 1 })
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
			local ax, ay = 48 + (l[1].x - (x0 + x1) / 2) * 28, 34 - (l[1].y - (y0 + y1) / 2) * 28
			local bx, by = 48 + (l[2].x - (x0 + x1) / 2) * 28, 34 - (l[2].y - (y0 + y1) / 2) * 28
			table.insert(bars, Ui.make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromOffset((ax + bx) / 2, (ay + by) / 2), Size = UDim2.fromOffset(math.sqrt((bx - ax) ^ 2 + (by - ay) ^ 2), 3), Rotation = math.deg(math.atan2(by - ay, bx - ax)), BackgroundColor3 = C.ink }, box))
		end
		local d = p.airport.data
		local words = {
			Ui.label(b.gui, 118, 8, 290, 26, { Text = `{d.city}, {d.iata}`, TextSize = 21, FontFace = Ui.bold }),
			Ui.label(b.gui, 118, 34, 290, 18, { Text = d.name, TextSize = 15 }),
			Ui.label(b.gui, 118, 54, 296, 18, { Text = p.about, TextSize = 13, TextColor3 = C.soft }),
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
	end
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
