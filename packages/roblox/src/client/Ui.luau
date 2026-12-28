--!nocheck
-- Colours, type and the few widgets the screens are made of. The colours are the dark ones of the web version.

local Ui = {}

local rgb = Color3.fromRGB
Ui.C = {
	sea = rgb(13, 34, 44), land = rgb(33, 46, 44), coast = rgb(104, 154, 166), ink = rgb(234, 242, 238), name = rgb(206, 220, 220), soft = rgb(160, 180, 184), mag = rgb(255, 127, 174),
	paper = rgb(18, 32, 39), line = rgb(48, 68, 74), runway = rgb(227, 233, 233), tarmac = rgb(5, 10, 13), mark = rgb(28, 42, 48), onmag = rgb(42, 6, 20), amber = rgb(255, 194, 71),
	red = rgb(255, 111, 97), storm = rgb(183, 174, 245), field = rgb(24, 38, 42), deep = rgb(10, 20, 25), rim = rgb(58, 70, 75), face = rgb(10, 15, 17), good = rgb(94, 214, 176),
}
local C = Ui.C

local FAMILY = "rbxasset://fonts/families/BuilderSans.json"
Ui.plain = Font.new(FAMILY, Enum.FontWeight.Medium)
Ui.bold = Font.new(FAMILY, Enum.FontWeight.Bold)
Ui.mono = Font.new("rbxasset://fonts/families/RobotoMono.json", Enum.FontWeight.Medium)
Ui.monoBold = Font.new("rbxasset://fonts/families/RobotoMono.json", Enum.FontWeight.Bold)

--- The picture on the big screens, in pixels. On a phone it is coarser, so that the words are larger, and as wide as the phone.
Ui.compact, Ui.W, Ui.H = false, 1600, 900
do
	local camera = workspace.CurrentCamera
	while camera.ViewportSize.X < 50 do
		task.wait()
	end
	local long, short = math.max(camera.ViewportSize.X, camera.ViewportSize.Y), math.min(camera.ViewportSize.X, camera.ViewportSize.Y)
	if short < 500 then
		Ui.compact, Ui.H = true, 540
		Ui.W = math.floor(540 * math.clamp(long / (short - game:GetService("GuiService"):GetGuiInset().Y), 16 / 9, 2.4))
	end
end

--- Mixes two colours, for something see-through on a known background.
function Ui.mix(top: Color3, under: Color3, much: number): Color3
	return under:Lerp(top, much)
end

--- A button that leads against the usual flow of traffic: what goes behind its name, and what it is filled with.
Ui.AGAINST, Ui.WARM = " ⚠", C.paper:Lerp(C.amber, 0.2)

function Ui.make(class: string, props: { [string]: any }, parent: Instance?): any
	local g = Instance.new(class)
	if g:IsA("GuiObject") then
		g.BorderSizePixel = 0
		if g:IsA("TextLabel") or g:IsA("TextButton") or g:IsA("TextBox") then
			g.BackgroundTransparency = 1
			g.FontFace = Ui.plain
			g.TextColor3 = C.ink
			g.TextSize = 15
			g.TextXAlignment = Enum.TextXAlignment.Left
			g.Text = ""
		end
		if g:IsA("GuiButton") then
			g.AutoButtonColor = false
		end
	end
	for k, v in props do
		g[k] = v
	end
	g.Parent = parent
	return g
end
local make = Ui.make

function Ui.corner(parent: Instance, px: number)
	return make("UICorner", { CornerRadius = UDim.new(0, px) }, parent)
end
function Ui.stroke(parent: Instance, color: Color3, wide: number?)
	return make("UIStroke", { Color = color, Thickness = wide or 1, ApplyStrokeMode = Enum.ApplyStrokeMode.Border }, parent)
end
function Ui.pad(parent: Instance, x: number, y: number?)
	local h, v = UDim.new(0, x), UDim.new(0, y or x)
	return make("UIPadding", { PaddingLeft = h, PaddingRight = h, PaddingTop = v, PaddingBottom = v }, parent)
end
function Ui.list(parent: Instance, gap: number, across: boolean?)
	return make("UIListLayout", { Padding = UDim.new(0, gap), FillDirection = if across then Enum.FillDirection.Horizontal else Enum.FillDirection.Vertical, SortOrder = Enum.SortOrder.LayoutOrder }, parent)
end
--- A frame by place and size in pixels.
function Ui.frame(parent: Instance, x: number, y: number, w: number, h: number, props: { [string]: any }?): Frame
	local f = make("Frame", { Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundColor3 = C.paper }, nil)
	for k, v in props or {} do
		f[k] = v
	end
	f.Parent = parent
	return f
