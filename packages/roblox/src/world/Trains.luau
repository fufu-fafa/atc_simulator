--!nocheck
-- The trains outside the window: the Skytrain at Jakarta, the metro at Dubai. They go to and fro on their lines, slow down at the ends and wait
-- there for a while. Where each one is follows from the time alone, so nothing has to be kept or sent.

local Kit = require(script.Parent.Kit)
local Scenery = require(script.Parent.Scenery)

local Trains = {}
local WAIT, RAMP = 14, 7 -- seconds at each end, and to get up to speed

--- One car, looking along -Z with its middle at 0. One part leads, and the others are fixed to it.
local function car(t): Model
	local m = Instance.new("Model")
	m.Name = "Car"
	local root = Kit.box(m, Vector3.new(t.wide, t.tall, t.long), CFrame.new(), { color = t.paint, name = "Body" })
	Kit.box(m, Vector3.new(t.wide + 0.06, t.tall * 0.36, t.long * 0.92), CFrame.new(0, t.tall * 0.16, 0), { color = Color3.fromRGB(38, 46, 54), name = "Body" })
	Kit.box(m, Vector3.new(t.wide + 0.08, t.tall * 0.1, t.long + 0.02), CFrame.new(0, -t.tall * 0.24, 0), { color = t.stripe, name = "Body" })
	for _, p in m:GetChildren() do
		if p ~= root then
			local weld = Instance.new("Weld")
			weld.Part0, weld.Part1, weld.C0 = root, p, p.CFrame
			weld.Parent = p
			p.Anchored, p.Massless = false, true
		end
	end
	m.PrimaryPart = root
	return m
end

function Trains.build(site, list)
	for i, t in list do
		local train = Instance.new("Folder")
		train.Name = tostring(i)
		for _ = 1, t.cars do
			car(t).Parent = train
		end
		train.Parent = site.group("Trains")
	end
end

--- The lines they go on, to be kept by whoever moves them.
function Trains.lines(site, list)
	local lines = {}
	for i, t in list do
		lines[i] = Scenery.track(site, t.line)
	end
	return lines
end

--- How far a train has got after so many seconds of a journey.
local function gone(way: number, seconds: number, all: number): number
	local fast = way / (all - RAMP)
	if seconds < RAMP then
		return fast * seconds ^ 2 / (2 * RAMP)
	elseif seconds < all - RAMP then
		return fast * (seconds - RAMP / 2)
	end
	return way - fast * math.max(0, all - seconds) ^ 2 / (2 * RAMP)
end

--- Puts every train of a model where it is at this moment.
function Trains.move(model: Instance, list, lines, now: number)
	for i, t in list do
		local track, each = lines[i], t.long + 0.35
		local way = track.long - each * t.cars
		local all = way / t.fast + RAMP
		local at = (now + (t.lag or 0) * 2 * (all + WAIT)) % (2 * (all + WAIT))
		local from = if at < all + WAIT then gone(way, math.min(at, all), all) else way - gone(way, math.min(at - all - WAIT, all), all)
		for k, c in model.Trains[tostring(i)]:GetChildren() do
			local mid = from + (k - 0.5) * each
			local a, b = Scenery.along(track, mid + t.long * 0.38), Scenery.along(track, mid - t.long * 0.38)
			local dir = (a - b).Unit
			local p = (a + b) / 2 + Vector2.new(-dir.Y, dir.X) * t.side
			local up = track.up + (if track.up > 0 then 0.1 else Scenery.ON.road + 0.2) + t.tall / 2
			c.PrimaryPart.CFrame = CFrame.lookAt(Vector3.new(p.X, up, p.Y), Vector3.new(p.X + dir.X, up, p.Y + dir.Y))
		end
	end
end

return Trains
