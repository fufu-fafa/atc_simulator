--!nocheck
-- Turns the mouse or a finger on a screen in the world into a place on its picture, in the pixels the picture is made of.
-- A press reaches a frame on the picture in those pixels already. Whatever follows it, also beside the frame, is only known in the pixels
-- of the player's window, and has to be brought back onto the picture.

local UserInputService = game:GetService("UserInputService")

local Pointer = {}
Pointer.__index = Pointer

local Kind = Enum.UserInputType

--- part: the screen, whose front shows the picture. size: how many pixels that has.
function Pointer.new(part: BasePart, size: Vector2)
	local self = setmetatable({ part = part, size = size, on = false, held = nil, second = nil, pressed = nil, finger = nil }, Pointer)
	UserInputService.InputBegan:Connect(function(input)
		if input.UserInputType == Kind.Touch and self.on then
			self.finger = { input = input, at = os.clock() }
			self:meet()
		end
	end)
	UserInputService.InputChanged:Connect(function(input)
		local h = self.held
		if not h then
			return
		end
		if input.UserInputType == Kind.MouseMovement and not h.touch or input == h.touch then
			local x, y = self:place(input.Position)
			if self.second then
				self:pinch()
			elseif x and h.handler.drag then
				h.handler:drag(x - h.x, y - h.y)
			end
		elseif self.second and input == self.second.touch then
			self:pinch()
		end
	end)
	UserInputService.InputEnded:Connect(function(input)
		local h = self.held
		if self.second and (input == self.second.touch or h and input == h.touch) then
			self.held, self.second = nil, nil
			return
		end
		if h and (input.UserInputType == Kind.MouseButton1 and not h.touch or input == h.touch) then
			self.held = nil
			local x, y = self:place(input.Position)
			if h.handler.release then
				h.handler:release((x or 0) - h.x, (y or 0) - h.y)
			end
		end
	end)
	return self
end

--- Where this place in the player's window lies on the picture. It may be beside it.
function Pointer:place(at: Vector3): (number?, number?)
	local ray = workspace.CurrentCamera:ScreenPointToRay(at.X, at.Y)
	local frame, size = self.part.CFrame, self.part.Size
	local from, dir = frame:PointToObjectSpace(ray.Origin), frame:VectorToObjectSpace(ray.Direction)
	if math.abs(dir.Z) < 1e-6 then
		return nil, nil
	end
	local t = (-size.Z / 2 - from.Z) / dir.Z
	if t <= 0 then
		return nil, nil
	end
	local p = from + dir * t
	return (0.5 - p.X / size.X) * self.size.X, (0.5 - p.Y / size.Y) * self.size.Y
end

--- Two fingers on a map: closer together or further apart.
function Pointer:pinch()
	local h, s = self.held, self.second
	if not h or not h.touch or not h.handler.manualZoom then
		return
	end
	local ax, ay = self:place(h.touch.Position)
	local bx, by = self:place(s.touch.Position)
	if ax and bx then
		local far = math.sqrt((ax - bx) ^ 2 + (ay - by) ^ 2)
		if s.far and s.far > 0 then
			h.handler:manualZoom(far / s.far, (ax + bx) / 2 - h.x, (ay + by) / 2 - h.y)
		end
		s.far = far
	end
end

--- A finger is reported twice, in either order: by the frame it is on, and by the window, which then goes on to follow it.
function Pointer:meet()
	local p, f, h = self.pressed, self.finger, self.held
	if not p or not f or math.abs(p.at - f.at) > 0.1 then
		return
	end
	self.pressed, self.finger = nil, nil
	if h and h.touch and h.handler == p.handler then
		self.second = { touch = f.input }
		p.handler.start = nil -- not a press any more
	elseif not h then
		self.held = { handler = p.handler, x = p.x, y = p.y, touch = f.input }
		p.handler:press(p.at_x - p.x, p.at_y - p.y)
	end
end

--- handler: press(x, y), drag(x, y), release(x, y), and manualZoom(k, x, y) for the wheel, all in pixels from the corner of the frame.
function Pointer:watch(frame: GuiObject, handler)
	frame.InputBegan:Connect(function(input)
		if not self.on then
			return
		end
		local corner, at = frame.AbsolutePosition, input.Position
		if input.UserInputType == Kind.MouseButton1 then
			self.held = { handler = handler, x = corner.X, y = corner.Y }
			handler:press(at.X - corner.X, at.Y - corner.Y)
		elseif input.UserInputType == Kind.Touch then
			self.pressed = { handler = handler, x = corner.X, y = corner.Y, at_x = at.X, at_y = at.Y, at = os.clock() }
			self:meet()
		end
	end)
	local function wheel(input)
		if self.on and input.UserInputType == Kind.MouseWheel and handler.manualZoom then
			local corner = frame.AbsolutePosition
			handler:manualZoom(1.18 ^ input.Position.Z, input.Position.X - corner.X, input.Position.Y - corner.Y)
		end
	end
	-- The first turn of the wheel begins an input, the next ones change it.
	frame.InputBegan:Connect(wheel)
	frame.InputChanged:Connect(wheel)
end

return Pointer