end
function Ui.label(parent: Instance, x: number, y: number, w: number, h: number, props: { [string]: any }?): TextLabel
	local f = make("TextLabel", { Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h) }, nil)
	for k, v in props or {} do
		f[k] = v
	end
	f.Parent = parent
	return f
end

--- Changes a property only when it is really different: every change makes Roblox draw the whole screen again.
function Ui.set(g: Instance, props: { [string]: any })
	for k, v in props do
		if (g :: any)[k] ~= v then
			(g :: any)[k] = v
		end
	end
end

-- Buttons. Looks: plain, main (pink: the usual next step), on (pressed in), due (asks for attention), warn (possible, but think twice), danger, quiet.
local Button = {}
Button.__index = Button

local LOOKS = {
	plain = { back = C.paper, edge = C.line, text = C.ink },
	main = { back = C.mag, edge = C.mag, text = C.onmag, bold = true },
	on = { back = C.ink, edge = C.ink, text = C.paper, bold = true },
	due = { back = C.paper, edge = C.amber, text = C.amber, bold = true },
	warn = { back = Ui.WARM, edge = C.amber, text = C.amber, bold = true },
	danger = { back = C.paper, edge = C.red, text = C.red },
	quiet = { back = C.deep, edge = C.line, text = C.soft },
}

--- `press` is called when it is clicked, tapped, or chosen with a gamepad.
function Ui.button(parent: Instance, text: string, props: { [string]: any }?, press: (() -> ())?)
	local g = make("TextButton", { Text = text, BackgroundTransparency = 0, BackgroundColor3 = C.paper, TextXAlignment = Enum.TextXAlignment.Center, TextSize = 15 }, nil)
	Ui.corner(g, 6)
	local edge = Ui.stroke(g, C.line)
	for k, v in props or {} do
		g[k] = v
	end
	local self = setmetatable({ gui = g, edge = edge, look = "", enabled = true, hover = false }, Button)
	g.MouseEnter:Connect(function()
		self.hover = true
		self:paint()
	end)
	g.MouseLeave:Connect(function()
		self.hover = false
		self:paint()
	end)
	if press then
		g.Activated:Connect(function()
			if self.enabled then
				press()
			end
		end)
	end
	self:style("plain")
	g.Parent = parent
	return self
end
function Button:paint()
	local l = LOOKS[self.look]
	local back = l.back
	if self.hover and self.enabled then
		back = back:Lerp(Color3.new(1, 1, 1), 0.12)
	end
	Ui.set(self.gui, { BackgroundColor3 = back, TextColor3 = l.text, BackgroundTransparency = if self.enabled then 0 else 0.5, TextTransparency = if self.enabled then 0 else 0.6, FontFace = if l.bold then Ui.bold else Ui.plain })
	Ui.set(self.edge, { Color = l.edge, Transparency = if self.enabled then 0 else 0.6 })
end
function Button:style(look: string)
	if self.look ~= look then
		self.look = look
		self:paint()
	end
end
function Button:enable(on: boolean)
	if self.enabled ~= on then
		self.enabled = on
		self.gui.Interactable = on
		self:paint()
	end
end
function Button:text(s: string)
	Ui.set(self.gui, { Text = s })
end
function Button:show(on: boolean)
	Ui.set(self.gui, { Visible = on })
end

--- A list that scrolls, laid out from top to bottom.
function Ui.scroll(parent: Instance, x: number, y: number, w: number, h: number, gap: number, props: { [string]: any }?): ScrollingFrame
	local f = make("ScrollingFrame", { Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundTransparency = 1, CanvasSize = UDim2.new(), AutomaticCanvasSize = Enum.AutomaticSize.Y, ScrollBarThickness = 8, ScrollBarImageColor3 = C.soft, ScrollingDirection = Enum.ScrollingDirection.Y, ElasticBehavior = Enum.ElasticBehavior.Never }, nil)
	for k, v in props or {} do
		f[k] = v
	end
	Ui.list(f, gap)
	f.Parent = parent
	return f
end

--- Words in the way the game writes numbers.
function Ui.number(v: number): string
	local s = string.format("%d", math.abs(math.floor(v + 0.5)))
	while true do
		local n
		s, n = string.gsub(s, "^(%d+)(%d%d%d)", "%1,%2")
		if n == 0 then
			break
		end
	end
	return if v < 0 then "−" .. s else s
end
function Ui.clock(t: number): string
	return string.format("%d:%02d", math.floor(t / 60), math.floor(t % 60))
end
function Ui.three(v: number): string
	return string.format("%03d", v)
end
function Ui.both(list: { string }): string
	if #list < 2 then
		return list[1] or ""
	end
	return table.concat(list, ", ", 1, #list - 1) .. " and " .. list[#list]
end

return Ui
