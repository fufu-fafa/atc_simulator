--!nocheck
-- What lies over the picture now and then: a line of words at the top, and a cover while something large is being built.

local Ui = require(script.Parent.Ui)

local C = Ui.C
local Notes = {}
Notes.__index = Notes

--- words: what stands on the cover, which is there from the beginning.
function Notes.new(gui: ScreenGui, words: string)
	local hint = Ui.make("TextLabel", { AnchorPoint = Vector2.new(0.5, 0), Position = UDim2.new(0.5, 0, 0, 12), Size = UDim2.fromOffset(560, 58), BackgroundColor3 = C.paper, BackgroundTransparency = 0.12, TextSize = 17, TextWrapped = true, TextXAlignment = Enum.TextXAlignment.Center, Visible = false }, gui)
	Ui.corner(hint, 10)
	Ui.pad(hint, 14, 6)
	local fade = Ui.make("Frame", { Size = UDim2.new(1, 0, 1, 80), Position = UDim2.fromOffset(0, -80), BackgroundColor3 = Color3.fromRGB(8, 14, 18), ZIndex = 50, Active = true }, gui)
	local text = Ui.make("TextLabel", { Size = UDim2.fromScale(1, 1), TextXAlignment = Enum.TextXAlignment.Center, TextSize = 26, FontFace = Ui.bold, Text = words, ZIndex = 51 }, fade)
	return setmetatable({ hint = hint, fade = fade, fadeText = text }, Notes)
end
function Notes:say(words: string?, seconds: number?)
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
--- Covers the view with these words, or uncovers it.
function Notes:cover(words: string?)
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

return Notes
